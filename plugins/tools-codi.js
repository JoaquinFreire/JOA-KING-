import fs from 'fs/promises'
import path from 'path'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { decodeAIRich, sendHtmlApp } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'
import { decorateHtmlApp, findHtmlAppSource } from '../lib/html-app-source.js'

const registryPath = path.resolve('lib/custom-html-apps.json')
const maxHtmlBytes = 256 * 1024
const sections = new Set(['fun', 'utilities', 'profiles', 'groups', 'mudae', 'descargas', 'sockets', 'anime'])
const memoryStorageScript = `(()=>{const values=new Map();globalThis.appStorage={get length(){return values.size},key(index){return [...values.keys()][index]??null},getItem(key){key=String(key);return values.has(key)?values.get(key):null},setItem(key,value){values.set(String(key),String(value))},removeItem(key){values.delete(String(key))},clear(){values.clear()}}})();`
const visibilitySchedulerScript = `(()=>{const nativeRequestAnimationFrame=globalThis.requestAnimationFrame.bind(globalThis);const nativeCancelAnimationFrame=globalThis.cancelAnimationFrame.bind(globalThis);const nativeSetInterval=globalThis.setInterval.bind(globalThis);const nativeClearInterval=globalThis.clearInterval.bind(globalThis);let nextFrame=0;let nextInterval=0;const activeFrames=new Map();const deferredFrames=new Map();const intervals=new Map();const scheduleFrame=(id,callback)=>{if(document.hidden){deferredFrames.set(id,callback);return}const nativeId=nativeRequestAnimationFrame(timestamp=>{activeFrames.delete(id);if(document.hidden){deferredFrames.set(id,callback);return}callback(timestamp)});activeFrames.set(id,{nativeId,callback})};const startInterval=timer=>{if(document.hidden||timer.nativeId!==null)return;timer.nativeId=nativeSetInterval(()=>{if(!document.hidden)timer.callback(...timer.args)},timer.delay)};globalThis.requestAnimationFrame=callback=>{const id=++nextFrame;scheduleFrame(id,callback);return id};globalThis.cancelAnimationFrame=id=>{deferredFrames.delete(id);const frame=activeFrames.get(id);if(frame){nativeCancelAnimationFrame(frame.nativeId);activeFrames.delete(id)}};globalThis.setInterval=(callback,delay,...args)=>{const id=++nextInterval;const timer={callback,delay,args,nativeId:null};intervals.set(id,timer);startInterval(timer);return id};globalThis.clearInterval=id=>{const timer=intervals.get(id);if(!timer)return;if(timer.nativeId!==null)nativeClearInterval(timer.nativeId);intervals.delete(id)};document.addEventListener('visibilitychange',()=>{if(document.hidden){for(const [id,frame] of activeFrames){nativeCancelAnimationFrame(frame.nativeId);activeFrames.delete(id);deferredFrames.set(id,frame.callback)}for(const timer of intervals.values()){if(timer.nativeId!==null){nativeClearInterval(timer.nativeId);timer.nativeId=null}}return}for(const [id,callback] of deferredFrames){deferredFrames.delete(id);scheduleFrame(id,callback)}for(const timer of intervals.values())startInterval(timer)})})();`

const injectBootstrap = (source, scripts) => {
  const bootstrap = `<script>${scripts.join(';')}</script>`
  const scriptStart = source.search(/<script\b/i)
  if (scriptStart >= 0) return `${source.slice(0, scriptStart)}${bootstrap}${source.slice(scriptStart)}`
  const bodyEnd = source.search(/<\/body\s*>/i)
  if (bodyEnd >= 0) return `${source.slice(0, bodyEnd)}${bootstrap}${source.slice(bodyEnd)}`
  return `${bootstrap}${source}`
}

