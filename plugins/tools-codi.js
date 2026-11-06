import fs from 'fs/promises'
import path from 'path'
import { downloadContentFromMessage } from '@whiskeysockets/baileys'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { decodeAIRich, sendHtmlApp } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'
import { decorateHtmlApp, findHtmlAppSource } from '../lib/html-app-source.js'

const registryPath = path.resolve('lib/custom-html-apps.json')
const maxHtmlBytes = 256 * 1024
const maxSourceBytes = 1024 * 1024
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
        if (key === 'payload' && /<(?:!doctype\s+html|html\b|head\b|body\b|script\b|canvas\b)/i.test(nested)) htmlPayload = htmlPayload || nested
        if (['code', 'source', 'codeText'].includes(key) && nested.trim()) codePayload = codePayload || nested
        continue
      }
      if (nested && typeof nested === 'object') pending.push({ value: nested, depth: depth + 1 })
    }
  }
  return htmlPayload || codePayload
}

const decodeTextBuffer = (buffer) => {
  if (!(Buffer.isBuffer(buffer) || buffer instanceof Uint8Array) || !buffer.length || buffer.length > maxSourceBytes || buffer.includes(0)) return ''
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).trim()
  } catch {
    return ''
  }
}

const shrinkPcmWav = (encodedWav) => {
  let wav
  try {
    wav = Buffer.from(encodedWav.replace(/\s+/g, ''), 'base64')
  } catch {
    return null
  }
  if (wav.length < 44 || wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') return null

  let format = null
  let dataOffset = -1
  let dataLength = 0
  for (let offset = 12; offset + 8 <= wav.length;) {
    const chunkName = wav.toString('ascii', offset, offset + 4)
    const chunkLength = wav.readUInt32LE(offset + 4)
    const chunkStart = offset + 8
    if (chunkStart + chunkLength > wav.length) return null
    if (chunkName === 'fmt ' && chunkLength >= 16) {
      format = {
        encoding: wav.readUInt16LE(chunkStart),
        channels: wav.readUInt16LE(chunkStart + 2),
        sampleRate: wav.readUInt32LE(chunkStart + 4),
        blockAlign: wav.readUInt16LE(chunkStart + 12),
        bitsPerSample: wav.readUInt16LE(chunkStart + 14),
      }
    } else if (chunkName === 'data') {
      dataOffset = chunkStart
      dataLength = chunkLength
    }
    offset = chunkStart + chunkLength + (chunkLength % 2)
  }
  if (!format || dataOffset < 0 || format.encoding !== 1 || ![1, 2].includes(format.channels) ||
    ![8, 16, 24, 32].includes(format.bitsPerSample) || !format.sampleRate || !format.blockAlign) return null

  const bytesPerSample = format.bitsPerSample / 8
  if (format.blockAlign < bytesPerSample * format.channels) return null
  const frameCount = Math.floor(dataLength / format.blockAlign)
  if (!frameCount) return null
  const targetRate = Math.min(format.sampleRate, 11025)
  const targetFrames = Math.max(1, Math.floor(frameCount * targetRate / format.sampleRate))
  const result = Buffer.alloc(44 + targetFrames)
  result.write('RIFF', 0, 'ascii')
  result.writeUInt32LE(result.length - 8, 4)
  result.write('WAVEfmt ', 8, 'ascii')
  result.writeUInt32LE(16, 16)
  result.writeUInt16LE(1, 20)
  result.writeUInt16LE(1, 22)
  result.writeUInt32LE(targetRate, 24)
  result.writeUInt32LE(targetRate, 28)
  result.writeUInt16LE(1, 32)
  result.writeUInt16LE(8, 34)
  result.write('data', 36, 'ascii')
  result.writeUInt32LE(targetFrames, 40)

  const readSample = (offset) => {
    if (format.bitsPerSample === 8) return (wav[offset] - 128) / 128
    if (format.bitsPerSample === 16) return wav.readInt16LE(offset) / 32768
    if (format.bitsPerSample === 24) {
      let sample = wav[offset] | (wav[offset + 1] << 8) | (wav[offset + 2] << 16)
      if (sample & 0x800000) sample |= 0xff000000
      return sample / 8388608
    }
    return wav.readInt32LE(offset) / 2147483648
  }
  for (let targetIndex = 0; targetIndex < targetFrames; targetIndex++) {
    const sourceIndex = Math.min(frameCount - 1, Math.floor(targetIndex * format.sampleRate / targetRate))
    let mixed = 0
    for (let channel = 0; channel < format.channels; channel++) {
      mixed += readSample(dataOffset + sourceIndex * format.blockAlign + channel * bytesPerSample)
    }
    const normalized = Math.max(-1, Math.min(1, mixed / format.channels))
    result[44 + targetIndex] = Math.max(0, Math.min(255, Math.round(normalized * 127 + 128)))
  }
  return result.toString('base64')
}

const optimizeInlineWavDataUris = (source) => {
  let optimizedAudioCount = 0
  const html = source.replace(/data:audio\/(?:wav|x-wav);base64,([a-z\d+/=\s]+)(?=["'])/gi, (whole, encodedWav) => {
    const optimized = shrinkPcmWav(encodedWav)
    if (!optimized || optimized.length >= encodedWav.replace(/\s+/g, '').length) return whole
    optimizedAudioCount++
    return `data:audio/wav;base64,${optimized}`
  })
  return { html, optimizedAudioCount }
}

const downloadQuotedTextDocument = async (candidates) => {
  const messageTypes = ['documentMessage', 'documentWithCaptionMessage']
  const visited = new Set()
  const pending = [...candidates]
  while (pending.length && visited.size < 2500) {
    const current = pending.shift()
    if (!current || typeof current !== 'object' || visited.has(current)) continue
    visited.add(current)
    for (const type of messageTypes) {
      const document = current[type] || (type === 'documentMessage' && current.mtype === type ? current.msg : null)
      if (!document || typeof document !== 'object') continue
      try {
        const stream = await downloadContentFromMessage(document, 'document')
        const chunks = []
        let size = 0
        for await (const chunk of stream) {
          size += chunk.length
          if (size > maxSourceBytes) return ''
          chunks.push(chunk)
        }
        return decodeTextBuffer(Buffer.concat(chunks))
      } catch (error) {
        console.warn('[CODI] No se pudo descargar directamente el documento citado:', error?.message || error)
      }
    }
    for (const nested of Object.values(current)) {
      if (nested && typeof nested === 'object') pending.push(nested)
    }
  }
  return ''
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
  if (isTextFile) {
    const source = await downloadQuotedTextDocument(candidates)
    if (source) return unwrapCodeFence(source)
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
  const { html: compactSource, optimizedAudioCount } = optimizeInlineWavDataUris(source)
  const html = decorateHtmlApp(prepareHtmlApp(compactSource), {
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
    const audioNote = optimizedAudioCount
      ? `\nOptimizé ${optimizedAudioCount} audio(s) WAV incrustado(s) para respetar el límite de 256 KB.`
      : ''
    return conn.reply(m.chat, `Mini app *${name}* registrada en *${section}*. Ya puedes usar ${usedPrefix}${name} y aparece en %menu ${section}.${audioNote}`, m)
  } catch (error) {
    console.error('[INTCODE] No se pudo registrar la mini app:', error?.stack || error)
    return conn.reply(m.chat, `No se pudo registrar la mini app.\n> ${error.message}`, m)
  }
}

handler.help = ['codi', 'intcode <nombre> + <seccion>']
handler.tags = ['fun', 'owner']
handler.command = ['codi', 'intcode']

export default handler
