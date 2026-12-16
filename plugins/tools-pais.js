import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const pais = String(text || '').trim()
  if (!pais) {
    return conn.reply(m.chat, `❌ Ingresa un país.\nUso: *${usedPrefix}${command} <país>*\nEjemplo: *${usedPrefix}${command} argentina*`, m)
  }

  await m.react('🌍')

  try {
    const result = await evoGet('/tools/country', { name: pais, mode: 'resumen' })

    if (result.kind !== 'json') throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
    const d = result.data
    const lines = []
    if (d.name) lines.push(`🌍 País: ${d.name}`)
    if (d.capital) lines.push(`🏛️ Capital: ${d.capital}`)
    if (d.region) lines.push(`🌎 Región: ${d.region}`)
    if (d.currency) lines.push(`💰 Moneda: ${d.currency}`)
    if (d.language) lines.push(`🗣️ Idioma: ${d.language}`)
    if (d.population != null) lines.push(`👥 Población: ${d.population}`)
    if (d.area) lines.push(`📐 Área: ${d.area}`)
    const texto = lines.length ? lines.join('\n') : JSON.stringify(d).slice(0, 1000)
    return conn.reply(m.chat, `🌍 *Country Info (EvoGB)*\n\n${texto}`, m)
  } catch (error) {
    console.error('[Pais]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando país:\n${msg}`, m)
  }
}

handler.help = ['pais <país>']
handler.tags = ['utils']
handler.command = ['pais']

export default handler