const prepareHtmlApp = (source) => {
  let html = source
  const usesMemoryStorage = /\b(?:localStorage|sessionStorage)\b/.test(html)
  const usesAnimationLoop = /\brequestAnimationFrame\s*\(|\bsetInterval\s*\(/.test(html)
  const hasVisibilityGuard = /document\.(?:hidden|visibilityState)|visibilitychange|IntersectionObserver/.test(html)
  const bootstrap = []
  if (usesMemoryStorage) {
    html = html.replace(/\b(?:(?:window|globalThis)\.)?(?:localStorage|sessionStorage)\b/g, 'appStorage')
    bootstrap.push(memoryStorageScript)
  }
  if (usesAnimationLoop && !hasVisibilityGuard) bootstrap.push(visibilitySchedulerScript)
  return bootstrap.length ? injectBootstrap(html, bootstrap) : html
}

const readRegistry = async () => {
  try {
    const parsed = JSON.parse(await fs.readFile(registryPath, 'utf8'))
    return Array.isArray(parsed.apps) ? parsed.apps : []
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}

const unwrapCodeFence = (source) => source.replace(/^```(?:html|javascript|js|css)?\s*\n?([\s\S]*?)\n?```$/i, '$1').trim()

const rawMessageText = (message) => {
  if (!message || typeof message !== 'object') return ''
  for (const key of ['conversation', 'text', 'caption', 'contentText', 'hydratedContentText']) {
    if (typeof message[key] === 'string' && message[key].trim()) return message[key]
  }
  for (const key of [
    'extendedTextMessage', 'imageMessage', 'videoMessage', 'documentMessage', 'documentWithCaptionMessage',
    'ephemeralMessage', 'viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension', 'botForwardedMessage',
  ]) {
    const nested = message[key]
    if (!nested) continue
    if (typeof nested === 'string') return nested
    if (typeof nested.text === 'string' && nested.text.trim()) return nested.text
    if (typeof nested.caption === 'string' && nested.caption.trim()) return nested.caption
    if (nested.message) {
      const found = rawMessageText(nested.message)
      if (found) return found
    }
  }
  return ''
}

const extractCodeFromRichMessage = (message) => {
  const visited = new Set()
  const pending = [{ value: message, depth: 0 }]
  let htmlPayload = ''
  let codePayload = ''
  while (pending.length && visited.size < 2500) {
    const { value, depth } = pending.shift()
    if (!value || typeof value !== 'object' || visited.has(value) || depth > 18) continue
    visited.add(value)
    let rich = null
    try {
      rich = decodeAIRich(value)
    } catch {}
    if (rich) {
      const primitives = [...rich.sections, ...rich.footerSections]
        .flatMap((section) => {
          const view = section?.view_model
          return Array.isArray(view?.primitives) ? view.primitives : view?.primitive ? [view.primitive] : []
        })
      pending.push({ value: [primitives, rich.embeddedScreens], depth: depth + 1 })
    }
    for (const [key, nested] of Object.entries(value)) {
      if (typeof nested === 'string') {
        if (key === 'payload' && /<(?:!doctype\s+html|html\b|head\b|body\b|script\b|canvas\b)/i.test(nested)) htmlPayload ||= nested
        if (['code', 'source', 'codeText'].includes(key) && nested.trim()) codePayload ||= nested
        continue
      }
      if (nested && typeof nested === 'object') pending.push({ value: nested, depth: depth + 1 })
    }
  }
  return htmlPayload || codePayload
}

const decodeTextBuffer = (buffer) => {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > maxHtmlBytes || buffer.includes(0)) return ''
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).trim()
  } catch {
    return ''
  }
}

const getQuotedDocumentInfo = (messages) => {
  const visited = new Set()
  const pending = [...messages]
  let fallback = { mimeType: '', fileName: '' }
  while (pending.length && visited.size < 2500) {
    const value = pending.shift()
    if (!value || typeof value !== 'object' || visited.has(value)) continue
    visited.add(value)
    const mimeType = typeof value.mimetype === 'string' ? value.mimetype : ''
    const fileName = typeof value.fileName === 'string' ? value.fileName : ''
    if (mimeType || fileName) {
      fallback = { mimeType, fileName }
      if (/^(?:text\/|application\/(?:json|javascript|xml|xhtml|octet-stream))/.test(mimeType) ||
        /\.(?:html?|txt|css|js|mjs|json|xml)$/i.test(fileName)) return fallback
    }
    for (const nested of Object.values(value)) {
      if (nested && typeof nested === 'object') pending.push(nested)
    }
  }
  return fallback
}

