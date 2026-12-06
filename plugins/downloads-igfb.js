import { fetchInstagramMedia } from '../lib/instagram-media.js'

const caption = '❀ Aquí tienes ฅ^•ﻌ•^ฅ.'

async function sendFacebook(m, conn, link) {
  let urls = []
  try {
    const response = await fetch(global.APIs.vreden.url + '/api/igdownload?url=' + encodeURIComponent(link))
    const data = await response.json()
    urls = data.resultado?.respuesta?.datos?.map((item) => item.url) || []
  } catch {}
  if (!urls.length) {
    try {
      const response = await fetch(global.APIs.delirius.url + '/download/instagram?url=' + encodeURIComponent(link))
      const data = await response.json()
      if (data.status) urls = data.data?.map((item) => item.url) || []
    } catch {}
  }
  if (!urls.length) return conn.reply(m.chat, 'ꕥ No se pudo obtener el contenido.', m)
  for (const url of urls) await conn.sendFile(m.chat, url, 'instagram.mp4', caption, m)
  await m.react('✔️')
}

const handler = async (m, { args, conn, command, usedPrefix }) => {
  const link = args[0]
  if (!link) return conn.reply(m.chat, '❀ Por favor, ingresa un enlace de Instagram/Facebook.', m)

  try {
    await m.react('🕒')
    if (command === 'facebook' || command === 'fb') return await sendFacebook(m, conn, link)

    const items = await fetchInstagramMedia(link)
    let sent = 0
    for (const { url, type } of items) {
      try {
        await conn.sendMessage(m.chat, { [type]: { url }, ...(sent ? {} : { caption }) }, { quoted: m })
        sent++
      } catch (error) {
        console.warn('[IG] Falló el envío de', type, error.code || error.response?.status || '')
      }
    }
    if (!sent) throw new Error('Instagram devolvió los archivos, pero WhatsApp no pudo adjuntarlos.')
    if (sent < items.length) {
      return conn.reply(m.chat, 'Pude enviar ' + sent + ' de ' + items.length + ' archivos.', m)
    }
    await m.react('✔️')
  } catch (error) {
    await m.react('✖️').catch(() => {})
    await conn.reply(m.chat, '⚠︎ ' + (error.cause?.code ? 'No pude conectar con Instagram desde el servidor.' : error.message) +
      '\n> Si el problema sigue, usa *' + usedPrefix + 'report*.', m)
  }
}

handler.command = ['instagram', 'ig', 'facebook', 'fb']
handler.tags = ['descargas']
handler.help = ['instagram', 'ig', 'facebook', 'fb']
handler.group = true

export default handler
