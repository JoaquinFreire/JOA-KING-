import * as baileys from '@whiskeysockets/baileys'
const { useMultiFileAuthState, DisconnectReason, makeCacheableSignalKeyStore, fetchLatestBaileysVersion } = baileys
import qrcode from "qrcode"
import NodeCache from "node-cache"
import fs from "fs"
import path from "path"
import pino from 'pino'
import chalk from 'chalk'
import util from 'util'
import * as ws from 'ws'
const { CONNECTING } = ws
import { makeWASocket } from '../lib/simple.js'
import { withAuthStateFileRetry } from '../lib/auth-state-retry.js'
import { getSubBotLimit } from '../lib/subbot-settings.js'
import { fileURLToPath } from 'url'
let rtx = "*❀ SER BOT • MODE QR*\n\n✰ Con otro celular o en la PC escanea este QR para convertirte en un *Sub-Bot* Temporal.\n\n\`1\` » Haga clic en los tres puntos en la esquina superior derecha\n\n\`2\` » Toque dispositivos vinculados\n\n\`3\` » Escanee este codigo QR para iniciar sesion con el bot\n\n✧ ¡Este código QR expira en 45 segundos!."
let rtx2 = "*❀ SER BOT • MODE CODE*\n\n✰ Usa este Código para convertirte en un *Sub-Bot* Temporal.\n\n\`1\` » Haga clic en los tres puntos en la esquina superior derecha\n\n\`2\` » Toque dispositivos vinculados\n\n\`3\` » Selecciona Vincular con el número de teléfono\n\n\`4\` » Escriba el Código para iniciar sesion con el bot\n\n✧ No es recomendable usar tu cuenta principal."
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const JoaKingSubBotOptions = {}
if (global.conns instanceof Array) console.log()
else global.conns = []
function isSubBotConnected(jid) { return global.conns.some(sock => sock?.user?.jid && sock.user.jid.split("@")[0] === jid.split("@")[0]) }
let handler = async (m, { conn, args, text, usedPrefix, command, isOwner, groupMetadata }) => {
const pairingInput = String(text || (Array.isArray(args) ? args.join(' ') : '')).trim()
const isPhoneInput = /^\+?[\d\s().-]+$/.test(pairingInput) && /\d/.test(pairingInput)
const pairingDigits = pairingInput.replace(/\D/g, '')
if (command === 'code' || (command === 'qr' && isPhoneInput)) {
if (pairingDigits.length < 8 || pairingDigits.length > 15) {
return conn.reply(m.chat, `Uso: ${usedPrefix}${command} +549XXXXXXXXXX\nIncluí el número completo de la cuenta que vas a vincular.`, m)
}}
if (!globalThis.db.data.settings[conn.user.jid].jadibotmd) return m.reply(`ꕥ El Comando *${command}* está desactivado temporalmente.`)
let time = global.db.data.users[m.sender].Subs + 120000
if (new Date - global.db.data.users[m.sender].Subs < 120000) return conn.reply(m.chat, `ꕥ Debes esperar ${msToTime(time - new Date())} para volver a vincular un *Sub-Bot.*`, m)
let mentionedJid = await m.mentionedJid
let who = mentionedJid && mentionedJid[0] ? mentionedJid[0] : m.fromMe ? conn.user.jid : m.sender
let id = `${who.split`@`[0]}`
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const senderParticipant = (groupMetadata?.participants || []).find((participant) =>
  [participant.id, participant.jid, participant.lid].some((jid) => normalizeJid(jid) === normalizeJid(m.sender))
)
const ownerJid = [
  m.key?.senderPn,
  m.key?.remoteJidAlt,
  senderParticipant?.phoneNumber,
  senderParticipant?.jid,
  senderParticipant?.id,
  m.sender,
].find((jid) => typeof jid === 'string' && jid.endsWith('@s.whatsapp.net')) || m.sender
const subBotRoot = path.resolve(process.cwd(), global.jadi || 'Sessions/SubBot')
let pathJoaKingSubBot = path.join(subBotRoot, id)
const resolvedSessionPath = path.resolve(pathJoaKingSubBot)
const pendingSubBots = global.subBotPending || (global.subBotPending = new Set())
const reservedSessions = new Set()
if (fs.existsSync(subBotRoot)) {
  for (const entry of fs.readdirSync(subBotRoot, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const sessionPath = path.resolve(subBotRoot, entry.name)
      if (fs.existsSync(path.join(sessionPath, 'creds.json'))) reservedSessions.add(sessionPath)
    }
  }
}
for (const socket of global.conns) {
  if (socket !== global.conn && socket?.sessionPath) reservedSessions.add(path.resolve(socket.sessionPath))
}
for (const sessionPath of pendingSubBots) reservedSessions.add(path.resolve(sessionPath))
const existingSession = fs.existsSync(path.join(pathJoaKingSubBot, 'creds.json'))
if (pendingSubBots.has(resolvedSessionPath)) {
  return conn.reply(m.chat, 'Ya hay una solicitud de subbot pendiente para esta cuenta.', m)
}
if (!existingSession && reservedSessions.size >= getSubBotLimit()) {
  return conn.reply(m.chat, `Se alcanzó el límite de *${getSubBotLimit()} subbots*. El owner principal puede cambiarlo con ${usedPrefix}editsubbot <número>.`, m)
}
pendingSubBots.add(resolvedSessionPath)
const pendingTimeout = setTimeout(() => pendingSubBots.delete(resolvedSessionPath), 120000)
pendingTimeout.unref?.()
if (!fs.existsSync(pathJoaKingSubBot)){
fs.mkdirSync(pathJoaKingSubBot, { recursive: true })
}
JoaKingSubBotOptions.pathJoaKingSubBot = pathJoaKingSubBot
JoaKingSubBotOptions.ownerJid = ownerJid
JoaKingSubBotOptions.m = m
JoaKingSubBotOptions.conn = conn
JoaKingSubBotOptions.args = args
JoaKingSubBotOptions.usedPrefix = usedPrefix
JoaKingSubBotOptions.command = command
JoaKingSubBotOptions.fromCommand = true
JoaKingSubBot(JoaKingSubBotOptions).catch((error) => {
  clearTimeout(pendingTimeout)
  pendingSubBots.delete(resolvedSessionPath)
  console.error('[SUBBOT] No se pudo iniciar la solicitud:', error?.stack || error)
  conn.reply(m.chat, `No se pudo iniciar el subbot.\n> ${error?.message || error}`, m)
})
global.db.data.users[m.sender].Subs = new Date * 1
}
handler.help = ['qr [número]', 'code <número>']
handler.tags = ['serbot']
handler.command = ['qr', 'code']
export default handler 

