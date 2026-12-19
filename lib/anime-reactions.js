import { fileTypeFromBuffer } from 'file-type'
import { sfwMedia, nsfwMedia } from './anime-reaction-media.js'
import { animeCommands, adultCommands } from './anime-actions.js'
import { ffmpeg } from './converter.js'
import { evoGet } from './evogb-client.js'

const cache = new Map()
const pending = new Map()
const ttl = 10 * 60 * 1000
const tags = { kuni: 'cunnilingus', solo: 'solo', hneko: 'cat_ears', neko: 'cat_ears', kemonomimi: 'animal_ears', yuri: 'yuri' }

function providers(action, adult) {
  const name = encodeURIComponent(action)
  const urls = adult ? [
    `https://api.waifu.pics/nsfw/${name}`,
    `https://nekobot.xyz/api/image?type=${name}`,
    `https://danbooru.donmai.us/posts.json?tags=${encodeURIComponent(tags[action] || name)}&limit=1`,
  ] : [
    `https://api.waifu.pics/sfw/${name}`,
    `https://nekos.best/api/v2/${name}`,
    `https://otakugifs.xyz/gif?format=gif&reaction=${name}`,
  ]
  const files = adult ? nsfwMedia[action] : sfwMedia[action === 'preg' ? 'impregnate' : action]
  if (!files?.length) return urls
  // Probar otro archivo del mismo comando antes de consultar las API.
  const first = Math.floor(Math.random() * files.length)
  const rotated = [...files.slice(first), ...files.slice(0, first)]
  return [...rotated.slice(0, 2), ...urls, ...rotated.slice(2)]
}

export const ACTION_PROVIDERS = Object.fromEntries(
  [...new Set([...Object.keys(animeCommands), ...Object.keys(adultCommands)])].map(action => [action, {
    sfw: Object.hasOwn(animeCommands, action) ? providers(action, false) : [],
    nsfw: Object.hasOwn(adultCommands, action) ? providers(action, true) : [],
  }])
)

function extractUrl(host, json) {
  switch (host) {
    case 'api.waifu.pics': return json?.url
    case 'nekos.best': return json?.results?.[0]?.url
    case 'otakugifs.xyz': return json?.url || json?.gif || json?.file_url
    case 'nekobot.xyz': return json?.message
    case 'danbooru.donmai.us': return json?.[0]?.file_url
  }
}