const getQuotedCode = async (m) => {
  const quotedMessage = m.quoted?.vM || m.quoted?.fakeObj || m.quoted?.message || m.quoted?.mediaMessage || m.quoted
  const contextQuotedMessage = m.msg?.contextInfo?.quotedMessage ||
    m.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.message?.imageMessage?.contextInfo?.quotedMessage ||
    m.message?.videoMessage?.contextInfo?.quotedMessage ||
    m.message?.documentMessage?.contextInfo?.quotedMessage
  const quotedId = m.quoted?.id || m.msg?.contextInfo?.stanzaId
  const cache = global.__antideleteMessages
  const cachedMessage = quotedId && (
    cache?.get(`${m.chat}:${quotedId}`) || cache?.get(quotedId)
  )
  let storedMessage = null
  if (!cachedMessage && quotedId && typeof m.conn?.loadMessage === 'function') {
    storedMessage = await m.conn.loadMessage(quotedId).catch(() => null)
  }
  const candidates = [quotedMessage, contextQuotedMessage, cachedMessage, storedMessage].filter(Boolean)
  const sentAppSource = await findHtmlAppSource(quotedId, candidates)
  if (sentAppSource) return sentAppSource
  for (const candidate of candidates) {
    const richCode = extractCodeFromRichMessage(candidate)
    if (richCode) return unwrapCodeFence(richCode)
  }

  const { mimeType, fileName } = getQuotedDocumentInfo([m.quoted, ...candidates])
  const isTextFile = /^(?:text\/|application\/(?:json|javascript|xml|xhtml|octet-stream))/.test(mimeType) ||
    /\.(?:html?|txt|css|js|mjs|json|xml)$/i.test(fileName)
  if (isTextFile && typeof m.quoted?.download === 'function') {
    try {
      const source = decodeTextBuffer(await m.quoted.download())
      if (source) return unwrapCodeFence(source)
    } catch (error) {
      console.warn('[CODI] No se pudo descargar el documento citado:', error?.message || error)
    }
  }
  const quotedText = [m.quoted?.text, m.quoted?.caption, m.quoted?.msg?.text, m.quoted?.msg?.caption]
    .find((value) => typeof value === 'string' && value.trim())
  if (quotedText) return unwrapCodeFence(quotedText)
  for (const candidate of candidates) {
    const source = rawMessageText(candidate?.message || candidate)
    if (source) return unwrapCodeFence(source)
  }
  return ''
}

const getHttpsOrigins = (source) => [...new Set(
  [...source.matchAll(/https:\/\/[a-z\d.-]+(?::\d+)?/gi)].map(([url]) => new URL(url).origin)
)]

