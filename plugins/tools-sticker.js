import { addExif, getStickerMetadata, parseStickerFraming, sticker } from '../lib/sticker.js'
import { isAnimatedStickerWebP } from '../lib/sound-sticker.js'

const allowedZooms = new Set(Array.from({ length: 10 }, (_, index) => (index + 1) * 20))
export const parseStickerOptions = (args) => {
  const values = [...args]
  const zoomMatch = /^(\d{1,3})%?$/.exec(values[0] || '')
  const zoom = zoomMatch ? Number(zoomMatch[1]) : 100
  if (zoomMatch && allowedZooms.has(zoom)) values.shift()
  else if (zoomMatch) throw new Error('El zoom debe ser 20%, 40%, 60%, 80%, 100%, 120%, 140%, 160%, 180% o 200%.')
  return { zoom: zoomMatch ? zoom : 100, text: values.join(' ').trim() }
}

const isValidHttpUrl = (value) => {
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol)
  } catch {
    return false
  }
}

let handler = async (m, { conn, args }) => {
  try {
    const { zoom, text: rawText } = parseStickerOptions(args)
    const { text, framing } = parseStickerFraming(rawText)
    const { packname, author } = await getStickerMetadata(m, conn)
    const quoted = m.quoted || m
    const media = quoted.msg || quoted
    const mime = media.mimetype || quoted.mediaType || ''
    const hasQuotedMedia = /(?:webp|image|video)/i.test(mime)
    let stickerBuffer

    if (hasQuotedMedia && quoted.download) {
      if (/video/i.test(mime) && Number(media.seconds) > 15) {
        return conn.reply(m.chat, 'El video no puede durar más de *15 segundos*.', m)
      }
      await m.react('⏳')
      const buffer = await quoted.download()
      if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('No pude descargar el archivo citado.')
      const metadata = text ? text.split(/[\u2022|]/).map((part) => part.trim()) : []
      const stickerPack = metadata[0] || packname
      const stickerAuthor = metadata[1] || author
      const noTransform = zoom === 100 && !framing.square

      // Reuse animated WebP directly; transcoding it through FFmpeg can flatten
      // frames and needlessly slow down the common quoted-sticker path.
      if (/webp/i.test(mime) && isAnimatedStickerWebP(buffer) && noTransform) {
        stickerBuffer = await addExif(buffer, stickerPack, stickerAuthor)
      } else {
        const isVideo = /video/i.test(mime)
        const isGif = /gif/i.test(mime)
        const duration = Math.min(Number(media.seconds) || 10, 10)
        const conversionOptions = isVideo || isGif
          ? { duration, fps: 10, quality: 50, maxSize: 500 * 1024, zoom, ...framing }
          : { quality: 70, maxSize: 500 * 1024, zoom, ...framing }
        stickerBuffer = await sticker(buffer, false, stickerPack, stickerAuthor, [''], conversionOptions)
      }
    } else {
      const url = text.split(/\s+/)[0]
      if (!url || !isValidHttpUrl(url)) {
        return conn.reply(m.chat, 'Envía una imagen o video, o responde a uno, para hacer el sticker.', m)
      }
      await m.react('⏳')
      stickerBuffer = await sticker(false, url, packname, author, [''], { zoom, quality: 60, maxSize: 500 * 1024, ...framing })
    }

    if (!Buffer.isBuffer(stickerBuffer) || !stickerBuffer.length) throw new Error('No se pudo convertir el archivo en sticker.')
    await conn.sendFile(m.chat, stickerBuffer, 'sticker.webp', '', m)
    await m.react('✅')
  } catch (error) {
    await conn.reply(m.chat, 'Ocurrió un error: ' + (error?.message || String(error)), m)
    await m.react('✖️')
  }
}

handler.help = ['sticker [zoom%] [+ cuadro [+ arriba|centro|abajo]]']
handler.tags = ['sticker']
handler.command = ['s', 'sticker']

export default handler
