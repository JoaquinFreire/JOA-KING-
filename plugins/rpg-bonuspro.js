const BONUS_COOLDOWN_MS = 24 * 60 * 60 * 1000

const handler = async (m, { conn, usedPrefix }) => {
  const user = global.db.data.users[m.sender]
  if (!user) return conn.reply(m.chat, 'No encontré tus datos de usuario en la base del bot.', m)

  const now = Date.now()
  const availableAt = Number(user.lastBonuspro) || 0
  if (now < availableAt) {
    const remaining = Math.ceil((availableAt - now) / 1000)
    const hours = Math.floor(remaining / 3600)
    const minutes = Math.floor((remaining % 3600) / 60)
    const seconds = remaining % 60
    const wait = [hours && `${hours} h`, minutes && `${minutes} min`, `${seconds} s`].filter(Boolean).join(' ')
    return conn.reply(m.chat, `Ya reclamaste tu bonus. Probá de nuevo en *${wait}*.`, m)
  }

  user.coin = (Number(user.coin) || 0) + 1
  user.lastBonuspro = now + BONUS_COOLDOWN_MS
  await global.db.write()

  return conn.reply(m.chat, `Recibiste *1 ${currency}*. Podés volver a usar ${usedPrefix}bonuspro en 24 horas.`, m)
}

handler.help = ['bonuspro']
handler.tags = ['economy']
handler.command = ['bonuspro']
handler.group = true

export default handler
