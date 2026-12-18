const BASE = 'https://api.evogb.org'

const ALLOWED = new Set([
  '/dl/deezer',
  '/dl/mediafire',
  '/search/bingimage',
  '/search/deezer',
  '/search/googleimage',
  '/search/pinterestv2',
  '/search/wikipedia',
  '/tools/shortlink',
  '/tools/brat',
  '/tools/clima',
  '/tools/emojimix',
  '/tools/npmjs',
  '/tools/upload',
  '/tools/ocr',
  '/tools/translate',
  '/tools/whatmusic-shazam',
  '/tools/whatsapp/inspect',
  '/tools/whatsapp/check-number',
  '/tools/country',
  '/api/converter-img',
  '/stalking/roblox',
  '/generate/filters',
  '/generate/gay',
  '/generate/quote-basic',
  '/generate/rank',
  '/sfw/interaction',
  '/sfw/rnd',
  '/sfw/rnd/v2',
  '/ai/free',
  '/ai/copilot',
  '/nsfw/detect-free',
  '/nsfw/search/xvideos',
  '/nsfw/danbooru',
  '/nsfw/gelbooru',
  '/nsfw/safebooru',
  '/nsfw/random/femboy',
  '/nsfw/random/furro',
  '/nsfw/random/hentai',
  '/nsfw/random/yuri',
  '/nsfw/random/yuri2',
  '/nsfw/interaction',
  '/porn/image/gay',
  '/porn/video/gay',
])

class EvoGBError extends Error {
  constructor(code) {
    super('Servicio no disponible (' + code + ')')
    this.code = code
  }
}

async function evoGet(path, params, { timeoutMs = 20000, maxBytes = 12 * 1024 * 1024 } = {}) {
  if (!ALLOWED.has(path)) throw new EvoGBError('ENDPOINT_NOT_ALLOWED')
  const key = process.env.EVOGB_API_KEY
  if (!key) throw new EvoGBError('MISSING_KEY')
  const url = new URL(path, BASE)
  for (const [k, v] of Object.entries(params ?? {})) {
    if (k === 'key') throw new EvoGBError('INVALID_ARGUMENT')
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v))
    }
  }
  url.searchParams.set('key', key)
  let response
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
      headers: { Accept: '*/*' }
    })
  } catch {
    throw new EvoGBError('NETWORK_OR_TIMEOUT')
  }
  if (!response.ok) throw new EvoGBError('HTTP_' + response.status)
  const type = (response.headers.get('content-type') || '').toLowerCase()
  const size = Number(response.headers.get('content-length') || 0)
  if (size > maxBytes) throw new EvoGBError('TOO_LARGE')
  if (!response.body) throw new EvoGBError('EMPTY_RESPONSE')
  const reader = response.body.getReader()
  const chunks = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      total += value.byteLength
      if (total > maxBytes) {
        await reader.cancel()
        throw new EvoGBError('TOO_LARGE')
      }
      chunks.push(Buffer.from(value))
    }
  } catch (err) {
    if (err instanceof EvoGBError) throw err
    throw new EvoGBError('BODY_READ_FAILED')
  }
  const bytes = Buffer.concat(chunks)
  if (type.includes('json')) {
    try { return { kind: 'json', data: JSON.parse(bytes.toString('utf8')) } }
    catch { throw new EvoGBError('INVALID_JSON') }
  }
  if (type.startsWith('image/') || type.startsWith('audio/') || type.startsWith('video/')) {
    return { kind: 'media', type, buffer: bytes }
  }
  if (type.startsWith('text/plain')) return { kind: 'text', data: bytes.toString('utf8') }
  throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
}

/**
 * Envía el resultado de EvoGB al chat. Si es media (buffer), lo envía directo.
 * Si es JSON y trae una URL de imagen/audio/video, la descarga y envía como buffer.
 * Si es texto/JSON sin media, lo envía como texto.
 */
async function sendEvoResult(conn, chat, result, { caption = '', quoted = null, mimetype = 'image/jpeg' } = {}) {
  const sendOptions = { ...(quoted ? { quoted } : {}) }

  if (result.kind === 'media') {
    const isVideo = result.type.startsWith('video/')
    const isAudio = result.type.startsWith('audio/')
    const isImage = result.type.startsWith('image/')
    if (isVideo) {
      return conn.sendMessage(chat, { video: result.buffer, mimetype: result.mimetype || 'video/mp4', caption }, sendOptions)
    }
    if (isAudio) {
      return conn.sendMessage(chat, { audio: result.buffer, mimetype: result.mimetype || 'audio/ogg; codecs=opus', caption }, sendOptions)
    }
    if (isImage) {
      return conn.sendMessage(chat, { image: result.buffer, mimetype, caption }, sendOptions)
    }
    return conn.sendMessage(chat, { document: result.buffer, mimetype: result.mimetype || 'application/octet-stream', fileName: 'evo-file', caption }, sendOptions)
  }

  if (result.kind === 'json') {
    const data = result.data
    const url = data?.url || data?.result_url || data?.download_url || data?.link || data?.image || data?.thumbnail || data?.contentUrl
    if (url && /^https?:\/\//i.test(String(url))) {
      try {
        const response = await fetch(url, { redirect: 'error', headers: { Accept: '*/*' } })
        const ct = (response.headers.get('content-type') || '').toLowerCase()
        const chunks = []
        const reader = response.body.getReader()
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          chunks.push(Buffer.from(value))
        }
        const buffer = Buffer.concat(chunks)
        if (ct.startsWith('image/')) {
          return conn.sendMessage(chat, { image: buffer, mimetype: ct, caption }, sendOptions)
        }
        if (ct.startsWith('video/')) {
          return conn.sendMessage(chat, { video: buffer, mimetype: ct, caption }, sendOptions)
        }
        if (ct.startsWith('audio/')) {
          return conn.sendMessage(chat, { audio: buffer, mimetype: ct, caption }, sendOptions)
        }
      } catch (downloadError) {
        console.warn('[EVO] No se pudo descargar la URL del resultado, enviando como texto:', downloadError?.message || downloadError)
      }
    }
    const texto = data?.respuesta || data?.text || data?.response || data?.answer || data?.message || JSON.stringify(data).slice(0, 1200)
    return conn.sendMessage(chat, { text: caption ? `${caption}\n\n${texto}` : texto }, sendOptions)
  }

  if (result.kind === 'text') {
    return conn.sendMessage(chat, { text: caption ? `${caption}\n\n${result.data}` : result.data }, sendOptions)
  }

  return conn.sendMessage(chat, { text: caption || JSON.stringify(result.data || result).slice(0, 1200) }, sendOptions)
}

export { evoGet, EvoGBError, sendEvoResult }