const validateHtml = (html) => {
  if (!/<(?:!doctype\s+html|html\b|head\b|body\b|script\b|canvas\b)/i.test(html)) {
    throw new Error('El codigo citado no parece una mini app HTML. Extrae el codigo con %codi y responde a ese HTML con %intcode nombre + fun.')
  }
  const report = checkHtmlApp(html, { maxBytes: maxHtmlBytes })
  const networkProblems = report.problems.filter((problem) =>
    problem.startsWith('a call over the HTTP stack') || problem.includes('remote subresource')
  )
  const origins = getHttpsOrigins(html)
  const insecureRemoteResource = /\b(?:src|href)\s*=\s*["']?http:\/\//i.test(html)
  const canUseNetwork = networkProblems.length > 0 && origins.length > 0 && !insecureRemoteResource
  const problems = report.problems.filter((problem) => !canUseNetwork || !networkProblems.includes(problem))
  if (problems.length) throw new Error(problems.slice(0, 4).join('\n'))
  return canUseNetwork ? origins : []
}

const handler = async (m, { conn, command, text, usedPrefix, isOwner, isROwner }) => {
  if (command === 'codi') {
    const source = await getQuotedCode(m)
    if (!source) {
      const quotedType = m.quoted?.mtype || m.quoted?.mediaType || 'sin cita detectable'
      console.log(`[CODI] No se encontró texto/código en la cita. tipo=${quotedType} chat=${m.chat} id=${m.quoted?.id || 'sin-id'}`)
      return conn.reply(m.chat, `No pude leer codigo del mensaje citado (tipo: ${quotedType}). Si elegiste Descargar y el archivo quedo en tu telefono, envialo al chat como archivo .html o .txt y responde a ese archivo con %codi.`, m)
    }
    if (Buffer.byteLength(source, 'utf8') > 48 * 1024) {
      return conn.sendMessage(m.chat, {
        document: Buffer.from(source, 'utf8'),
        mimetype: 'text/plain',
        fileName: 'codigo.txt',
        caption: 'Codigo extraido del mensaje citado.',
      }, { quoted: m })
    }
    return conn.reply(m.chat, `\`\`\`\n${source}\n\`\`\``, m)
  }

  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede registrar mini apps con %intcode.', m)
  const parts = String(text || '').split('+').map((part) => part.trim())
  if (parts.length !== 3 || !/^[a-z][a-z0-9_-]{1,31}$/i.test(parts[0]) || !sections.has(parts[1].toLowerCase()) || !parts[2] || parts[2].length > 120) {
    return conn.reply(m.chat, `Uso: responde al codigo HTML con ${usedPrefix}intcode <nombre> + <seccion> + <descripcion>\nSecciones: fun, utilities, profiles, groups, mudae, descargas, sockets o anime. La descripcion admite hasta 120 caracteres.`, m)
  }
  const source = await getQuotedCode(m)
  if (!source) return conn.reply(m.chat, `Responde al codigo HTML y usa ${usedPrefix}intcode <nombre> + <seccion>.`, m)
  const name = parts[0].toLowerCase()
  const section = parts[1].toLowerCase()
  const description = parts[2].replace(/\s+/g, ' ').trim()
  const html = decorateHtmlApp(prepareHtmlApp(source), {
    botName: global.botname || 'JOA-KING',
    appName: name,
    description,
  })
  try {
    validateHtml(html)
    const registry = await readRegistry()
    const commandConflict = ['codi', 'intcode'].includes(name) || Object.entries(global.plugins || {}).some(([filename, plugin]) =>
      !['tools-codi.js', 'custom-html-apps.js'].includes(filename) && (Array.isArray(plugin?.command) ? plugin.command : [plugin?.command])
        .some((registered) => typeof registered === 'string' && registered.toLowerCase() === name)
    )
    if (commandConflict) return conn.reply(m.chat, `El comando ${name} ya está usado por el bot.`, m)

    const existing = registry.find((app) => app.name === name)
    const app = { name, section, description, html, updatedAt: Date.now() }
    const next = existing ? registry.map((item) => item.name === name ? app : item) : [...registry, app]
    await fs.mkdir(path.dirname(registryPath), { recursive: true })
    await fs.writeFile(registryPath, `${JSON.stringify({ apps: next }, null, 2)}\n`, 'utf8')
    if (typeof global.reload === 'function') {
      await global.reload(null, 'custom-html-apps.js')
      if (!global.plugins?.['custom-html-apps.js']?.command?.includes(name)) {
        throw new Error('Se guardo la app, pero el bot no pudo cargar el comando. Reinicia el bot y revisa el error de carga.')
      }
    }
    return conn.reply(m.chat, `Mini app *${name}* registrada en *${section}*. Ya puedes usar ${usedPrefix}${name} y aparece en %menu ${section}.`, m)
  } catch (error) {
    console.error('[INTCODE] No se pudo registrar la mini app:', error?.stack || error)
    return conn.reply(m.chat, `No se pudo registrar la mini app.\n> ${error.message}`, m)
  }
}

handler.help = ['codi', 'intcode <nombre> + <seccion>']
handler.tags = ['fun', 'owner']
handler.command = ['codi', 'intcode']

export default handler
