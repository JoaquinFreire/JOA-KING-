import { timingSafeEqual } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
const REQUEST_HEADERS = { 'user-agent': USER_AGENT, 'accept-language': 'es-AR,es;q=0.9,en;q=0.5' }
const MAX_MEDIA_BYTES = 50 * 1024 * 1024
let busy = false
let cookieCacheValue
let cookieCache = []

function cookiesForUrl(urlValue) {
  const source = String(process.env.YOUTUBE_SCRAPER_COOKIES_BASE64 || '').trim()
  if (!source) return ''
  if (source !== cookieCacheValue) {
    try {
      const parsed = JSON.parse(Buffer.from(source, 'base64').toString('utf8'))
      if (!Array.isArray(parsed)) throw new Error('La lista de cookies no es un array.')
      cookieCache = parsed.filter((cookie) => cookie?.name && typeof cookie.value === 'string' && cookie.domain)
      cookieCacheValue = source
    } catch {
      throw new Error('No pude leer YOUTUBE_SCRAPER_COOKIES_BASE64 desde .env.')
    }
  }

  const url = new URL(urlValue)
  const now = Date.now() / 1000
  const matching = cookieCache.filter((cookie) => {
    const domain = String(cookie.domain).replace(/^\./, '').toLowerCase()
    const host = url.hostname.toLowerCase()
    const domainMatches = cookie.hostOnly ? host === domain : host === domain || host.endsWith(`.${domain}`)
    const cookiePath = String(cookie.path || '/')
    const pathMatches = url.pathname === cookiePath || url.pathname.startsWith(cookiePath.endsWith('/') ? cookiePath : `${cookiePath}/`)
    const secureMatches = !cookie.secure || url.protocol === 'https:'
    const expires = Number(cookie.expirationDate || 0)
    const unexpired = !expires || expires <= 0 || expires > now
    return domainMatches && pathMatches && secureMatches && unexpired
  })
  return matching.map((cookie) => `${cookie.name}=${cookie.value}`).join('; ')
}

function requestHeadersFor(url) {
  const headers = { ...REQUEST_HEADERS }
  const cookie = cookiesForUrl(url)
  if (cookie) headers.cookie = cookie
  return headers
}

const json = (response, status, body) => {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(JSON.stringify(body))
}

function authorized(request) {
  const expected = Buffer.from(String(process.env.YOUTUBE_SCRAPER_TOKEN || process.env.PAIRING_SECRET || 'joa-frfr'))
  const actual = Buffer.from(String(request.headers['x-scraper-token'] || ''))
  return expected.length >= 8 && expected.length === actual.length && timingSafeEqual(expected, actual)
}

function extractJsonAssignment(html, name) {
  const match = new RegExp(`(?:var\\s+)?${name}\\s*=\\s*`).exec(html)
  if (!match) throw new Error(`YouTube no devolvió ${name}.`)
  const start = match.index + match[0].length
  let depth = 0
  let quoted = false
  let escaped = false
  for (let index = start; index < html.length; index += 1) {
    const char = html[index]
    if (quoted) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quoted = false
      continue
    }
    if (char === '"') quoted = true
    else if (char === '{') depth += 1
    else if (char === '}' && --depth === 0) return JSON.parse(html.slice(start, index + 1))
  }
  throw new Error(`El JSON ${name} llegó incompleto.`)
}

async function fetchYoutubePage(url) {
  const response = await fetch(url, { headers: requestHeadersFor(url), signal: AbortSignal.timeout(20_000) })
  if (!response.ok) throw new Error(`YouTube respondió HTTP ${response.status}.`)
  const finalUrl = new URL(response.url)
  if (finalUrl.hostname !== 'www.youtube.com') throw new Error(`YouTube redirigió a ${finalUrl.hostname}.`)
  return response.text()
}

function firstVideo(value) {
  if (!value || typeof value !== 'object') return null
  if (value.videoRenderer && /^[\w-]{11}$/.test(value.videoRenderer.videoId || '')) return value.videoRenderer
  for (const child of Object.values(value)) {
    const result = firstVideo(child)
    if (result) return result
  }
  return null
}

