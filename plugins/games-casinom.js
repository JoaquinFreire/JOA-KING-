const MAX_BET = 500

const formatAmount = (amount) => Number(amount).toLocaleString('es-AR')
const getUser = (jid) => global.db.data.users[jid] || (global.db.data.users[jid] = {})
const getName = async (conn, jid, user) => {
  if (typeof user?.name === 'string' && user.name.trim() && !/^\+?[\d\s().-]+$/.test(user.name.trim())) return user.name.trim()
  try {
    const name = String(await conn.getName?.(jid) || '').trim()
    if (name && !/^\+?[\d\s().-]+$/.test(name)) return name
  } catch {}
  return 'Jugador'
}

const handler = async (m, { conn, text, usedPrefix }) => {
  const rawBet = String(text || '').trim()
  const bet = Number(rawBet)
  if (!/^\d+$/.test(rawBet) || !Number.isSafeInteger(bet) || bet < 1) {
    return conn.reply(m.chat, `Uso: ${usedPrefix}casinom <cantidad> (máximo 500).`, m)
  }
  if (bet > MAX_BET) return conn.reply(m.chat, 'La apuesta máxima es 500 monedas.', m)
  const user = getUser(m.sender)
  const balance = Math.max(0, Number(user.coin) || 0)
  if (balance < bet) return conn.reply(m.chat, `Tenés ${formatAmount(balance)} monedas y apostaste ${formatAmount(bet)}.`, m)

  user.coin = balance - bet
  const won = Math.random() < 0.5
  const prize = won ? bet * 2 : 0
  if (won) user.coin += prize
  await global.db.write()
  const name = await getName(conn, m.sender, user)
  return conn.reply(m.chat, won
    ? `🎰 *${name} ganó.* Apostó ${formatAmount(bet)} y recibió ${formatAmount(prize)} monedas. Saldo: ${formatAmount(user.coin)}.`
    : `🎰 *${name} perdió* ${formatAmount(bet)} monedas. Saldo: ${formatAmount(user.coin)}.`, m)
}

handler.help = ['casinom <cantidad> (máximo 500; duplica o pierde la apuesta)']
handler.tags = ['economy']
handler.command = ['casinom']
handler.group = true

export default handler
