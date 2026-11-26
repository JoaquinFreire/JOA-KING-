import { getStickerMetadata, parseStickerFraming, sticker } from '../lib/sticker.js'

const allowedZooms = new Set(Array.from({ length: 10 }, (_, index) => (index + 1) * 20))
export const parseStickerOptions = (args) => {
  const values = [...args]
  const zoomMatch = /^(\d{1,3})%?$/.exec(values[0] || '')
  const zoom = zoomMatch ? Number(zoomMatch[1]) : 100
  if (zoomMatch && allowedZooms.has(zoom)) values.shift()
  else if (zoomMatch) throw new Error('El zoom debe ser 20%, 40%, 60%, 80%, 100%, 120%, 140%, 160%, 180% o 200%.')
  return { zoom: zoomMatch ? zoom : 100, text: values.join(' ').trim() }
}

let handler = async (m, { conn, args }) => {
  let stickerBuffer = false
  try {
    const { zoom, text: rawText } = parseStickerOptions(args)
    const { text, framing } = parseStickerFraming(rawText)
    const { packname, author } = await getStickerMetadata(m, conn)
    const quoted = m.quoted || m
    const mime = (quoted.msg || quoted).mimetype || quoted.mediaType || ''
    const imageOrVideo = /(?:webp|image|video)/i.test(mime)

    if (imageOrVideo && quoted.download) {
      if (/video/i.test(mime) && Number((quoted.msg || quoted).seconds) > 15) {
        return conn.reply(m.chat, '✧ El video no puede durar más de *15 segundos*', m)
      }
      const buffer = await quoted.download()
      await m.react('🕓')
      const metadata = text ? text.split(/[\u2022|]/).map((part) => part.trim()) : []
      stickerBuffer = await sticker(
        buffer,
        false,
        metadata[0] || packname,
        metadata[1] || author,
        [""],
        { zoom, ...framing }
      )
    } else {
      const url = text.split(/\s+/)[0]
      if (!url || !isUrl(url)) {
        return conn.reply(m.chat, '❀ Por favor, envía una *imagen* o *video* para hacer un sticker.', m)
      }
      await m.react('🕓')
      stickerBuffer = await sticker(false, url, packname, author, [""], { zoom, ...framing })
    }

    if (!Buffer.isBuffer(stickerBuffer)) throw new Error('No se pudo convertir el archivo en sticker.')
    await conn.sendFile(m.chat, stickerBuffer, 'sticker.webp', '', m)
    await m.react('✅')
  } catch (error) {
    await conn.reply(m.chat, '⚠︎ Ocurrió un error: ' + error.message, m)
    await m.react('✖️')
  }
}

handler.help = ['sticker [zoom%] [+ cuadro [+ arriba|centro|abajo]]']
handler.tags = ['sticker']
handler.command = ['s', 'sticker']

export default handler

const isUrl = (text) => {
return text.match(new RegExp(/https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)(jpe?g|gif|png)/, 'gi'))
}
