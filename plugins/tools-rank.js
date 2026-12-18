import { evoGet, EvoGBError, sendEvoResult } from '../lib/evogb-client.js'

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

    if (result.kind === 'media' || result.kind === 'json') {
      return sendEvoResult(conn, m.chat, result, {
        caption: `🏆 Rank card de ${username}`,
        quoted: m,
      })
    }
    return conn.reply(m.chat, `✅ Rank: ${JSON.stringify(result.data || result).slice(0, 800)}`, m)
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
