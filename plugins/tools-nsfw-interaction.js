import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const type = String(text || '').trim()
  if (!type) {
    return conn.reply(m.chat, `❌ Ingresa un tipo de interacción.\nUso: *${usedPrefix}${command} <tipo>*`, m)
  }

  await m.react('🔞')

  try {
    const result = await evoGet('/nsfw/interaction', { type })

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🔞 *Interaction NSFW:* ${type}` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.image || d.file_url || d.link || ''
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🔞 *Interaction NSFW:* ${type}` }, { quoted: m })
      }
      const texto = JSON.stringify(d).slice(0, 1000)
      return conn.reply(m.chat, `🔞 *Interaction NSFW:* ${type}\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Interaction NSFW:* ${type}\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Interaction NSFW:* ${type}\n\n✅ Contenido obtenido (formato no reconocido).`, m)
  } catch (error) {
    console.error('[NsfwInteraction]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Interaction NSFW:\n${msg}`, m)
  }
}

handler.help = ['nsfwinteraction <type>']
handler.tags = ['nsfw']
handler.command = ['nsfwinteraction']

export default handler
