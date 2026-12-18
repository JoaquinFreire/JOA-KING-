process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '1'
const envPath = fileURLToPath(new URL('./.env', import.meta.url))
if (typeof process.loadEnvFile === 'function' && existsSync(envPath)) process.loadEnvFile(envPath)
process.env.TZ = process.env.BOT_TIME_ZONE || 'America/Argentina/Buenos_Aires'
await import('./scripts/install-loquendo.mjs')
await import('./settings.js')
await import('./plugins/_allfake.js')
import { checkBirthdays } from './lib/birthdays.js'
import cfonts from 'cfonts'
import { createRequire } from 'module'
import { fileURLToPath, pathToFileURL } from 'url'
import { platform } from 'process'
import * as ws from 'ws'
import fs, { readdirSync, statSync, unlinkSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, watch } from 'fs'
import yargs from 'yargs';
import { spawn, execSync } from 'child_process'
import lodash from 'lodash'
import { JoaKingSubBot } from './plugins/sockets-serbot.js'
import chalk from 'chalk'
import syntaxerror from 'syntax-error'
import pino from 'pino'
import Pino from 'pino'
import path, { join, dirname } from 'path'
import { Boom } from '@hapi/boom'
import { makeWASocket, protoType, serialize } from './lib/simple.js'
import { withAuthStateFileRetry } from './lib/auth-state-retry.js'
import { enableSoundStickerProtocol } from './lib/sound-sticker.js'
import { Low, JSONFile } from 'lowdb'
import store from './lib/store.js'
import * as baileys from '@whiskeysockets/baileys'
import pkg from 'google-libphonenumber'
const { PhoneNumberUtil } = pkg
const phoneUtil = PhoneNumberUtil.getInstance()
const { proto, DisconnectReason, useMultiFileAuthState, MessageRetryMap, makeCacheableSignalKeyStore, jidNormalizedUser, Browsers } = baileys
import { format } from 'util'
import { createServer } from 'http'
import { youtubeRequest } from './youtube-scraper.mjs'
import { createInterface } from 'node:readline/promises'
import crypto from 'crypto'
import NodeCache from 'node-cache'
import QRCode from 'qrcode'
const { CONNECTING } = ws
const { chain } = lodash
const PORT = process.env.PORT || process.env.SERVER_PORT || 3000
const pairingSecret = process.env.PAIRING_SECRET || 'joa-frfr'
const mudaeAdminToken = process.env.MUDAE_ADMIN_TOKEN?.trim() || crypto.randomBytes(24).toString('hex')
const mudaeAdminHtml = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'web', 'mudae-admin.html'), 'utf8')
const mudaeAdminPort = Number(process.env.MUDAE_ADMIN_PORT) || Number(PORT) + 1
global.mudaeAdminToken = mudaeAdminToken
global.mudaeAdminPort = mudaeAdminPort
const ownerErrorJid = '5493513117202@s.whatsapp.net'
const reportedErrors = new Map()
const cryptoErrorLogs = new Map()
global.latestQR = null
enableSoundStickerProtocol()
/** Fuerza la identidad Android en el handshake, como GhostSaver, sin tocar el emparejamiento. */
function installAndroidClientPayloadHook() {
	const clientPayload = proto?.ClientPayload
	if (!clientPayload || clientPayload.__androidHook) return
	const encodeFn = clientPayload.encode
	if (typeof encodeFn !== 'function') return

	clientPayload.encode = function (m, w) {
		try {
			if (m && !m.devicePairingData && !m.regData && (m.passive != null || m.username != null || m.device != null)) {
				const u = (m.userAgent ??= {})
				u.platform = 0
				u.device = 'Android'
				u.osVersion = '0.1'
				u.osBuildNumber = '0.1'
				delete m.webInfo
			}
		} catch { }
		return encodeFn.call(this, m, w)
	}
	clientPayload.__androidHook = true
}
global.reportOwnerError = async function reportOwnerError(error, context = 'runtime') {
	const message = error instanceof Error ? error.stack || error.message : String(error)
	const key = `${context}:${message.split('\n')[0]}`
	const now = Date.now()
	if (reportedErrors.has(key) && now - reportedErrors.get(key) < 60 * 1000) return
	reportedErrors.set(key, now)
	const text = `⚠️ Error de JOA-KING\nContexto: ${context}\nFecha: ${new Date().toISOString()}\n\n${message}`
	try {
		if (!global.conn?.user?.id || !global.conn?.sendMessage) {
			process.stdout.write('No se pudo enviar el error al propietario: WhatsApp aún no está conectado.\n')
			return
		}
		await global.conn.sendMessage(ownerErrorJid, { text: text.slice(0, 6000) })
	} catch (sendError) {
		process.stdout.write(`No se pudo enviar el error al propietario: ${sendError.message}\n`)
	}
}

const originalConsoleError = console.error.bind(console)
console.error = (...args) => {
	const text = args.map((arg) => arg instanceof Error ? arg.stack || arg.message : String(arg)).join(' ')
	const isCryptoError = /Bad MAC|Failed to decrypt|Message absent from node/i.test(text)
	if (isCryptoError) {
		const type = /Bad MAC/i.test(text) ? 'Bad MAC' : /Failed to decrypt/i.test(text) ? 'Failed to decrypt' : 'Message absent from node'
		const now = Date.now()
		const lastLog = cryptoErrorLogs.get(type) || 0
		if (now - lastLog < 5 * 60 * 1000) return
		cryptoErrorLogs.set(type, now)
		originalConsoleError(`[WA-CRYPTO] ${type}. WhatsApp descartó un mensaje que no pudo descifrar; se ocultarán repeticiones durante 5 minutos.`)
	} else {
		originalConsoleError(...args)
	}
}

