import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command }) => {
  const username = String(text || '').trim()
  if (!username) {
    return conn.reply(m.chat, `❌ Ingresa un usuario de Roblox.\nUso: *${usedPrefix}${command} <usuario>*\nEjemplo: *${usedPrefix}${command} builderman*`, m)
  }

  await m.react('👤')

  try {
    const result = await evoGet('/stalking/roblox', { username })
    if (result.kind !== 'json') throw new EvoGBError('UNEXPECTED_CONTENT_TYPE')
    const d = result.data
    const lines = []
    if (d.username) lines.push(`👤 Usuario: ${d.username}`)
    if (d.display_name) lines.push(`📛 Nombre: ${d.display_name}`)
    if (d.id != null) lines.push(`🆔 ID: ${d.id}`)
    if (d.created != null) lines.push(`📅 Creado: ${d.created}`)
    if (d.bio) lines.push(`📝 Bio: ${d.bio}`)
    if (d.followers != null) lines.push(`👥 Seguidores: ${d.followers}`)
    if (d.following != null) lines.push(`👥 Siguiendo: ${d.following}`)
    const texto = lines.length ? lines.join('\n') : JSON.stringify(d).slice(0, 800)
    return conn.reply(m.chat, `🎮 *Roblox Profile*\n\n${texto}`, m)
  } catch (error) {
    console.error('[Roblox]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error consultando Roblox:\n${msg}`, m)
  }
}

handler.help = ['roblox <usuario>']
handler.tags = ['stalking']
handler.command = ['roblox']

export default handler
