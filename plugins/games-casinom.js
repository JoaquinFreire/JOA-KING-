import { applyMudaeWalletChanges, getMudaeWalletInfo } from './mudae.js'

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
  const wallet = await getMudaeWalletInfo(m.chat, m.sender)
  const rawBet = String(text || '').trim()
  const bet = Number(rawBet)
  if (!/^\d+$/.test(rawBet) || !Number.isSafeInteger(bet) || bet < 1) {
    return conn.reply(m.chat, `Uso: ${usedPrefix}casinom <cantidad> (máximo 500 ${wallet.currency.emoji} ${wallet.currency.name}).`, m)
  }
  if (bet > MAX_BET) return conn.reply(m.chat, `La apuesta máxima es 500 ${wallet.currency.emoji} ${wallet.currency.name}.`, m)
  const user = getUser(m.sender)
  const won = Math.random() < 0.5
  const prize = won ? bet * 2 : 0
  const transaction = await applyMudaeWalletChanges(m.chat, [{ jid: m.sender, delta: won ? bet : -bet, required: bet }])
  if (!transaction.ok) {
    return conn.reply(m.chat, `Tenés ${formatAmount(transaction.balance)} ${transaction.currency.emoji} ${transaction.currency.name}; apostaste ${formatAmount(bet)}.`, m)
  }
  const currency = transaction.currency
  const balance = transaction.balances[m.sender]
  const name = await getName(conn, m.sender, user)
  return conn.reply(m.chat, won
    ? `🎰 *${name} ganó.* Apostó ${formatAmount(bet)} y recibió ${formatAmount(prize)} ${currency.emoji} ${currency.name}. Saldo: ${formatAmount(balance)} ${currency.emoji} ${currency.name}.`
    : `🎰 *${name} perdió* ${formatAmount(bet)} ${currency.emoji} ${currency.name}. Saldo: ${formatAmount(balance)} ${currency.emoji} ${currency.name}.`, m)
}

handler.help = ['casinom <cantidad> (máximo 500; duplica o pierde la moneda de Mudae)']
handler.tags = ['games', 'economy']
handler.command = ['casinom']
handler.group = true

export default handler
