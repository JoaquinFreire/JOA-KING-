import { evoGet, EvoGBError } from '../lib/evogb-client.js'

function formatSafebooruResult(data) {
  if (!data) return '❌ No se encontraron resultados.'
  const items = Array.isArray(data) ? data : data?.posts || data?.results || data?.data || []
  if (!items.length) return '❌ No se encontraron resultados para esa palabra clave.'
  return items.slice(0, 8).map((item, i) => {
    const id = item.id || item.post_id || i + 1
    const rating = item.rating ? ` [${item.rating}]` : ''
    const score = item.score != null ? ` ⭐ ${item.score}` : ''
    const tags = item.tags ? ` #${String(item.tags).slice(0, 80)}` : ''
    const url = item.file_url || item.url || item.source || ''
    return `${i + 1}. ID ${id}${rating}${score}${tags}\n   ${url || '(sin enlace)'}`
  }).join('\n')
}

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const keyword = String(text || '').trim()
  if (!keyword) {
    return conn.reply(m.chat, `❌ Ingresa una palabra clave.\nUso: *${usedPrefix}${command} <keyword>*`, m)
  }

  await m.react('🔞')

  try {
    const result = await evoGet('/nsfw/safebooru', { keyword })

    if (result.kind === 'json') {
      const texto = formatSafebooruResult(result.data)
      return conn.reply(m.chat, `🔞 *Safebooru:* ${keyword}\n\n${texto}`, m)
    }
    if (result.kind === 'text') {
      return conn.reply(m.chat, `🔞 *Safebooru:* ${keyword}\n\n${result.data}`, m)
    }
    return conn.reply(m.chat, `🔞 *Safebooru:* ${keyword}\n\n✅ Resultados obtenidos (formato no reconocido).`, m)
  } catch (error) {
    console.error('[Safebooru]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error en Safebooru:\n${msg}`, m)
  }
}

handler.help = ['safebooru <keyword>']
handler.tags = ['nsfw']
handler.command = ['safebooru']

export default handler
