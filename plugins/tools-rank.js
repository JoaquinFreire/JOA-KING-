import { evoGet, EvoGBError } from '../lib/evogb-client.js'

let handler = async (m, { conn, text, usedPrefix, command, quoted }) => {
  const args = String(text || '').trim().split(/\s+(.+)/s)
  const username = args[0] || ''
  const rest = args[1] || ''

  if (!username) {
    return conn.reply(m.chat, `❌ Ingresa un nombre de usuario.\nUso: *${usedPrefix}${command} <usuario> [avatar_url] [currxp] [needxp] [level]*\nEjemplo: *${usedPrefix}${command} Juan https://ejemplo.com/avatar.png 450 1000 recommended*`, m)
  }

  const parts = rest.split(/\s+/)
  const avatar = parts[0] || ''
  const currxp = parts[1] || '450'
  const needxp = parts[2] || '1000'
  const level = parts[3] || 'recommended'

  await m.react('🏆')

  try {
    const params = { username, currxp, needxp, level }
    if (avatar) params.avatar = avatar
    const result = await evoGet('/generate/rank', params)

    if (result.kind === 'media') {
      return conn.sendMessage(m.chat, { image: result.buffer, caption: `🏆 Rank card de ${username}` }, { quoted: m })
    }
    if (result.kind === 'json') {
      const d = result.data
      const url = d.url || d.result_url || d.download_url || d.link
      if (url) {
        return conn.sendMessage(m.chat, { image: { url }, caption: `🏆 Rank card de ${username}` }, { quoted: m })
      }
      return conn.reply(m.chat, `✅ Rank: ${JSON.stringify(d).slice(0, 800)}`, m)
    }
    return conn.reply(m.chat, `✅ Rank: ${JSON.stringify(result.data).slice(0, 800)}`, m)
  } catch (error) {
    console.error('[Rank]', error)
    await m.react('❌')
    const msg = error instanceof EvoGBError ? error.message : String(error)
    return conn.reply(m.chat, `❌ Error generando rank:\n${msg}`, m)
  }
}

handler.help = ['rank <usuario> [avatar] [currxp] [needxp] [level]']
handler.tags = ['generadores']
handler.command = ['rank']

export default handler
