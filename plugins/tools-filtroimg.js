import { evoGet, EvoGBError } from '../lib/evogb-client.js'

const FILTERS = ['blur', 'pixelate', 'wave', 'glitch', 'sticker', 'gay', 'greyscale', 'invert', 'sepia']

let handler = async (m, { conn, text, usedPrefix, command, quoted }) => {
  const args = String(text || '').trim().split(/\s+/)
  const filterType = args[0]?.toLowerCase() || ''
  const level = args[1] || 'recommended'

  if (!FILTERS.includes(filterType)) {
    return conn.reply(m.chat, `❌ Filtro no válido. Opciones: ${FILTERS.join(', ')}\nUso: *${usedPrefix}${command} <filtro> [nivel]*\nEjemplo: *${usedPrefix}${command} blur*`, m)
  }

  if (!['recommended', 'low', 'extreme'].includes(level)) {
    return conn.reply(m.chat, `❌ Nivel no válido. Usa: recommended, low, extreme`, m)
  }

  let imageUrl = ''
  if (m.message && m.message.imageMessage) {
    imageUrl = m.message.imageMessage.url || ''
  } else if (quoted && quoted.message && quoted.message.imageMessage) {
    imageUrl = quoted.message.imageMessage.url || ''
  }

  if (!imageUrl) {
    return conn.reply(m.chat, `❌ Adjunta o cita una imagen.\nUso: *${usedPrefix}${command} <filtro> [nivel]*`, m)
  }

  await m.react('🎨')

  try {
    const params = {
      method: 'url',
      url: imageUrl,
      filterType,
      level
    }
    const result = await evoGet('/generate/filters', params)

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🎨 Filtro: ${filterType} (${level})` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.result_url || d.download_url || d.link
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🎨 Filtro: ${filterType} (${level})` }, { quoted: m })
      }
      return conn.reply(m.chat, `✅ Filtro: ${JSON.stringify(d).slice(0, 800)}`, m)
    }
    return conn.reply(m.chat, `✅ Filtro aplicado: ${JSON.stringify(result.data).slice(0, 800)}`, m)
  } catch (error) {
    console.error('[FiltroImg]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error aplicando filtro:\n${msg}`, m)
  }
}

handler.help = ['filtroimg <filtro> [nivel]']
handler.tags = ['generadores']
handler.command = ['filtroimg']

export default handler