async function request(url, signal) {
  if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) throw new Error('URL inválida')
  const response = await fetch(url, { signal })
  if (response.status !== 200) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status}`)
  }
  return response
}

const mime = response => (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
const isMedia = type => /^(image|video)\//.test(type)
const genericTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream'])

async function validateMedia(url, response) {
  let type = mime(response)
  if (genericTypes.has(type) && response.body) {
    // Los CDN de ambos catálogos sirven MP4 como octet-stream. Comprobar la
    // firma con un prefijo corto y cancelar el resto antes del envío por URL.
    const header = Buffer.alloc(64)
    let length = 0
    for await (const chunk of response.body) {
      const bytes = chunk.subarray(0, header.length - length)
      header.set(bytes, length)
      length += bytes.length
      if (length === header.length) break
    }
    type = (await fileTypeFromBuffer(header.subarray(0, length)))?.mime
  } else {
    await response.body?.cancel()
  }
  if (!isMedia(type)) throw new Error('Formato de archivo inválido')
  return { url, type }
}

async function resolveProvider(provider) {
  const signal = AbortSignal.timeout(6000)
  const response = await request(provider, signal)
  const type = mime(response)
  if (isMedia(type) || genericTypes.has(type) || /\.(mp4|jpe?g)$/i.test(provider)) {
    return validateMedia(provider, response)
  }
  const url = extractUrl(new URL(provider).hostname, await response.json())
  return validateMedia(url, await request(url, signal))
}

async function findMedia(action, adult, key) {
  const list = ACTION_PROVIDERS[action]?.[adult ? 'nsfw' : 'sfw'] || []
  const unavailable = new Set()
  for (const provider of list) {
    const host = new URL(provider).hostname
    if (unavailable.has(host)) continue
    try {
      const result = await resolveProvider(provider)
      if (cache.size >= 200) cache.delete(cache.keys().next().value)
      cache.set(key, { ...result, expires: Date.now() + ttl })
      return result
    } catch (error) {
      if (error.name === 'TimeoutError' || error.message === 'HTTP 429' || error.cause?.code) unavailable.add(host)
    }
  }
  throw new Error(`Ningún proveedor devolvió un archivo válido para ${action}.`)
}

async function resolveMedia(action, adult) {
  action = String(action).toLowerCase()
  const key = `${adult ? 'nsfw' : 'sfw'}:${action}`
  const hit = cache.get(key)
  if (hit?.expires > Date.now()) return hit
  if (hit) {
    cache.delete(key)
    const list = ACTION_PROVIDERS[action][adult ? 'nsfw' : 'sfw']
    if (list.length > 3) list.splice(0, list.length, ...providers(action, adult))
  }
  if (!pending.has(key)) {
    pending.set(key, findMedia(action, adult, key).finally(() => pending.delete(key)))
  }
  return pending.get(key)
}

export async function resolveGif(action, nsfw = false) {
  return (await resolveMedia(action, nsfw)).url
}

// Los endpoints antiguos también devuelven enlaces como texto o en listas anidadas.
function* mediaLinks(value) {
  if (typeof value === 'string') {
    yield* value.match(/https?:\/\/[^\s"'<>\\\])]+/gi) || []
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) yield* mediaLinks(item)
  }
}

async function randomMedia(action, type) {
  const result = await evoGet(`/nsfw/random/${action}`, type ? { type } : {}, { timeoutMs: 6000 })
  if (result.kind === 'media' && isMedia(result.type)) return { buffer: result.buffer, type: result.type.split(';')[0] }
  const urls = [...new Set(mediaLinks(result.data))].sort((a, b) => Number(/\.(jpg|jpeg|png|gif|webp|mp4)\b/i.test(b)) - Number(/\.(jpg|jpeg|png|gif|webp|mp4)\b/i.test(a)))
  for (const url of urls.slice(0, 5)) {
    try {
      const response = await request(url, AbortSignal.timeout(6000))
      return await validateMedia(url, response)
    } catch {}
  }
  throw new Error('No se encontró una imagen válida.')
}

async function whatsappMedia({ url, type, buffer }) {
  const source = buffer || { url }
  if (type === 'video/mp4') return { video: source, gifPlayback: true, mimetype: type }
  if (type.startsWith('image/') && type !== 'image/gif') return { image: source, mimetype: type }

  // WhatsApp reproduce los GIF animados como video H.264 sin sonido.
  if (!buffer) {
    const res = await request(url, AbortSignal.timeout(6000))
    const chunks = []
    let size = 0
    for await (const chunk of res.body) {
      size += chunk.length
      if (size > 16 * 1024 * 1024) throw new Error('Archivo demasiado grande.')
      chunks.push(chunk)
    }
    buffer = Buffer.concat(chunks)
  }
  const video = await ffmpeg(buffer, [
    '-t', '30', '-an', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart',
  ], type === 'image/gif' ? 'gif' : 'video', 'mp4')
  await video.delete()
  return { video: video.data, gifPlayback: true, mimetype: 'video/mp4' }
}

export async function sendReaction(conn, m, action, adult, phrases, randomType) {
  const react = async emoji => { try { await m.react?.(emoji) } catch {} }
  await react('⏳')
  try {
    const target = await m.quoted?.sender || (await m.mentionedJid)?.[0] || m.sender
    const mentions = [...new Set([m.sender, target])]
    const mention = jid => '@' + jid.split(/[:@]/)[0]
    const caption = phrases
      ? `${mention(m.sender)} ${target === m.sender ? phrases[0] : phrases[1].replace('@', mention(target))}`
      : `🔞 *${action}*`
    let media
    if (randomType !== undefined) {
      try { media = await randomMedia(action, randomType) }
      catch {
        if (!adultCommands[action]) throw new Error('No se encontró una imagen disponible.')
      }
    }
    media ||= await resolveMedia(action, adult)
    await conn.sendMessage(m.chat, {
      ...await whatsappMedia(media), caption, ...(phrases ? { mentions } : {}),
    }, { quoted: m })
    await react('✅')
  } catch (error) {
    cache.delete(`${adult ? 'nsfw' : 'sfw'}:${action}`)
    await react('❌')
    const detail = /^(Ningún proveedor|No se encontró|Archivo demasiado)/.test(error.message)
      ? error.message.slice(0, 100) : 'Falló la descarga o el envío.'
    return conn.reply(m.chat, `No se pudo traer el GIF, probá de nuevo.\n${detail}`, m)
  }
}

export function randomImageHandler(action, command = action) {
  const handler = (m, { conn, text }) => sendReaction(conn, m, action, true, null, String(text || '').trim())
  handler.command = [command]
  handler.tags = ['nsfw']
  handler.nsfw = true
  handler.help = [`${command} [tipo]`]
  return handler
}
