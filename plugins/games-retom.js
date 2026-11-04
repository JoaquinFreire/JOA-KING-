const LOBBY_DURATION = 3 * 60 * 1000
const timerStoreKey = Symbol.for('joa-king.retom.timers')
const lockStoreKey = Symbol.for('joa-king.retom.locks')

const getTimers = () => global[timerStoreKey] instanceof Map ? global[timerStoreKey] : (global[timerStoreKey] = new Map())
const getLocks = () => global[lockStoreKey] instanceof Map ? global[lockStoreKey] : (global[lockStoreKey] = new Map())
const getTimerId = (conn, chatId) => `${conn?.user?.jid || conn?.user?.id || ''}::${chatId}`
const getUser = (jid) => global.db.data.users[jid] || (global.db.data.users[jid] = {})
const formatAmount = (amount) => Number(amount).toLocaleString('es-AR')

const withLock = async (chatId, operation) => {
  const locks = getLocks()
  const previous = locks.get(chatId) || Promise.resolve()
  let release
  const current = new Promise((resolve) => { release = resolve })
  const tail = previous.catch(() => {}).then(() => current)
  locks.set(chatId, tail)
  await previous.catch(() => {})
  try { return await operation() } finally {
    release()
    if (locks.get(chatId) === tail) locks.delete(chatId)
  }
}

const clearExpiry = (conn, chatId) => {
  const timers = getTimers()
  const key = getTimerId(conn, chatId)
  const timer = timers.get(key)
  if (timer) clearTimeout(timer)
  timers.delete(key)
}

const refundAndExpire = async (conn, chatId, chat, gameId) => withLock(chatId, async () => {
  const game = chat.retom
  if (!game || game.id !== gameId || !['lobby', 'reroll'].includes(game.status) || game.expiresAt > Date.now()) return
  for (const player of Object.values(game.players || {})) getUser(player.jid).coin = (Number(getUser(player.jid).coin) || 0) + game.bet
  chat.retom = null
  clearExpiry(conn, chatId)
  await global.db.write()
})

const scheduleExpiry = (conn, chatId, chat, game) => {
  clearExpiry(conn, chatId)
  if (!['lobby', 'reroll'].includes(game.status)) return
  const timer = setTimeout(() => {
    refundAndExpire(conn, chatId, chat, game.id).catch((error) => console.error('[RETOM] No se pudo cerrar el reto:', error?.stack || error))
  }, Math.max(0, Number(game.expiresAt) - Date.now()))
  timer.unref?.()
  getTimers().set(getTimerId(conn, chatId), timer)
}

const resolveRound = async (conn, chatId, chat, game) => {
  const number = Math.floor(Math.random() * 10) + 1
  const winners = Object.values(game.players).filter((player) => Number(player.number) === number)
  if (!winners.length) {
    game.status = 'reroll'
    game.expiresAt = Date.now() + LOBBY_DURATION
    await global.db.write()
    scheduleExpiry(conn, chatId, chat, game)
    return conn.sendMessage(chatId, { text: '🎲 Nadie acertó. El creador puede usar %retom iniciar en 3 minutos; se mantienen los números.' })
  }

  const players = Object.values(game.players)
  const pot = game.bet * players.length
  const baseShare = Math.floor(pot / winners.length)
  let remainder = pot - baseShare * winners.length
  const winnerShares = winners.map((winner) => ({
    jid: winner.jid,
    amount: baseShare + (remainder-- > 0 ? 1 : 0),
  }))
  for (const share of winnerShares) {
    const user = getUser(share.jid)
    user.coin = (Number(user.coin) || 0) + share.amount
  }
  chat.retom = null
  clearExpiry(conn, chatId)
  await global.db.write()
  const winnerText = winnerShares.map(({ jid, amount }) => `@${jid.split('@')[0]} recibe ${formatAmount(amount)}`).join('\n')
  await conn.sendMessage(chatId, {
    text: `🎲 Salió el *${number}*.
🏆 Ganó${winnerShares.length === 1 ? '' : 'ron'}:
${winnerText}
💰 Pozo: ${formatAmount(pot)} monedas${winnerShares.length > 1 ? ` · dividido entre ${winnerShares.length}` : ''}.`,
    mentions: winnerShares.map(({ jid }) => jid),
  })
}

