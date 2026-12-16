import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const parts = String(text || '').trim().split(/\s+(.+)/s)
  const url = parts[0]
  const alias = parts[1] || ''
  if (!url || !/^https?:\/\//i.test(url)) {
    return conn.reply(m.chat, `❌ Ingresa una URL válida.\nUso: *${usedPrefix}${command} <url> [alias]*\nEjemplo: *${usedPrefix}${command} https://example.org/pagina mi-enlace*`, m)
  }

  await m.react('🔗')

  try {
    const params = { url }
    if (alias) params.alias = alias
    const result = await evoGet('/tools/shortlink', params)
    if (result.kind !== 'json') throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
    const d = result.data
    const short = d.short_url || d.shortLink || d.url || d.result || d.link
    if (short) {
      return conn.reply(m.chat, `🔗 *Enlace acortado*\nOriginal: ${url}\nAcoratado: ${short}`, m)
    }
    return conn.reply(m.chat, `✅ Acortador: ${JSON.stringify(d).slice(0, 800)}`, m)
  } catch (error) {
    console.error('[Shortlink]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error acortando enlace:\n${msg}`, m)
  }
}

handler.help = ['acortar <url> [alias>']
handler.tags = ['utils']
handler.command = ['acortar']

export default handler