const readableText = (value) => value?.simpleText || value?.runs?.map((run) => run.text).join('') || ''
const videoIdFromUrl = (value) => {
  try {
    const url = new URL(value)
    const id = url.hostname.endsWith('youtu.be')
      ? url.pathname.slice(1)
      : url.searchParams.get('v') || url.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1]
    return /^[\w-]{11}$/.test(id || '') ? id : null
  } catch {
    return null
  }
}

export async function searchYouTube(query) {
  const value = String(query || '').trim()
  if (!value) throw new Error('Escribe el nombre o el enlace de un video.')
  const suppliedId = videoIdFromUrl(value)
  if (suppliedId) {
    const player = await inspectRaw(suppliedId)
    const details = player.videoDetails || {}
    return {
      id: suppliedId,
      title: details.title || suppliedId,
      channel: details.author || 'Desconocido',
      duration: details.lengthSeconds || '',
      url: `https://www.youtube.com/watch?v=${suppliedId}`,
    }
  }

  const html = await fetchYoutubePage(`https://www.youtube.com/results?search_query=${encodeURIComponent(value)}`)
  const data = extractJsonAssignment(html, 'ytInitialData')
  const video = firstVideo(data.contents?.twoColumnSearchResultsRenderer?.primaryContents || data.contents)
  if (!video) throw new Error('YouTube no encontró un resultado de video.')
  return {
    id: video.videoId,
    title: readableText(video.title) || video.videoId,
    channel: readableText(video.ownerText) || 'Desconocido',
    duration: readableText(video.lengthText),
    url: `https://www.youtube.com/watch?v=${video.videoId}`,
  }
}

async function inspectRaw(id) {
  if (!/^[\w-]{11}$/.test(String(id || ''))) throw new Error('El ID de YouTube no es válido.')
  const html = await fetchYoutubePage(`https://www.youtube.com/watch?v=${id}`)
  return extractJsonAssignment(html, 'ytInitialPlayerResponse')
}

function mediaKind(format) {
  const mime = String(format.mimeType || '')
  if (mime.startsWith('audio/')) return 'audio'
  if (!mime.startsWith('video/')) return null
  const codecs = mime.match(/codecs="([^"]+)"/i)?.[1] || ''
  return /mp4a|opus|vorbis|aac|ac-3|ec-3/i.test(codecs) ? 'video' : null
}

const extensionFor = (format) => String(format.mimeType || '').includes('webm') ? 'webm' : String(format.mimeType || '').startsWith('audio/') ? 'm4a' : 'mp4'

function publicFormat(format) {
  return {
    itag: format.itag,
    mime: format.mimeType,
    kind: mediaKind(format),
    quality: format.qualityLabel || format.audioQuality || '',
    bitrate: Number(format.bitrate || format.averageBitrate || 0),
    direct: Boolean(format.url),
    requiresSignature: Boolean(format.signatureCipher || format.cipher),
    extension: extensionFor(format),
  }
}

function allFormats(player) {
  return [...(player.streamingData?.formats || []), ...(player.streamingData?.adaptiveFormats || [])]
}

export async function inspectYouTube(id) {
  const player = await inspectRaw(id)
  return {
    status: player.playabilityStatus?.status || 'unknown',
    reason: player.playabilityStatus?.reason || null,
    formats: allFormats(player).map(publicFormat),
  }
}

function qualityNumber(value) {
  return Number(String(value || '').match(/(\d+)p/)?.[1] || 0)
}

function chooseFormat(formats, kind) {
  return formats
    .filter((format) => mediaKind(format) === kind && format.url && (kind !== 'video' || extensionFor(format) === 'mp4'))
    .sort((a, b) => {
      if (kind === 'video') return qualityNumber(b.qualityLabel) - qualityNumber(a.qualityLabel) || Number(b.bitrate || 0) - Number(a.bitrate || 0)
      const aMp4 = extensionFor(a) === 'm4a' ? 1 : 0
      const bMp4 = extensionFor(b) === 'm4a' ? 1 : 0
      return bMp4 - aMp4 || Number(b.bitrate || 0) - Number(a.bitrate || 0)
    })[0]
}