const handler = async (m, { conn, text, chat, usedPrefix }) => {
  if (!m.isGroup) return conn.reply(m.chat, 'Usá %retom dentro de un grupo.', m)
  const currentChat = chat || (global.db.data.chats[m.chat] ||= {})
  const input = String(text || '').trim()
  const commandParts = input.split(/\s+/)

  return withLock(m.chat, async () => {
    let game = currentChat.retom
    if (game && ['lobby', 'reroll'].includes(game.status) && Number(game.expiresAt) <= Date.now()) {
        for (const player of Object.values(game.players || {})) getUser(player.jid).coin = (Number(getUser(player.jid).coin) || 0) + game.bet
        clearExpiry(conn, m.chat)
        currentChat.retom = null
        await global.db.write()
        game = null
    }

    if (commandParts[0]?.toLowerCase() === 'iniciar') {
      if (!game) return conn.reply(m.chat, `No hay un reto activo. Creá uno con ${usedPrefix}retom <apuesta>.`, m)
      if (game.creatorJid !== m.sender) return conn.reply(m.chat, 'Solo quien creó el reto puede iniciarlo.', m)
      if (!['lobby', 'reroll'].includes(game.status)) return conn.reply(m.chat, 'El reto ya está esperando los números.', m)
      if (game.status === 'reroll') return resolveRound(conn, m.chat, currentChat, game)
      const players = Object.values(game.players || {})
      if (players.length < 2) return conn.reply(m.chat, 'Esperá a que entre al menos otra persona; el reto vence en 3 minutos.', m)
      clearExpiry(conn, m.chat)
      game.status = 'choosing'
      for (const player of players) player.number = null
      await global.db.write()
      return conn.sendMessage(m.chat, {
        text: `🎲 Reto iniciado. Cada participante elija un número del 1 al 10 con *${usedPrefix}retom numero <número>*.
Apuesta por persona: ${formatAmount(game.bet)} · Participantes: ${players.length}.`,
        mentions: players.map((player) => player.jid),
      })
    }

    if (commandParts[0]?.toLowerCase() === 'numero') {
      if (!game || game.status !== 'choosing') return conn.reply(m.chat, 'No hay una ronda esperando números.', m)
      const player = game.players[m.sender]
      if (!player) return conn.reply(m.chat, 'No estás participando de este reto.', m)
      const number = Number(commandParts[1])
      if (!/^\d+$/.test(commandParts[1] || '') || !Number.isInteger(number) || number < 1 || number > 10) {
        return conn.reply(m.chat, `Elegí un número del 1 al 10: ${usedPrefix}retom numero 7.`, m)
      }
      player.number = number
      const players = Object.values(game.players)
      await global.db.write()
      const remaining = players.filter((item) => !Number.isInteger(item.number)).length
      if (remaining) return conn.reply(m.chat, `Anoté tu número. Faltan ${remaining} participante(s).`, m)
      return resolveRound(conn, m.chat, currentChat, game)
    }

    const amountText = commandParts[0] || ''
    const amount = Number(amountText)
    const joining = commandParts[1]?.toLowerCase() === 'entrar'
    if (!/^\d+$/.test(amountText) || !Number.isSafeInteger(amount) || amount < 10) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}retom <apuesta de 10 o más> · entrar con ${usedPrefix}retom <misma apuesta> entrar.`, m)
    }

    if (!game) {
      if (joining) return conn.reply(m.chat, 'Todavía no hay un reto al que entrar. Creá uno con %retom <apuesta>.', m)
      const user = getUser(m.sender)
      const balance = Math.max(0, Number(user.coin) || 0)
      if (balance < amount) return conn.reply(m.chat, `No tenés las ${formatAmount(amount)} monedas para crear el reto.`, m)
      user.coin = balance - amount
      game = currentChat.retom = {
        id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
        status: 'lobby',
        creatorJid: m.sender,
        bet: amount,
        startedAt: Date.now(),
        expiresAt: Date.now() + LOBBY_DURATION,
        players: { [m.sender]: { jid: m.sender, number: null } },
      }
      await global.db.write()
      scheduleExpiry(conn, m.chat, currentChat, game)
      return conn.reply(m.chat, `🎲 Reto abierto por ${formatAmount(amount)} monedas. Ya estás dentro; otra persona puede sumarse con *${usedPrefix}retom ${amount} entrar*. Si nadie entra en 3 minutos, se devuelve tu apuesta.`, m)
    }

    if (!joining) return conn.reply(m.chat, `Ya hay un reto activo por ${formatAmount(game.bet)} monedas. Para entrar usá *${usedPrefix}retom ${game.bet} entrar*.`, m)
    if (game.status !== 'lobby') return conn.reply(m.chat, 'El reto ya empezó y no acepta más participantes.', m)
    if (amount !== Number(game.bet)) return conn.reply(m.chat, `La apuesta debe ser exactamente ${formatAmount(game.bet)} monedas.`, m)
    if (game.players[m.sender]) return conn.reply(m.chat, 'Ya estás dentro del reto.', m)
    const user = getUser(m.sender)
    const balance = Math.max(0, Number(user.coin) || 0)
    if (balance < game.bet) return conn.reply(m.chat, `No tenés las ${formatAmount(game.bet)} monedas para entrar.`, m)
    user.coin = balance - game.bet
    game.players[m.sender] = { jid: m.sender, number: null }
    await global.db.write()
    const names = await Promise.all(Object.values(game.players).map(async (player) => {
      let name = String(getUser(player.jid).name || '').trim()
      if (!name) { try { name = String(await conn.getName?.(player.jid) || '').trim() } catch {} }
      return name && !/^\+?[\d\s().-]+$/.test(name) ? name : 'Integrante'
    }))
    return conn.reply(m.chat, `✅ Entraste al reto por ${formatAmount(game.bet)} monedas (${Object.keys(game.players).length} participantes).
${names.join(' · ')}
La persona que lo creó puede usar *${usedPrefix}retom iniciar*.`, m)
  })
}

handler.init = (conn) => {
  for (const [storedChatId, chat] of Object.entries(global.db?.data?.chats || {})) {
    const chatId = storedChatId.split('::').at(-1)
    const game = chat?.retom
    if (chatId?.endsWith('@g.us') && ['lobby', 'reroll'].includes(game?.status)) {
      if (Number(game.expiresAt) > Date.now()) scheduleExpiry(conn, chatId, chat, game)
      else refundAndExpire(conn, chatId, chat, game.id).catch((error) => console.error('[RETOM] No se pudo cerrar el reto:', error?.stack || error))
    }
  }
}

handler.help = ['retom <apuesta> (10 o más)', 'retom <apuesta> entrar', 'retom iniciar', 'retom numero <1-10>']
handler.tags = ['games', 'economy']
handler.command = ['retom']
handler.group = true

export default handler