const isLoopbackRequest = (request) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress)
const sendJson = (response, status, payload) => {
	response.writeHead(status, {
		'Content-Type': 'application/json; charset=utf-8',
		'Cache-Control': 'no-store',
		'X-Content-Type-Options': 'nosniff',
	})
	response.end(JSON.stringify(payload))
}
const hasMudaeAdminToken = (request, requestUrl) => {
	const provided = request.headers['x-mudae-admin'] || requestUrl.searchParams.get('key') || ''
	const expectedBuffer = Buffer.from(mudaeAdminToken)
	const providedBuffer = Buffer.from(String(provided))
	return providedBuffer.length === expectedBuffer.length && crypto.timingSafeEqual(providedBuffer, expectedBuffer)
}
const readJsonBody = async (request, limit = 18 * 1024 * 1024) => {
	const chunks = []
	let size = 0
	for await (const chunk of request) {
		size += chunk.length
		if (size > limit) throw new Error('La solicitud supera el límite de tamaño.')
		chunks.push(chunk)
	}
	try {
		return JSON.parse(Buffer.concat(chunks).toString('utf8'))
	} catch {
		throw new Error('El contenido enviado no es JSON válido.')
	}
}
const mudaeAdminRequest = async (request, response, requestUrl) => {
	if (!isLoopbackRequest(request)) return sendJson(response, 403, { error: 'El panel solo acepta conexiones desde esta computadora.' })
	if (requestUrl.pathname === '/mudae-admin' && request.method === 'GET') {
		response.writeHead(200, {
			'Content-Type': 'text/html; charset=utf-8',
			'Cache-Control': 'no-store',
			'X-Content-Type-Options': 'nosniff',
			'Referrer-Policy': 'no-referrer',
			'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; connect-src 'self'",
		})
		return response.end(mudaeAdminHtml)
	}
	if (!hasMudaeAdminToken(request, requestUrl)) return sendJson(response, 401, { error: 'El enlace del panel venció. Usa el enlace nuevo de la consola del bot.' })
	try {
		const mudae = await import('./plugins/mudae.js')
		if (request.method === 'GET' && requestUrl.pathname === '/api/mudae-admin/catalog') {
			return sendJson(response, 200, await mudae.getMudaeAdminCatalog())
		}
		const mediaMatch = /^\/mudae-admin\/media\/([^/]+)$/.exec(requestUrl.pathname)
		if (request.method === 'GET' && mediaMatch) {
			const id = decodeURIComponent(mediaMatch[1])
			const { media, mediaType } = await mudae.getMudaeAdminMedia(id)
			if (Buffer.isBuffer(media)) {
				response.writeHead(200, {
					'Content-Type': mediaType === 'video' ? 'video/mp4' : 'image/webp',
					'Cache-Control': 'private, max-age=3600',
					'X-Content-Type-Options': 'nosniff',
				})
				return response.end(media)
			}
			response.writeHead(302, { Location: media.url, 'Cache-Control': 'no-store' })
			return response.end()
		}
		if (request.method === 'POST' && requestUrl.pathname === '/api/mudae-admin/albums') {
			const body = await readJsonBody(request, 64 * 1024)
			return sendJson(response, 200, { album: await mudae.saveMudaeAdminAlbum(body.name) })
		}
		if (request.method === 'POST' && requestUrl.pathname === '/api/mudae-admin/albums/rename') {
			const body = await readJsonBody(request, 64 * 1024)
			return sendJson(response, 200, await mudae.renameMudaeAdminAlbum(body.currentName, body.newName))
		}
		if (request.method === 'POST' && requestUrl.pathname === '/api/mudae-admin/characters/move-album') {
			const body = await readJsonBody(request, 1024 * 1024)
			return sendJson(response, 200, await mudae.moveMudaeAdminCharacters(body.ids, body.album))
		}
		if (request.method === 'POST' && requestUrl.pathname === '/api/mudae-admin/characters/delete') {
			const body = await readJsonBody(request, 1024 * 1024)
			return sendJson(response, 200, await mudae.deleteMudaeAdminCharacters(body.ids))
		}
		if (request.method === 'POST' && requestUrl.pathname === '/api/mudae-admin/characters') {
			const body = await readJsonBody(request)
			let imageBuffer
			let imageMimeType
			if (body.imageData) {
				const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.imageData))
				if (!match) return sendJson(response, 400, { error: 'La imagen debe ser PNG, JPG o WebP.' })
				imageMimeType = `image/${match[1]}`
				imageBuffer = Buffer.from(match[2], 'base64')
				if (!imageBuffer.length || imageBuffer.length > 12 * 1024 * 1024) return sendJson(response, 400, { error: 'La imagen supera el límite de 12 MB.' })
			}
			const character = await mudae.saveMudaeAdminCharacter({
				id: body.id,
				name: body.name,
				album: body.album,
				value: body.value,
				imageBuffer,
				imageMimeType,
			})
			return sendJson(response, 200, { character })
		}
		return sendJson(response, 404, { error: 'Ruta del panel no encontrada.' })
	} catch (error) {
		return sendJson(response, 400, { error: error?.message || 'No se pudo completar la operación.' })
	}
}