async function saveDirectFormat(format, folder) {
  const url = new URL(format.url)
  if (url.protocol !== 'https:' || !(url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com'))) {
    throw new Error('YouTube devolvió una URL multimedia de un origen no admitido.')
  }
  const response = await fetch(url, { headers: requestHeadersFor(url), redirect: 'error', signal: AbortSignal.timeout(90_000) })
  if (!response.ok || !response.body) throw new Error(`El servidor multimedia respondió HTTP ${response.status}.`)

  const declaredSize = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredSize) && declaredSize > MAX_MEDIA_BYTES) {
    await response.body.cancel()
    throw new Error('El formato directo supera el límite de 50 MB.')
  }
  let received = 0
  const sizeLimit = new Transform({
    transform(chunk, encoding, callback) {
      received += chunk.length
      if (received > MAX_MEDIA_BYTES) return callback(new Error('El archivo supera el límite de 50 MB.'))
      callback(null, chunk)
    },
  })
  const extension = extensionFor(format)
  const filePath = path.join(folder, `youtube.${extension}`)
  try {
    await pipeline(Readable.fromWeb(response.body), sizeLimit, createWriteStream(filePath))
    const file = await stat(filePath)
    if (!file.size) throw new Error('YouTube devolvió un archivo vacío.')
    return { filePath, size: file.size, extension, format: publicFormat(format) }
  } catch (error) {
    await rm(filePath, { force: true }).catch(() => {})
    throw error
  }
}

export async function downloadYouTubeMedia(query, kind, folder) {
  if (!['audio', 'video'].includes(kind)) throw new Error('El tipo solicitado debe ser audio o video.')
  if (busy) throw new Error('El scraper está atendiendo otra solicitud; intenta de nuevo en unos segundos.')
  busy = true
  try {
    const video = typeof query === 'object' && query?.id ? query : await searchYouTube(query)
    const player = await inspectRaw(video.id)
    const formats = allFormats(player)
    const format = chooseFormat(formats, kind)
    if (!format) {
      const available = formats.map(publicFormat).filter((item) => item.kind === kind)
      throw new Error(`YouTube no entregó una URL directa para ${kind}. Estado: ${player.playabilityStatus?.status || 'desconocido'}. Motivo: ${player.playabilityStatus?.reason || 'sin detalle'}. Formatos ${kind}: ${JSON.stringify(available) || 'ninguno'}.`)
    }
    const file = await saveDirectFormat(format, folder)
    return {
      ...video,
      ...file,
      mimetype: kind === 'audio' ? (file.extension === 'webm' ? 'audio/webm' : 'audio/mp4') : (file.extension === 'webm' ? 'video/webm' : 'video/mp4'),
    }
  } finally {
    busy = false
  }
}

const HTML = `<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>JOA-KING · YouTube</title><style>body{font:16px system-ui;background:#151515;color:#eee;max-width:760px;margin:40px auto;padding:16px}input,button{font:inherit;padding:10px;margin:5px 0}input{width:95%}button{cursor:pointer}pre{white-space:pre-wrap;overflow-wrap:anywhere}a{color:#9cf}</style><h1>YouTube scraper</h1><input id="token" type="password" placeholder="Clave de acceso del bot"><input id="q" placeholder="Buscar video o pegar enlace"><button id="go">Buscar y revisar formatos</button><p id="status"></p><a id="link" target="_blank" rel="noopener"></a><p id="buttons"></p><pre id="info"></pre><script>
const el=id=>document.getElementById(id);let video;
async function api(path){return fetch(path,{headers:{'x-scraper-token':el('token').value}})}
el('go').onclick=async()=>{el('buttons').replaceChildren();el('link').textContent='';el('link').removeAttribute('href');el('info').textContent='';el('status').textContent='Consultando YouTube…';try{let r=await api('/youtube/api/search?q='+encodeURIComponent(el('q').value));video=await r.json();if(!r.ok)throw Error(video.error);el('link').href=video.url;el('link').textContent=video.title;el('status').textContent=video.channel+' · '+video.duration;r=await api('/youtube/api/formats?id='+video.id);const data=await r.json();el('info').textContent=JSON.stringify(data,null,2);if(!r.ok)throw Error(data.error);for(const f of data.formats.filter(x=>x.direct&&x.kind)){const button=document.createElement('button');button.textContent='Descargar '+f.kind+' '+(f.quality||f.mime);button.onclick=async()=>{button.disabled=true;try{const response=await api('/youtube/api/download?id='+video.id+'&itag='+f.itag);if(!response.ok)throw Error((await response.json()).error);const objectUrl=URL.createObjectURL(await response.blob());const a=document.createElement('a');a.href=objectUrl;a.download='youtube.'+f.extension;a.click();setTimeout(()=>URL.revokeObjectURL(objectUrl),30000)}catch(error){el('status').textContent=error.message}finally{button.disabled=false}};el('buttons').append(button)}}catch(error){el('status').textContent=error.message}};
</script></html>`

