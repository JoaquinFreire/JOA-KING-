import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const input = String(text || '').trim()
  if (!input) {
    return conn.reply(m.chat, `❌ Ingresa un enlace o ID de canal/comunidad/grupo.\nUso: *${usedPrefix}${command} <enlace o ID>*\nEjemplo: *${usedPrefix}${command} https://whatsapp.com/channel/0029VaAN15BJP21BYCJ3tH04*`, m)
  }

  await m.react('🔍')

  try {
    const result = await evoGet('/tools/whatsapp/inspect', { link: input, type: 'auto' })

    if (result.kind !== 'json') throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
    const d = result.data
    const lines = []
    if (d.name) lines.push(`📛 Nombre: ${d.name}`)
    if (d.title) lines.push(`📛 Título: ${d.title}`)
    if (d.type) lines.push(`📋 Tipo: ${d.type}`)
    if (d.id) lines.push(`🆔 ID: ${d.id}`)
    if (d.description) lines.push(`📝 Descripción: ${d.description}`)
    if (d.participants != null) lines.push(`👥 Participantes: ${d.participants}`)
    if (d.created) lines.push(`📅 Creado: ${d.created}`)
    const texto = lines.length ? lines.join('\n') : JSON.stringify(d).slice(0, 1000)
    return conn.reply(m.chat, `🔍 *WhatsApp Inspect*\n\n${texto}`, m)
  } catch (error) {
    console.error('[WaInfo]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error inspeccionando WhatsApp:\n${msg}`, m)
  }
}

handler.help = ['wainfo <enlace o ID>']
handler.tags = ['utils']
handler.command = ['wainfo']

export default handler