const webRequestHandler = async (request, response) => {
	const requestUrl = new URL(request.url, `http://${request.headers.host || 'localhost'}`)
	if (requestUrl.pathname === '/youtube' || requestUrl.pathname.startsWith('/youtube/api/')) {
		return youtubeRequest(request, response, requestUrl)
	}
	const authorized = pairingSecret && requestUrl.searchParams.get('key') === pairingSecret
	if (requestUrl.pathname === '/mudae-admin' || requestUrl.pathname.startsWith('/mudae-admin/media/') || requestUrl.pathname.startsWith('/api/mudae-admin/')) {
		return mudaeAdminRequest(request, response, requestUrl)
	}

	if (requestUrl.pathname === '/https:/connect' || requestUrl.pathname === '/https://connect') {
		response.writeHead(302, { Location: `/connect${requestUrl.search}` })
		return response.end()
	}

	if (requestUrl.pathname === '/health') {
		response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
		return response.end(JSON.stringify({ name: 'JOA-KING', status: 'online' }))
	}

	if (requestUrl.pathname === '/connect' && authorized) {
		const qr = global.latestQR
		const content = qr
			? `<h1>JOA-KING</h1><p>Escanea este QR desde WhatsApp > Dispositivos vinculados.</p><img src="${qr}" alt="QR de vinculacion"><meta http-equiv="refresh" content="5">`
			: '<h1>JOA-KING</h1><p>QR no disponible. La cuenta ya está conectada o todavía se está iniciando. Recarga en unos segundos.</p><meta http-equiv="refresh" content="5">'
		response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
		return response.end(`<!doctype html><html><body style="font-family:sans-serif;text-align:center">${content}</body></html>`)
	}

	response.writeHead(requestUrl.pathname === '/connect' ? 403 : 200, { 'Content-Type': 'application/json; charset=utf-8' })
	response.end(JSON.stringify({ name: 'JOA-KING', status: requestUrl.pathname === '/connect' ? 'forbidden' : 'online' }))
}

const webServer = global.__joaBootstrapServer || createServer(webRequestHandler)
if (global.__joaBootstrapServer) {
	webServer.removeAllListeners('request')
	webServer.on('request', webRequestHandler)
} else {
	webServer.listen(PORT, '0.0.0.0', () => {
		console.log(`[ ✿ ] Servidor web activo en el puerto ${PORT}`)
	})
}
console.log(`[MUDAE ADMIN] Panel local: http://127.0.0.1:${PORT}/mudae-admin#${encodeURIComponent(mudaeAdminToken)}`)

const adminTunnelOriginServer = createServer((request, response) => {
	const requestUrl = new URL(request.url, `http://127.0.0.1:${mudaeAdminPort}`)
	if (requestUrl.pathname === '/mudae-admin' || requestUrl.pathname.startsWith('/mudae-admin/media/') || requestUrl.pathname.startsWith('/api/mudae-admin/')) {
		return mudaeAdminRequest(request, response, requestUrl)
	}
	return sendJson(response, 404, { error: 'Ruta no disponible.' })
})
adminTunnelOriginServer.on('error', (error) => {
	global.mudaeAdminReady = false
	console.error(`[MUDAE ADMIN] No se pudo iniciar el servidor aislado en 127.0.0.1:${mudaeAdminPort}:`, error.message)
})
adminTunnelOriginServer.listen(mudaeAdminPort, '127.0.0.1', () => {
	global.mudaeAdminReady = true
	console.log(`[MUDAE ADMIN] Origen aislado para túnel listo en 127.0.0.1:${mudaeAdminPort}`)
})

let { say } = cfonts
console.log(chalk.magentaBright('\n❀ Iniciando...'))
say('JOA-KING', {
	font: 'simple',
	align: 'left',
	gradient: ['green', 'white']
})
say('Created for JOA-KING', {
	font: 'console',
	align: 'center',
	colors: ['cyan', 'magenta', 'yellow']
})
// --- INICIO DE LA EDICIÓN PARA /SECRETO ---
const SECRET_IMAGE_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'pruebas', 'secreto.jpg')

// Interceptamos las peticiones para la ruta secreta
webServer.on('request', async (req, res) => {
	if (req.url === '/secreto') {
		try {
			const imgBuffer = await readFile(SECRET_IMAGE_PATH)

			// Aquí obtenemos la IP del cliente que abrió la imagen
			const clientIP = req.socket.remoteAddress

			console.log(`👁️ [SECRETO] Imagen abierta desde IP: ${clientIP}`)

			res.writeHead(200, {
				'Content-Type': 'image/jpeg',
				'Content-Length': imgBuffer.length
			})
			res.end(imgBuffer)
		} catch (err) {
			console.error(err)
			res.writeHead(500)
			res.end('Error cargando imagen secreta')
		}
		return // Importante: detenemos la propagación si fue esta ruta
	}
	// Si no es /secreto, dejamos que siga su curso normal hacia webRequestHandler
})

protoType()
protoType()
serialize()