async function streamFormatToResponse(format, response) {
  const url = new URL(format.url)
  if (url.protocol !== 'https:' || !(url.hostname === 'googlevideo.com' || url.hostname.endsWith('.googlevideo.com'))) throw new Error('Origen multimedia no admitido.')
  const upstream = await fetch(url, { headers: requestHeadersFor(url), redirect: 'error', signal: AbortSignal.timeout(90_000) })
  if (!upstream.ok || !upstream.body) throw new Error(`Servidor multimedia HTTP ${upstream.status}.`)
  const sizeLimit = new Transform({
    transform(chunk, encoding, callback) {
      this.received = (this.received || 0) + chunk.length
      if (this.received > MAX_MEDIA_BYTES) return callback(new Error('El archivo supera el límite de 50 MB.'))
      callback(null, chunk)
    },
  })
  const extension = extensionFor(format)
  response.writeHead(200, {
    'content-type': 'application/octet-stream',
    'content-disposition': `attachment; filename="youtube.${extension}"`,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  await pipeline(Readable.fromWeb(upstream.body), sizeLimit, response)
}

export async function youtubeRequest(request, response, url) {
  if (request.method !== 'GET') return json(response, 405, { error: 'Método no permitido.' })
  if (url.pathname === '/youtube') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
    return response.end(HTML)
  }
  if (!authorized(request)) return json(response, 401, { error: 'Clave incorrecta. Usa PAIRING_SECRET o YOUTUBE_SCRAPER_TOKEN del bot.' })
  if (busy) return json(response, 429, { error: 'Hay otra solicitud del scraper en curso.' })
  busy = true
  try {
    if (url.pathname === '/youtube/api/search') {
      const query = String(url.searchParams.get('q') || '').trim()
      if (query.length < 2 || query.length > 200) return json(response, 400, { error: 'La búsqueda debe tener entre 2 y 200 caracteres.' })
      return json(response, 200, await searchYouTube(query))
    }
    const id = String(url.searchParams.get('id') || '')
    if (!/^[\w-]{11}$/.test(id)) return json(response, 400, { error: 'ID de YouTube no válido.' })
    const player = await inspectRaw(id)
    const formats = allFormats(player)
    if (url.pathname === '/youtube/api/formats') {
      return json(response, 200, { status: player.playabilityStatus?.status || 'unknown', reason: player.playabilityStatus?.reason || null, formats: formats.map(publicFormat) })
    }
    if (url.pathname !== '/youtube/api/download') return json(response, 404, { error: 'Ruta desconocida.' })
    const format = formats.find((item) => String(item.itag) === url.searchParams.get('itag') && mediaKind(item) && item.url)
    if (!format) return json(response, 422, { error: 'No existe una URL directa para ese formato.' })
    await streamFormatToResponse(format, response)
  } catch (error) {
    if (!response.headersSent) json(response, 502, { error: String(error?.message || error).slice(0, 800) })
    else response.destroy(error)
  } finally {
    busy = false
  }
}
