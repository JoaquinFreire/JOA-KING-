import { downloadContentFromMessage } from '@whiskeysockets/baileys'

const handler = async (m, { conn, usedPrefix = '%' }) => {
  const quoted = m.quoted
  const quotedMessage = quoted?.vM?.message || quoted?.message || {}
  const sticker = quotedMessage.stickerMessage || quoted?.stickerMessage ||
    (quoted?.mtype === 'stickerMessage' ? Object.fromEntries(Object.entries(quoted).filter(([key]) => key !== 'mtype')) : null)
  if (!sticker) {
    return conn.reply(m.chat, `Respondé al sticker que querés reenviar y usa *${usedPrefix}repoststicker*.`, m)
  }

  try {
    // El relay conserva la referencia cifrada del sticker (mediaKey, hashes y
    // directPath). El enlace es temporal, igual que el de un reenvío de WhatsApp.
    await conn.relayMessage(m.chat, {
      stickerMessage: { ...sticker, contextInfo: {} },
    }, {})
  } catch (relayError) {
    try {
      const stream = await downloadContentFromMessage(sticker, 'sticker')
      const chunks = []
      for await (const chunk of stream) chunks.push(chunk)
      const buffer = Buffer.concat(chunks)
      if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('No pude descargar el sticker citado.')
      await conn.sendMessage(m.chat, {
        sticker: buffer,
        isAnimated: Boolean(sticker.isAnimated || sticker.isLottie),
      }, { quoted: m })
    } catch (downloadError) {
      console.error('[REPOST-STICKER] No se pudo retransmitir ni volver a subir el sticker:', relayError?.stack || relayError, downloadError?.stack || downloadError)
      return conn.reply(m.chat, `No pude reenviar ese sticker. Puede que el enlace cifrado haya vencido.\n> ${downloadError.message || relayError.message}`, m)
    }
  }
}

handler.help = ['repoststicker']
handler.tags = ['sticker']
handler.command = ['repoststicker', 'copiarsticker']

export default handler
