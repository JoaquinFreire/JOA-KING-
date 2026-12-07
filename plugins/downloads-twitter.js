const API_TIMEOUT_MS = 20000
const X_HOSTS = new Set(['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'])

const extractUrl = (text) => String(text || '').match(/https?:\/\/[^\s<>]+/i)?.[0]?.replace(/[),.!?]+$/, '') || ''

const parseXPostUrl = (input) => {
  const url = new URL(input)
  if (!X_HOSTS.has(url.hostname.toLowerCase())) throw new Error('El enlace debe ser de x.com o twitter.com.')
  const match = url.pathname.match(/\/(?:i\/web\/)?status(?:es)?\/(\d+)/i)
  if (!match) throw new Error('No encontré el número de la publicación en el enlace.')
  return { id: match[1], url }
}

const requestJson = async (url) => {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'JOA-KING WhatsApp bot (X media downloader)',
    },
    signal: AbortSignal.timeout(API_TIMEOUT_MS),
  })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const data = await response.json()
  if (Number(data?.code || 200) >= 400) throw new Error(data?.message || data?.error || `API respondió ${data.code}`)
  return data
}

const readFxTwitter = async (id) => {
  const data = await requestJson(`https://api.fxtwitter.com/2/status/${id}`)
  if (!data?.status) throw new Error('FxTwitter no devolvió la publicación.')
  return {
    text: data.status.text || '',
    author: data.status.author?.name || data.status.author?.screen_name || '',
    media: data.status.media || {},
  }
}

const readVxTwitter = async (id) => {
  const data = await requestJson(`https://api.vxtwitter.com/Twitter/status/${id}`)
  if (!data || data.tweetID == null) throw new Error('VxTwitter no devolvió la publicación.')
  return {
    text: data.text || '',
    author: data.user_name || data.user_screen_name || '',
    media: { all: Array.isArray(data.media_extended) ? data.media_extended : [] },
  }
}

const getVideoUrl = (item) => {
  const variants = [
    ...(Array.isArray(item.formats) ? item.formats : []),
    ...(Array.isArray(item.video_info?.variants) ? item.video_info.variants : []),
  ].filter((variant) => variant?.url && (variant.container === 'mp4' || variant.content_type === 'video/mp4' || /\.mp4(?:\?|$)/i.test(variant.url)))
  variants.sort((a, b) => Number(b.bitrate || 0) - Number(a.bitrate || 0))
  if (variants[0]?.url) return variants[0].url
  return [item.video_url, item.url, item.media_url_https, item.transcode_url]
    .find((url) => typeof url === 'string' && /\.mp4(?:\?|$)/i.test(url)) || ''
}

const normalizeMedia = (media) => {
  const entries = Array.isArray(media?.all) && media.all.length
    ? media.all
    : [...(media?.photos || []), ...(media?.videos || [])]
  const result = []
  const seen = new Set()
  for (const item of entries) {
    if (!item || typeof item !== 'object') continue
    const type = String(item.type || item.format || '').toLowerCase()
    const isPhoto = type.includes('photo') || type.includes('image') || item.media_url_https && !item.video_info && !item.video_url
    const url = isPhoto
      ? item.url || item.media_url_https || item.media_url || ''
      : getVideoUrl(item)
    if (!/^https:\/\//i.test(url) || seen.has(url)) continue
    const video = !isPhoto && (type.includes('video') || type.includes('gif') || item.video_info || item.video_url || item.formats)
    if (!video && !isPhoto) continue
    seen.add(url)
    result.push({ type: video ? 'video' : 'image', url })
  }
  return result
}

const getPostMedia = async (id) => {
  let lastError
  for (const reader of [readFxTwitter, readVxTwitter]) {
    try {
      const post = await reader(id)
      const media = normalizeMedia(post.media)
      if (media.length) return { ...post, media }
      lastError = new Error('La publicación no tiene imágenes, videos ni GIFs descargables.')
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(lastError?.message || 'No pude obtener los archivos de esta publicación.')
}

const handler = async (m, { conn, text, usedPrefix }) => {
  const link = extractUrl(text)
  if (!link) return conn.reply(m.chat, `Pásame un enlace de una publicación de X/Twitter.\nEjemplo: *${usedPrefix}x https://x.com/usuario/status/123456789*`, m)

  let postId
  try {
    postId = parseXPostUrl(link).id
  } catch (error) {
    return conn.reply(m.chat, `No pude leer ese enlace: ${error.message}`, m)
  }

  try {
    await m.react('⏳')
    const post = await getPostMedia(postId)
    const caption = [
      '❀ *X / Twitter*',
      post.author ? `> ${post.author}` : '',
      post.text,
    ].filter(Boolean).join('\n\n').slice(0, 1000)

    for (let index = 0; index < post.media.length; index++) {
      const media = post.media[index]
      const itemCaption = index === 0 ? caption : `X / Twitter · ${index + 1}/${post.media.length}`
      if (media.type === 'video') {
        await conn.sendFile(m.chat, media.url, `x-${postId}-${index + 1}.mp4`, itemCaption, m, false, { mimetype: 'video/mp4' })
      } else {
        await conn.sendFile(m.chat, media.url, `x-${postId}-${index + 1}.jpg`, itemCaption, m, false, { mimetype: 'image/jpeg' })
      }
    }
    await m.react('✅')
  } catch (error) {
    console.error('[X DOWNLOAD] Error:', error?.stack || error)
    await m.react('✖️').catch(() => {})
    return conn.reply(m.chat, `No pude descargar ese contenido de X/Twitter. Puede ser privado, eliminado o estar limitado por X.\n> ${error?.message || error}`, m)
  }
}

handler.command = ['x', 'twitter', 'xdl']
handler.help = ['x <enlace de X/Twitter>', 'twitter <enlace>']
handler.tags = ['download']
handler.group = true

export default handler