global.__filename = function filename(pathURL = import.meta.url, rmPrefix = platform !== 'win32') {
	return rmPrefix ? /file:\/\/\//.test(pathURL) ? fileURLToPath(pathURL) : pathURL : pathToFileURL(pathURL).toString();
}; global.__dirname = function dirname(pathURL) {
	return path.dirname(global.__filename(pathURL, true))
}; global.__require = function require(dir = import.meta.url) {
	return createRequire(dir)
}

global.timestamp = { start: new Date }
const __dirname = global.__dirname(import.meta.url)
global.opts = new Object(yargs(process.argv.slice(2)).exitProcess(false).parse())
global.prefix = new RegExp('^%')

global.db = new Low(/https?:\/\//.test(opts['db'] || '') ? new cloudDBAdapter(opts['db']) : new JSONFile('database.json'))
global.DATABASE = global.db;
global.loadDatabase = async function loadDatabase() {
	if (global.db.READ) {
		return new Promise((resolve) => setInterval(async function () {
			if (!global.db.READ) {
				clearInterval(this);
				resolve(global.db.data == null ? global.loadDatabase() : global.db.data);
			}
		}, 1 * 1000));
	}
	if (global.db.data !== null) return;
	global.db.READ = true;
	await global.db.read().catch(console.error);
	global.db.READ = null;
	global.db.data = {
		users: {},
		chats: {},
		settings: {},
		...(global.db.data || {}),
	};
	global.db.chain = chain(global.db.data);
};
loadDatabase();

const requestedWhatsAppDevice = String(process.env.WHATSAPP_DEVICE || '').trim().toLowerCase()
const useAndroidWhatsAppDevice = requestedWhatsAppDevice === 'android'
const originalWhatsAppSessionPath = global.sessions
if (useAndroidWhatsAppDevice) {
	const androidSessionPath = process.env.WHATSAPP_ANDROID_SESSION_PATH?.trim()
		|| (process.env.WHATSAPP_SESSION_PATH ? `${originalWhatsAppSessionPath}-Android` : 'Sessions/Android')
	if (path.resolve(androidSessionPath) === path.resolve(originalWhatsAppSessionPath)) {
		throw new Error('WHATSAPP_ANDROID_SESSION_PATH debe ser distinto de la sesión WhatsApp habitual para conservarla.')
	}
	global.sessions = androidSessionPath
	console.log(`[WhatsApp] Identidad Android experimental; autenticación separada en ${path.resolve(global.sessions)}.`)
}

if (process.env.RESET_WHATSAPP_SESSION === 'true') {
	try {
		rmSync(global.sessions, { recursive: true, force: true })
		console.log(`[ ✿ ] Sesion WhatsApp reiniciada: ${path.resolve(global.sessions)}`)
	} catch (error) {
		console.error('No se pudo reiniciar la sesion WhatsApp:', error)
	}
}

mkdirSync(global.sessions, { recursive: true })
console.log(`[ ✿ ] Sesión WhatsApp: ${path.resolve(global.sessions)}`)
const authState = withAuthStateFileRetry(await useMultiFileAuthState(global.sessions), global.sessions)
const { state, saveState, saveCreds } = authState
const msgRetryCounterMap = new Map()
const msgRetryCounterCache = new NodeCache({ stdTTL: 0, checkperiod: 0 })
const userDevicesCache = new NodeCache({ stdTTL: 0, checkperiod: 0 })
let phoneNumber = String(global.botNumber || process.env.BOT_NUMBER || '').trim()
const MethodMobile = process.argv.includes("mobile")
const linkedDeviceBrowser = useAndroidWhatsAppDevice ? Browsers.android('13') : ["MacOs", "Safari"]
const colors = chalk.bold.white
const qrOption = chalk.blueBright
const textOption = chalk.cyan
const hasStoredWhatsAppSession = () => Boolean(
	state.creds.registered ||
	state.creds.me?.id ||
	state.creds.me?.jid ||
	state.creds.me?.lid
)
const hasWhatsAppSession = hasStoredWhatsAppSession()
const isInteractiveTerminal = Boolean(process.stdin.isTTY && process.stdout.isTTY)
const explicitlySelectedQR = process.argv.includes('qr') || process.env.WHATSAPP_QR === 'true'
const explicitlySelectedCode = process.argv.includes('code') || process.env.WHATSAPP_CODE === 'true'
let opcion = explicitlySelectedQR ? '1' : explicitlySelectedCode ? '2' : ''

if (!hasWhatsAppSession && !opcion) {
	if (isInteractiveTerminal) {
		const prompt = createInterface({ input: process.stdin, output: process.stdout })
		try {
			console.log('\n¿Cómo quieres vincular WhatsApp?')
			console.log('1. Código QR')
			console.log('2. Código de vinculación')
			while (!['1', '2'].includes(opcion)) {
				opcion = (await prompt.question('Elige 1 o 2: ')).trim()
			}
		} finally {
			prompt.close()
		}
	} else {
		opcion = phoneNumber ? '2' : '1'
	}
}
if (hasWhatsAppSession) {
	console.log('[WhatsApp] Sesión existente detectada; conectando automáticamente.')
}
if (!hasWhatsAppSession && opcion === '2' && !phoneNumber && isInteractiveTerminal) {
	const prompt = createInterface({ input: process.stdin, output: process.stdout })
	try {
		while (!await isValidPhoneNumber(phoneNumber)) {
			phoneNumber = (await prompt.question('Número completo con código de país (ej. +549XXXXXXXXXX): ')).trim()
			if (!await isValidPhoneNumber(phoneNumber)) console.log('El número no parece válido; vuelve a ingresarlo con el código de país.')
		}
	} finally {
		prompt.close()
	}
}
const methodCodeQR = opcion === '1'
const methodCode = opcion === '2'

console.info = () => { }

const connectionOptions = {
	logger: pino({ level: 'silent' }),
	mobile: MethodMobile,
	browser: linkedDeviceBrowser,
	auth: {
		creds: state.creds,
		keys: makeCacheableSignalKeyStore(state.keys, Pino({ level: "fatal" }).child({ level: "fatal" })),
	},
	markOnlineOnConnect: false,
	fireInitQueries: false,
	generateHighQualityLinkPreview: true,
	syncFullHistory: false,
	getMessage: async (key) => {
		try {
			let jid = jidNormalizedUser(key.remoteJid);
			let msg = await store.loadMessage(jid, key.id);
			return msg?.message || "";
		} catch (error) {
			return "";
		}
	},
	msgRetryCounterCache: msgRetryCounterCache || new Map(),
	userDevicesCache: userDevicesCache || new Map(),
	defaultQueryTimeoutMs: undefined,
	cachedGroupMetadata: (jid) => globalThis.conn.chats[jid] ?? {},
	keepAliveIntervalMs: 55000,
	maxIdleTimeMs: 60000,
};

let lastWaVersionLog = ''
if (useAndroidWhatsAppDevice) installAndroidClientPayloadHook()
async function refreshWhatsAppWebVersion() {
	let latest
	try {
		latest = await baileys.fetchLatestWaWebVersion()
	} catch (error) {
		latest = { isLatest: false, error }
	}
	let version = latest?.version
	let source = 'WhatsApp Web'
	if (!latest?.isLatest) {
		try {
			const published = await baileys.fetchLatestBaileysVersion()
			if (Array.isArray(published?.version)) version = published.version
			source = 'Baileys (respaldo)'
		} catch (error) {
			console.warn('[WhatsApp] No se pudo consultar la versión publicada por Baileys:', error?.message || error)
		}
	}
	if (!Array.isArray(version) || version.length !== 3) {
		throw new Error('Baileys no devolvió una versión válida de WhatsApp Web.')
	}
	connectionOptions.version = version
	const versionLabel = version.join('.')
	if (lastWaVersionLog !== versionLabel) {
		console.log(`[WhatsApp] Versión Web ${versionLabel} (${source}${latest?.isLatest ? '' : '; consulta directa no disponible'}).`)
		lastWaVersionLog = versionLabel
	}
	return version
}

await refreshWhatsAppWebVersion()
global.conn = makeWASocket(connectionOptions);
global.conn.ignoreMessagesBefore = Math.floor(Date.now() / 1000)
conn.ev.on("creds.update", saveCreds)

if (!hasWhatsAppSession) {
	if (opcion === '2' || methodCode) {
		opcion = '2'
		if (!hasStoredWhatsAppSession()) {
			const addNumber = phoneNumber?.replace(/[^0-9]/g, '')
			if (!addNumber) {
				console.error('Para usar el código de vinculación configure global.botNumber en settings.js o use QR.')
			} else {
				void (async () => {
					try {
						console.log('[WhatsApp] Esperando la respuesta inicial de WhatsApp para solicitar el código...')
						await conn.waitForConnectionUpdate((update) => Boolean(update.qr), 60_000)
						await conn.waitForSocketOpen()
						console.log('[WhatsApp] Conexión lista; solicitando el código de vinculación...')
						let codeBot = await conn.requestPairingCode(addNumber)
						codeBot = codeBot.match(/.{1,4}/g)?.join("-") || codeBot
						console.log(chalk.bold.white(chalk.bgMagenta(`[ ✿ ]  Código:`)), chalk.bold.white(chalk.white(codeBot)))
						console.log('[WhatsApp] En el teléfono: Dispositivos vinculados > Vincular dispositivo > Vincular con número de teléfono. Ingresa allí el código; no se envía al bot.')
					} catch (error) {
						const statusCode = error?.output?.statusCode || error?.statusCode
						console.error(`[WhatsApp] No se pudo solicitar el código${statusCode ? ` (estado ${statusCode})` : ''}:`, error)
					}
				})()
			}
		}
	}
}
conn.isInit = false;
conn.well = false;
conn.logger.info(`[ ✿ ]  H E C H O\n`)
const sendBirthdays = () => checkBirthdays([global.conn, ...(global.conns || [])], global.db?.data)
  .catch(error => console.error('[Cumpleaños]', error.message))

if (!opts['test']) {
	setInterval(sendBirthdays, 30 * 60 * 1000).unref()
	if (global.db) setInterval(async () => {
		if (global.db.data) await global.db.write()
		const subBotTmpDir = global.jadi || 'Sessions/SubBot'
		if (opts['autocleartmp'] && (global.support || {}).find) (tmp = [os.tmpdir(), 'tmp', subBotTmpDir], tmp.forEach((filename) => cp.spawn('find', [filename, '-amin', '3', '-type', 'f', '-delete'])));
	}, 30 * 1000);
}

async function connectionUpdate(update) {
	const { connection, lastDisconnect, isNewLogin } = update;
	global.stopped = connection;
	if (isNewLogin) conn.isInit = true;
	const code = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode;
	if (global.db.data == null) loadDatabase()
	if (update.qr && (opcion == '1' || methodCodeQR)) {
		global.latestQR = await QRCode.toDataURL(update.qr)
		console.log(chalk.green.bold(`[ ✿ ]  Escanea este código QR`))
		console.log(await QRCode.toString(update.qr, { type: 'terminal', small: true }))
	}
	if (connection === "open") {
		if (useAndroidWhatsAppDevice && state.creds.registered && state.creds.platform !== 'android') {
			try {
				state.creds.platform = 'android'
				await saveCreds()
				console.log('[WhatsApp] creds.platform forzado a android.')
			} catch (error) {
				console.warn('[WhatsApp] No se pudo guardar creds.platform:', error?.message || error)
			}
		}
		this.ignoreMessagesBefore = Math.floor(Date.now() / 1000)
		global.latestQR = null
		global.connectionOpenedAt = Date.now()
		if (!opts['test']) setTimeout(sendBirthdays, 15000).unref()
		const userJid = jidNormalizedUser(conn.user.id)
		const userName = conn.user.name || conn.user.verifiedName || "Desconocido"
		if (!global.__newsletterFollowStarted) {
			global.__newsletterFollowStarted = true
			setImmediate(() => joinChannels(conn).catch(error => console.warn('[WhatsApp] No se pudieron seguir algunos canales:', error?.message || error)))
		}
		console.log(chalk.green.bold(`[ ✿ ]  Conectado a: ${userName}`))
	}
	let reason = new Boom(lastDisconnect?.error)?.output?.statusCode
	if (connection === "close") {
		if (reason === 516 || code === 516) {
			console.error('[WhatsApp] El servidor rechazó esta vinculación (516). Detengo los reintentos y archivo la sesión para conservarla; no vuelvas a escanear hasta revisar la cuenta.')
			if (!global.authStateCleared) {
				global.authStateCleared = true
				try {
					const archivedSessionPath = `${path.resolve(global.sessions)}.invalid-${Date.now()}`
					if (existsSync(global.sessions)) renameSync(global.sessions, archivedSessionPath)
					mkdirSync(global.sessions, { recursive: true })
					console.log(chalk.yellow(`→ Sesión inválida archivada en ${archivedSessionPath}; no se borraron sus archivos.`))
				} catch (error) {
					console.error('No se pudo archivar la sesión rechazada:', error)
				}
			}
			return
		}
		if (reason === 440) {
			console.log(chalk.red("→ (440) › WhatsApp reemplazó esta sesión. Detén cualquier otra instancia del bot y reinicia una sola vez."));
			return
		}
		if (reason === DisconnectReason.loggedOut || reason === 401) {
			if (!hasStoredWhatsAppSession()) {
				console.warn('[WhatsApp] La cuenta aún no terminó de vincularse; conservo las credenciales parciales. Reinicia para pedir un código nuevo.')
				return
			}
			const serverAttrs = lastDisconnect?.error?.data?.attrs || lastDisconnect?.error?.output?.payload?.data || {}
			if (serverAttrs.reason || serverAttrs.location) {
				console.error(`[WhatsApp] Detalle del rechazo 401: reason=${serverAttrs.reason || 'n/d'}, location=${serverAttrs.location || 'n/d'}.`)
			}
			console.log(chalk.red(`→ (${code || reason}) › La sesión fue cerrada. Vincula el bot nuevamente.`));
			if (!global.authStateCleared) {
				global.authStateCleared = true
				try {
					const archivedSessionPath = `${path.resolve(global.sessions)}.invalid-${Date.now()}`
					if (existsSync(global.sessions)) renameSync(global.sessions, archivedSessionPath)
					mkdirSync(global.sessions, { recursive: true })
					console.log(chalk.yellow(`→ Sesión inválida archivada en ${archivedSessionPath}; no se borraron sus archivos.`))
				} catch (error) {
					console.error('No se pudo archivar la sesión cerrada:', error)
				}
			}
			return
		}
		if (methodCode && !hasStoredWhatsAppSession()) {
			console.warn('[WhatsApp] La conexión se cerró antes de completar la vinculación. No reintento con el código anterior; reinicia para generar uno nuevo.')
			return
		}
		const disconnectMessage = lastDisconnect?.error?.message || lastDisconnect?.error?.output?.payload?.message || 'sin detalle adicional'
		const disconnectCode = code || reason || lastDisconnect?.error?.data?.attrs?.code || 'sin código'
		if (global.reconnecting) return
		if (global.connectionOpenedAt && Date.now() - global.connectionOpenedAt >= 60_000) global.reconnectAttempts = 0
		global.connectionOpenedAt = 0
		global.reconnectAttempts = (global.reconnectAttempts || 0) + 1
		const retryDelay = global.reconnectAttempts === 1
			? 0
			: Math.min(2_000 * (2 ** Math.min(global.reconnectAttempts - 1, 3)), 15_000)
		global.reconnecting = true
		console.log(chalk.yellow('[WhatsApp] Desconexion: ' + disconnectMessage + ' (código ' + disconnectCode + '). Intento ' + global.reconnectAttempts + ', próximo reintento en ' + Math.round(retryDelay / 1000) + ' s.'))
		setTimeout(async () => {
			try {
				await global.reloadHandler(true)
				global.timestamp.connect = new Date
			} catch (error) {
				console.error('Error reconectando el Bot Principal:', error)
			} finally {
				global.reconnecting = false
			}
		}, retryDelay)
	}
};
process.on('uncaughtException', (error) => {
	console.error(error)
	global.reportOwnerError(error, 'uncaughtException').catch(() => { })
});
let isInit = true;
let handler = await import('./handler.js')
global.reloadHandler = async function (restatConn) {
	try {
		const Handler = await import(`./handler.js?update=${Date.now()}`).catch(console.error);
		if (Object.keys(Handler || {}).length) handler = Handler
	} catch (e) {
		console.error(e);
	}
	if (restatConn) {
		const oldChats = global.conn.chats
		await refreshWhatsAppWebVersion()
		try {
			global.conn.ws.close()
		} catch { }
		conn.ev.removeAllListeners()
		global.conn = makeWASocket(connectionOptions, { chats: oldChats })
		global.conn.ignoreMessagesBefore = Math.floor(Date.now() / 1000)
		isInit = true
	}
	if (!isInit) {
		conn.ev.off('messages.upsert', conn.handler)
		conn.ev.off('connection.update', conn.connectionUpdate)
		conn.ev.off('creds.update', conn.credsUpdate)
	}
	conn.handler = handler.handler.bind(global.conn)
	conn.connectionUpdate = connectionUpdate.bind(global.conn)
	conn.credsUpdate = saveCreds.bind(global.conn, true)
	conn.ev.on('messages.upsert', conn.handler)
	conn.ev.on('connection.update', conn.connectionUpdate)
	conn.ev.on('creds.update', conn.credsUpdate)
	global.plugins?.['mudae.js']?.init?.(global.conn)
	global.plugins?.['confess.js']?.init?.(global.conn)
	global.plugins?.['botamigo.js']?.init?.(global.conn)
	global.plugins?.['geocapi.js']?.init?.(global.conn)
	global.plugins?.['parejavotada.js']?.init?.(global.conn)
	global.plugins?.['games-retom.js']?.init?.(global.conn)
	global.plugins?.['_infomessage.js']?.init?.(global.conn)
	for (const socket of new Set([global.conn, ...(global.conns || [])].filter(Boolean))) {
		global.plugins?.['_welcome.js']?.init?.(socket)
	}
	isInit = false
	return true
};
process.on('unhandledRejection', (reason, promise) => {
	console.error("Rechazo no manejado detectado:", reason);
	if (/No matching sessions found/i.test(String(reason))) return
	global.reportOwnerError(reason, 'unhandledRejection').catch(() => { })
});

global.rutaJadiBot = join(__dirname, `./${global.jadi || 'Sessions/SubBot'}`)
if (global.JoaKingSubBots) {
	if (!existsSync(global.rutaJadiBot)) {
		mkdirSync(global.rutaJadiBot, { recursive: true })
		console.log(chalk.bold.cyan(`ꕥ La carpeta: ${global.jadi || 'Sessions/SubBot'} se creó correctamente.`))
	} else {
		console.log(chalk.bold.cyan(`ꕥ La carpeta: ${global.jadi || 'Sessions/SubBot'} ya está creada.`))
	}
	const readRutaJadiBot = readdirSync(global.rutaJadiBot)
	if (readRutaJadiBot.length > 0) {
		const creds = 'creds.json'
		for (const gjbts of readRutaJadiBot) {
			const botPath = join(global.rutaJadiBot, gjbts)
			const readBotPath = readdirSync(botPath)
			if (readBotPath.includes(creds)) {
				JoaKingSubBot({ pathJoaKingSubBot: botPath, m: null, conn, args: '', usedPrefix: '/', command: 'serbot' })
			}
		}
	}
}

const pluginFolder = join(__dirname, './plugins')
const pluginFilter = (filename) => /\.js$/.test(filename)
const temporarilyDisabledPlugin = (filename) => /^nsfw-/i.test(filename)
global.plugins = {}
global.pluginLoadErrors = {}
async function filesInit() {
	const filenames = readdirSync(pluginFolder)
		.filter((filename) => pluginFilter(filename) && !temporarilyDisabledPlugin(filename))
		.sort((first, second) => first.localeCompare(second))
	const latePlugins = new Set(['main-menu.js', 'main-status.js'])
	const loadPlugin = async (filename) => {
		try {
			const file = global.__filename(join(pluginFolder, filename))
			const module = await import(file)
			global.plugins[filename] = module.default || module
			delete global.pluginLoadErrors[filename]
		} catch (e) {
			conn.logger.error(`[PLUGIN LOAD] No se pudo cargar '${filename}': ${e?.stack || e}`)
			global.pluginLoadErrors[filename] = String(e?.stack || e).slice(0, 1200)
			global.reportOwnerError(e, `plugin-load:${filename}`).catch(() => { })
			delete global.plugins[filename]
		}
	}
	await Promise.all(filenames.filter((filename) => !latePlugins.has(filename)).map(loadPlugin))
	await Promise.all(filenames.filter((filename) => latePlugins.has(filename)).map(loadPlugin))
	global.plugins['mudae.js']?.init?.(global.conn)
	global.plugins['confess.js']?.init?.(global.conn)
	global.plugins['botamigo.js']?.init?.(global.conn)
	global.plugins['geocapi.js']?.init?.(global.conn)
	global.plugins['parejavotada.js']?.init?.(global.conn)
	global.plugins['games-retom.js']?.init?.(global.conn)
	global.plugins['_infomessage.js']?.init?.(global.conn)
	for (const socket of new Set([global.conn, ...(global.conns || [])].filter(Boolean))) {
		global.plugins['_welcome.js']?.init?.(socket)
	}
}
const pluginLoadPromise = filesInit()
global.pluginLoadPromise = pluginLoadPromise

global.reload = async (_ev, filename) => {
	if (pluginFilter(filename)) {
		if (temporarilyDisabledPlugin(filename)) {
			delete global.plugins[filename]
			return
		}
		const dir = global.__filename(join(pluginFolder, filename), true);
		if (filename in global.plugins) {
			if (existsSync(dir)) conn.logger.info(` updated plugin - '${filename}'`)
			else {
				conn.logger.warn(`deleted plugin - '${filename}'`)
				return delete global.plugins[filename]
			}
		} else conn.logger.info(`new plugin - '${filename}'`)
		const err = syntaxerror(readFileSync(dir), filename, {
			sourceType: 'module',
			allowAwaitOutsideFunction: true,
		});
		if (err) conn.logger.error(`syntax error while loading '${filename}'\n${format(err)}`)
		else {
			try {
				const module = (await import(`${global.__filename(dir)}?update=${Date.now()}`));
				global.plugins[filename] = module.default || module;
				delete global.pluginLoadErrors[filename]
				if (filename === 'confess.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
				if (filename === 'botamigo.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
				if (filename === 'geocapi.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
				if (filename === 'parejavotada.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
				if (filename === 'games-retom.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
				if (filename === '_welcome.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
				if (filename === '_infomessage.js') {
					const activeSockets = new Set([global.conn, ...(global.conns || [])].filter(Boolean))
					for (const socket of activeSockets) global.plugins[filename]?.init?.(socket)
				}
			} catch (e) {
				conn.logger.error(`[PLUGIN RELOAD] No se pudo cargar '${filename}': ${format(e)}`)
				global.pluginLoadErrors[filename] = format(e).slice(0, 1200)
				global.reportOwnerError(e, `plugin-reload:${filename}`).catch(() => { })
			} finally {
				global.plugins = Object.fromEntries(Object.entries(global.plugins).sort(([a], [b]) => a.localeCompare(b)))
			}
		}
	}
}
Object.freeze(global.reload)
pluginLoadPromise
	.then(() => {
		conn.logger.info(`[ ✿ ] Plugins cargados: ${Object.keys(global.plugins).length}`)
		watch(pluginFolder, global.reload)
	})
	.catch(console.error)
await global.reloadHandler()
async function _quickTest() {
	const ffmpegCommand = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
	const test = await Promise.all([
		spawn(ffmpegCommand),
		spawn('ffprobe'),
		spawn(ffmpegCommand, ['-hide_banner', '-loglevel', 'error', '-filter_complex', 'color', '-frames:v', '1', '-f', 'webp', '-']),
		spawn('convert'),
		spawn('magick'),
		spawn('gm'),
		spawn('find', ['--version']),
	].map((p) => {
		return Promise.race([
			new Promise((resolve) => {
				p.on('close', (code) => {
					resolve(code !== 127);
				});
			}),
			new Promise((resolve) => {
				p.on('error', (_) => resolve(false));
			})]);
	}));
	const [ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find] = test;
	const s = global.support = { ffmpeg, ffprobe, ffmpegWebp, convert, magick, gm, find };
	Object.freeze(global.support);
}
// Tmp
setInterval(async () => {
	const tmpDir = join(__dirname, 'tmp')
	try {
		mkdirSync(tmpDir, { recursive: true })
		const filenames = readdirSync(tmpDir, { withFileTypes: true })
		const filesToDelete = filenames.filter(file => file.isFile())
		filesToDelete.forEach(file => unlinkSync(join(tmpDir, file.name)))
		if (filesToDelete.length) console.log(chalk.gray('\u2192 Limpieza TMP: ' + filesToDelete.length + ' archivo(s) eliminado(s)'))
	} catch (error) {
		console.warn(chalk.gray(`→ Los archivos de la carpeta TMP no se pudieron eliminar: ${error.message}`))
	}
}, 30 * 1000)
_quickTest().catch(console.error)
async function isValidPhoneNumber(number) {
	try {
		number = number.replace(/\s+/g, '')
		if (number.startsWith('+521')) {
			number = number.replace('+521', '+52');
		} else if (number.startsWith('+52') && number[4] === '1') {
			number = number.replace('+52 1', '+52');
		}
		const parsedNumber = phoneUtil.parseAndKeepRawInput(number)
		return phoneUtil.isValidNumber(parsedNumber)
	} catch (error) {
		return false
	}
}

async function joinChannels(sock) {
	for (const value of Object.values(global.ch)) {
		if (typeof value === 'string' && value.endsWith('@newsletter')) {
			await sock.newsletterFollow(value).catch(() => { })
		}
	}
}
