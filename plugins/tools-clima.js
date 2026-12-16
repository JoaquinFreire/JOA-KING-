import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const city = String(text || '').trim()
  if (!city) {
    return conn.reply(m.chat, `❌ Ingresa una ciudad.\nUso: *${usedPrefix}${command} <ciudad>*\nEjemplo: *${usedPrefix}${command} Buenos Aires*`, m)
  }

  await m.react('🌤️')

  try {
    const result = await evoGet('/tools/clima', { city, version: 'auto' })
    if (result.kind !== 'json') throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
    const d = result.data
    const lines = []
    if (d.city) lines.push(`📍 ${d.city}`)
    if (d.country) lines.push(`🌎 ${d.country}`)
    if (d.temp != null) lines.push(`🌡️ Temperatura: ${d.temp}°C`)
    if (d.condition) lines.push(`☁️ Condición: ${d.condition}`)
    if (d.humidity != null) lines.push(`💧 Humedad: ${d.humidity}%`)
    if (d.wind != null) lines.push(`💨 Viento: ${d.wind}`)
    if (d.description) lines.push(`📝 ${d.description}`)
    const texto = lines.length ? lines.join('\n') : JSON.stringify(d).slice(0, 800)
    return conn.reply(m.chat, `🌤️ *Clima en ${city}*\n\n${texto}`, m)
  } catch (error) {
    console.error('[Clima]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando clima:\n${msg}`, m)
  }
}

handler.help = ['clima <ciudad>']
handler.tags = ['utils']
handler.command = ['clima']

export default handler