export async function JoaKingSubBot(options) {
let { pathJoaKingSubBot, ownerJid, m, conn, args, usedPrefix, command } = options
const subBotRoot = path.resolve(process.cwd(), global.jadi || 'Sessions/SubBot')
if (!pathJoaKingSubBot) {
pathJoaKingSubBot = path.join(subBotRoot, String((m?.sender || Date.now()).split('@')[0] || Date.now()))
}
const subBotOwnerJid = ownerJid || m?.sender || `${path.basename(pathJoaKingSubBot)}@s.whatsapp.net`
const releasePendingSlot = () => global.subBotPending?.delete(path.resolve(pathJoaKingSubBot))
const notifyCommand = async (text) => {
if (!options.fromCommand || !m?.chat) return
try {
await conn.sendMessage(m.chat, { text }, { quoted: m })
} catch (error) {
console.error('[SUBBOT] No se pudo enviar el estado de conexión al chat de solicitud:', error)
}
}
if (command === 'code') {
command = 'qr'
args = Array.isArray(args) ? [...args] : []
args.unshift('code')
}
const explicitNumber = String(Array.isArray(args) ? args.join(' ') : '')
  .match(/\+?\s*\d[\d\s().-]{6,}\d/)?.[0]
const mcode = command === 'qr' && Boolean(explicitNumber) ||
  Boolean(args[0] && /(--code|code)/.test(args[0].trim())) ||
  Boolean(args[1] && /(--code|code)/.test(args[1].trim()))
const pairingNumber = mcode ? (
  global.getSubBotPairingNumber
    ? global.getSubBotPairingNumber(explicitNumber, m?.sender, global.botNumber)
    : String(explicitNumber || global.botNumber || '').replace(/\D/g, '')
) : ''
if (mcode && (!pairingNumber || pairingNumber.length < 8 || pairingNumber.length > 15)) {
await notifyCommand('⚠️ No pude detectar un número válido para vincular el subbot. Usa %code +número o %qr +número.')
releasePendingSlot()
return
}
let txtQR
if (mcode) {
args[0] = args[0].replace(/^--code$|^code$/, "").trim()
if (args[1]) args[1] = args[1].replace(/^--code$|^code$/, "").trim()
if (args[0] == "") args[0] = undefined
}
const pathCreds = path.join(pathJoaKingSubBot, "creds.json")
if (!fs.existsSync(pathJoaKingSubBot)){
fs.mkdirSync(pathJoaKingSubBot, { recursive: true })}
try {
const serializedAuthState = explicitNumber ? undefined : args[0]
serializedAuthState ? fs.writeFileSync(pathCreds, JSON.stringify(JSON.parse(Buffer.from(serializedAuthState, "base64").toString("utf-8")), null, '\t')) : ""
} catch {
conn.reply(m.chat, `ꕥ Use correctamente el comando » ${usedPrefix + command}`, m)
return
}
try {
let latest
try {
latest = await baileys.fetchLatestWaWebVersion()
} catch (error) {
latest = { isLatest: false, error }
}
let version = latest?.version
if (!latest?.isLatest) {
try {
const published = await fetchLatestBaileysVersion()
if (Array.isArray(published?.version)) version = published.version
} catch (error) {
if (!Array.isArray(version)) throw error
console.warn('[SUBBOT] No se pudo consultar la versión publicada por Baileys:', error?.message || error)
}
}
if (!Array.isArray(version) || version.length !== 3) {
throw new Error('Baileys no devolvió una versión válida de WhatsApp Web.')
}
const msgRetry = (MessageRetryMap) => { }
const msgRetryCache = new NodeCache()
const authState = withAuthStateFileRetry(await useMultiFileAuthState(pathJoaKingSubBot), pathJoaKingSubBot)
const { state, saveState, saveCreds } = authState
const connectionOptions = {
logger: pino({ level: "fatal" }),
printQRInTerminal: false,
auth: { creds: state.creds, keys: makeCacheableSignalKeyStore(state.keys, pino({level: 'silent'})) },
msgRetry,
msgRetryCache, 
browser: ['Windows', 'Firefox'],
version: version,
generateHighQualityLinkPreview: true,
syncFullHistory: false,
shouldSyncHistoryMessage: () => false
}
let sock = makeWASocket(connectionOptions)
sock.subBotOwnerJid = subBotOwnerJid
sock.sessionPath = pathJoaKingSubBot
sock.isInit = false
let pairingFailureNotified = false
let pairingQrReceived = false
let isInit = true
setTimeout(async () => {
if (!sock.user) {
releasePendingSlot()
try { fs.rmSync(pathJoaKingSubBot, { recursive: true, force: true }) } catch {}
try { sock.ws?.close() } catch {}
sock.ev.removeAllListeners()
let i = global.conns.indexOf(sock)
if (i >= 0) global.conns.splice(i, 1)
console.log(`[AUTO-LIMPIEZA] Sesión ${path.basename(pathJoaKingSubBot)} eliminada credenciales invalidos.`)
}}, mcode ? 120000 : 60000)
async function connectionUpdate(update) {
const { connection, lastDisconnect, isNewLogin, qr } = update
if (qr) pairingQrReceived = true
if (isNewLogin) sock.isInit = false
if (qr && !mcode) {
if (m?.chat) {
txtQR = await conn.sendMessage(m.chat, { image: await qrcode.toBuffer(qr, { scale: 8 }), caption: rtx.trim()}, { quoted: m})
} else {
return 
}
if (txtQR && txtQR.key) {
setTimeout(() => { conn.sendMessage(m.sender, { delete: txtQR.key })}, 30000)
}
return
}
const endSesion = async (loaded) => {
if (!loaded) {
try {
sock.ws.close()
} catch {
}
sock.ev.removeAllListeners()
let i = global.conns.indexOf(sock)                
if (i < 0) return 
delete global.conns[i]
global.conns.splice(i, 1)
}}
const reason = lastDisconnect?.error?.output?.statusCode || lastDisconnect?.error?.output?.payload?.statusCode
if (connection === 'close' && sock.intentionalDisconnect) {
releasePendingSlot()
try {
fs.rmSync(pathJoaKingSubBot, { recursive: true, force: true })
} catch (error) {
console.error(`[SUBBOT] No se pudo eliminar la sesión desconectada ${path.basename(pathJoaKingSubBot)}:`, error)
}
sock.ev.removeAllListeners()
const index = global.conns.indexOf(sock)
if (index >= 0) global.conns.splice(index, 1)
return
}
if (connection === 'close') {
if (reason === 428) {
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ La conexión (+${path.basename(pathJoaKingSubBot)}) fue cerrada inesperadamente. Intentando reconectar...\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
await creloadHandler(true).catch(console.error)
}
if (reason === 408) {
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ La conexión (+${path.basename(pathJoaKingSubBot)}) se perdió o expiró. Razón: ${reason}. Intentando reconectar...\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
await creloadHandler(true).catch(console.error)
}
if (reason === 440) {
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ La conexión (+${path.basename(pathJoaKingSubBot)}) fue reemplazada por otra sesión activa.\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
await notifyCommand('⚠️ WhatsApp cerró la conexión porque detectó otra sesión activa. Cierra la sesión anterior desde Dispositivos vinculados y vuelve a intentar.')
}
if (reason == 405 || reason == 401) {
releasePendingSlot()
pairingFailureNotified = true
const requestingUser = m?.sender ? global.db.data?.users?.[m.sender] : null
if (requestingUser) requestingUser.Subs = 0
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ La sesión (+${path.basename(pathJoaKingSubBot)}) fue cerrada. Credenciales no válidas o dispositivo desconectado manualmente.\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
await notifyCommand('⚠️ WhatsApp cerró la conexión antes de completar la vinculación (401/405). Vuelve a iniciar con %qr o %code +número y completa el proceso enseguida.')
try {
fs.rmSync(pathJoaKingSubBot, { recursive: true, force: true })
} catch (error) {
console.error(`[SUBBOT] No se pudo eliminar la sesión ${path.basename(pathJoaKingSubBot)}:`, error)
}
}
if (reason === 500) {
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ Conexión perdida en la sesión (+${path.basename(pathJoaKingSubBot)}). Borrando datos...\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
if (options.fromCommand) m?.chat ? await conn.sendMessage(`${path.basename(pathJoaKingSubBot)}@s.whatsapp.net`, {text : '⚠︎ Conexión perdida.\n\n> ☁︎ Intenté conectarse manualmente para volver a ser *SUB-BOT*' }, { quoted: m || null }) : ""
return creloadHandler(true).catch(console.error)
}
if (reason === 515) {
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ Reinicio automático para la sesión (+${path.basename(pathJoaKingSubBot)}).\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
await creloadHandler(true).catch(console.error)
}
if (reason === 403) {
console.log(chalk.bold.magentaBright(`\n╭┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡\n┆ Sesión cerrada o cuenta en soporte para la sesión (+${path.basename(pathJoaKingSubBot)}).\n╰┄┄┄┄┄┄┄┄┄┄┄┄┄┄ • • • ┄┄┄┄┄┄┄┄┄┄┄┄┄┄⟡`))
try {
fs.rmSync(pathJoaKingSubBot, { recursive: true, force: true })
} catch (error) {
console.error(`[SUBBOT] No se pudo eliminar la sesión ${path.basename(pathJoaKingSubBot)}:`, error)
}
}}
if (global.db.data == null) loadDatabase()
if (connection == `open`) {
if (!global.db.data?.users) loadDatabase()
await joinChannels(conn)
releasePendingSlot()
let userName, userJid 
userName = sock.authState.creds.me.name || 'Anónimo'
userJid = sock.authState.creds.me.jid || `${path.basename(pathJoaKingSubBot)}@s.whatsapp.net`
console.log(chalk.bold.cyanBright(`\n❒⸺⸺⸺⸺【• SUB-BOT •】⸺⸺⸺⸺❒\n│\n│ ❍ ${userName} (+${path.basename(pathJoaKingSubBot)}) conectado exitosamente.\n│\n❒⸺⸺⸺【• CONECTADO •】⸺⸺⸺❒`))
sock.isInit = true
global.conns.push(sock)
m?.chat ? await conn.sendMessage(m.chat, { text: isSubBotConnected(m.sender) ? `@${m.sender.split('@')[0]}, ya estás conectado, leyendo mensajes entrantes...` : `❀ Has registrado un nuevo *Sub-Bot!* [@${m.sender.split('@')[0]}]\n\n> Puedes ver la información del bot usando el comando *#infobot*`, mentions: [m.sender] }, { quoted: m }) : ''
}}
setInterval(async () => {
if (!sock.user) {
try { sock.ws.close() } catch (e) {}
sock.ev.removeAllListeners()
let i = global.conns.indexOf(sock)
if (i < 0) return
delete global.conns[i]
global.conns.splice(i, 1)
}}, 60000)
let handler = await import('../handler.js')
let creloadHandler = async function (restatConn) {
try {
const Handler = await import(`../handler.js?update=${Date.now()}`).catch(console.error)
if (Object.keys(Handler || {}).length) handler = Handler
} catch (e) {
console.error('⚠︎ Nuevo error: ', e)
}
if (restatConn) {
const oldChats = sock.chats
try { sock.ws.close() } catch { }
sock.ev.removeAllListeners()
sock = makeWASocket(connectionOptions, { chats: oldChats })
sock.subBotOwnerJid = subBotOwnerJid
sock.sessionPath = pathJoaKingSubBot
isInit = true
}
if (!isInit) {
sock.ev.off("messages.upsert", sock.handler)
sock.ev.off("connection.update", sock.connectionUpdate)
sock.ev.off('creds.update', sock.credsUpdate)
}
sock.handler = handler.handler.bind(sock)
sock.connectionUpdate = (update) => {
connectionUpdate(update).catch(async (error) => {
console.error('[SUBBOT] Error procesando la actualización de conexión:', error)
await notifyCommand(`⚠️ Error durante la vinculación: ${error?.message || 'error inesperado'}. Vuelve a intentar con %qr o %code +número.`)
})
}
sock.credsUpdate = saveCreds.bind(sock, true)
sock.ev.on("messages.upsert", sock.handler)
sock.ev.on("connection.update", sock.connectionUpdate)
sock.ev.on("creds.update", sock.credsUpdate)
global.plugins?.['mudae.js']?.init?.(sock)
global.plugins?.['confess.js']?.init?.(sock)
global.plugins?.['botamigo.js']?.init?.(sock)
global.plugins?.['geocapi.js']?.init?.(sock)
global.plugins?.['parejavotada.js']?.init?.(sock)
global.plugins?.['_infomessage.js']?.init?.(sock)
global.plugins?.['_welcome.js']?.init?.(sock)
isInit = false
return true
}
await creloadHandler(false)
if (mcode) {
void (async () => {
try {
console.log('[SUBBOT-CODE] Esperando la respuesta inicial de WhatsApp para solicitar el código...')
if (!pairingQrReceived) await sock.waitForConnectionUpdate((update) => Boolean(update.qr), 60_000)
await sock.waitForSocketOpen()
console.log('[SUBBOT-CODE] Conexión lista; solicitando el código de vinculación...')
let secret = await sock.requestPairingCode(pairingNumber)
secret = secret.match(/.{1,4}/g)?.join('-') || secret
const instructions = await conn.sendMessage(m.chat, { text: rtx2 }, { quoted: m })
const codeMessage = await m.reply(secret)
console.log('[SUBBOT-CODE] Código de vinculación solicitado correctamente.')
for (const key of [instructions?.key, codeMessage?.key].filter(Boolean)) {
setTimeout(() => {
conn.sendMessage(m.chat, { delete: key }).catch((error) => console.warn('[SUBBOT-CODE] No se pudo eliminar el mensaje de vinculación:', error?.message || error))
}, 30_000)
}
} catch (error) {
console.error('[SUBBOT-CODE] No se pudo solicitar el código de vinculación:', error)
if (!pairingFailureNotified) {
await notifyCommand(`⚠️ No se pudo generar el código de vinculación: ${error?.message || 'WhatsApp no respondió a tiempo'}. Vuelve a intentar con %code +número.`)
}
}
})()
}
} catch (error) {
releasePendingSlot()
console.error('[SUBBOT] No se pudo preparar la conexión:', error)
await notifyCommand(`⚠️ No se pudo iniciar el subbot: ${error?.message || 'error inesperado'}.`)
}
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
function sleep(ms) {
return new Promise(resolve => setTimeout(resolve, ms));}
function msToTime(duration) {
var milliseconds = parseInt((duration % 1000) / 100),
seconds = Math.floor((duration / 1000) % 60),
minutes = Math.floor((duration / (1000 * 60)) % 60),
hours = Math.floor((duration / (1000 * 60 * 60)) % 24)
hours = (hours < 10) ? '0' + hours : hours
minutes = (minutes < 10) ? '0' + minutes : minutes
seconds = (seconds < 10) ? '0' + seconds : seconds
return minutes + ' m y ' + seconds + ' s '
}

async function joinChannels(sock) {
for (const value of Object.values(global.ch)) {
if (typeof value === 'string' && value.endsWith('@newsletter')) {
await sock.newsletterFollow(value).catch(() => {})
}}}
