const CONFESSION_COOLDOWN = 5 * 60 * 1000
const CONFESSION_MAX_LENGTH = 1500
const CONFESSION_TIME_ZONE = 'America/Argentina/Buenos_Aires'
const confessionTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: CONFESSION_TIME_ZONE,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})
const confessionTimers = global.__confessTimers = global.__confessTimers || new Map()

const normalizeJid = (value) => String(value || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()

const getUser = (jid) => {
  global.db.data.users = global.db.data.users || {}
  return global.db.data.users[jid] = global.db.data.users[jid] || {}
}

const getMessageText = (m) => String(m?.text || m?.body || '').trim()

const getSenderAliases = (m) => {
  const values = [
    m.sender,
    m.key?.participant,
    m.key?.participantAlt,
    m.key?.senderPn,
    m.key?.remoteJidAlt,
  ].filter(Boolean)
  const aliases = new Set(values.map(normalizeJid))
  const phoneNumbers = new Set(values.map((value) => String(value).replace(/\D/g, '')).filter(Boolean))
  return { aliases, phoneNumbers }
}

const isSameParticipant = (participant, sender) => {
  const identities = [participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber].filter(Boolean)
  return identities.some((identity) => {
    const normalized = normalizeJid(identity)
    const phone = String(identity).replace(/\D/g, '')
    return sender.aliases.has(normalized) || Boolean(phone && sender.phoneNumbers.has(phone))
  })
}

const getParticipatingGroups = async (conn, m) => {
  let groups = {}
  if (typeof conn.groupFetchAllParticipating === 'function') {
    try { groups = await conn.groupFetchAllParticipating() || {} } catch {}
  }

  if (!Object.keys(groups).length) {
    for (const [jid, chat] of Object.entries(conn.chats || {})) {
      if (jid.endsWith('@g.us') && chat?.metadata) groups[jid] = chat.metadata
    }
  }

  const sender = getSenderAliases(m)
  const candidates = Object.entries(groups).filter(([jid]) => jid.endsWith('@g.us'))
  const resolved = await Promise.all(candidates.map(async ([jid, metadata]) => {
    if (!(metadata?.participants || []).length && typeof conn.groupMetadata === 'function') {
      try { metadata = await conn.groupMetadata(jid) || metadata } catch {}
    }
    return { jid, metadata }
  }))
  return resolved
    .filter(({ metadata }) => (metadata?.participants || []).some((participant) => isSameParticipant(participant, sender)))
    .map(({ jid, metadata }) => ({ jid, name: String(metadata.subject || metadata.name || 'Grupo sin nombre').trim() }))
    .sort((first, second) => first.name.localeCompare(second.name, 'es'))
}

const parseConfession = (text) => {
  const match = /^(\d{1,2}):(\d{2})\s*\+\s*([\s\S]+)$/.exec(String(text || '').trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  const message = match[3].trim()
  if (hour > 23 || minute > 59 || !message || message.length > CONFESSION_MAX_LENGTH) return null
  return { time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`, message }
}

const getLocalDateParts = (timestamp) => Object.fromEntries(
  confessionTimeFormatter.formatToParts(new Date(timestamp))
    .filter((part) => part.type !== 'literal')
    .map((part) => [part.type, Number(part.value)])
)

const getTimeZoneOffset = (timestamp) => {
  const parts = getLocalDateParts(timestamp)
  const localTimestamp = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return localTimestamp - Math.floor(timestamp / 1000) * 1000
}

const toBuenosAiresTimestamp = (year, month, day, hour, minute) => {
  const wallClock = Date.UTC(year, month - 1, day, hour, minute, 0)
  let timestamp = wallClock
  for (let attempt = 0; attempt < 3; attempt += 1) {
    timestamp = wallClock - getTimeZoneOffset(timestamp)
  }
  return timestamp
}

const getNextConfessionTime = (time, now = Date.now()) => {
  const [hour, minute] = time.split(':').map(Number)
  const today = getLocalDateParts(now)
  let target = toBuenosAiresTimestamp(today.year, today.month, today.day, hour, minute)
  if (target <= now) {
    const nextDay = new Date(Date.UTC(today.year, today.month - 1, today.day + 1))
    target = toBuenosAiresTimestamp(nextDay.getUTCFullYear(), nextDay.getUTCMonth() + 1, nextDay.getUTCDate(), hour, minute)
  }
  return target
}

const sendConfession = async (conn, group, confession) => conn.sendMessage(group.jid, {
  text: `╭─〔 *CONFESIÓN ANÓNIMA* 〕─╮\n🕒 ${confession.time}\n\nHan confesado que:\n_${confession.message}_\n╰────────────────╯`,
})

const reactCheck = async (conn, m) => {
  if (!m?.key?.id) return
  await conn.sendMessage(m.chat, { react: { text: '✅', key: m.key } })
}

const getConfessionTimerKey = (userJid, botJid) => `${normalizeJid(botJid)}|${normalizeJid(userJid)}`

const scheduleConfession = (conn, userJid, pending) => {
  if (!pending?.group || !Number.isFinite(Number(pending.sendAt))) return
  const botJid = normalizeJid(pending.botJid || conn.user?.jid || conn.user?.id)
  const key = getConfessionTimerKey(userJid, botJid)
  const previousTimer = confessionTimers.get(key)
  if (previousTimer) clearTimeout(previousTimer)

  const scheduledFor = Math.max(Number(pending.sendAt), Number(pending.retryAt || 0))
  const timer = setTimeout(async () => {
    if (confessionTimers.get(key) === timer) confessionTimers.delete(key)
    const user = global.db?.data?.users?.[userJid]
    const current = user?.confessionPending
    if (!current?.group || current.createdAt !== pending.createdAt || normalizeJid(current.botJid) !== botJid) return
    if (Date.now() < Number(current.sendAt || 0) || Date.now() < Number(current.retryAt || 0)) {
      scheduleConfession(conn, userJid, current)
      return
    }

    if (current.sending) return
    current.sending = true
    try {
      await sendConfession(conn, current.group, current.confession)
    } catch (error) {
      current.sending = false
      current.retryAt = Date.now() + 60 * 1000
      await global.db.write().catch(() => {})
      console.error('[CONFESS] No se pudo publicar a la hora programada; reintento en un minuto:', error?.stack || error)
      scheduleConfession(conn, userJid, current)
      return
    }

    user.confessionPending = null
    user.lastConfessionAt = Date.now()
    await global.db.write().catch((error) => console.error('[CONFESS] No se pudo guardar el envío:', error?.message || error))
  }, Math.max(0, scheduledFor - Date.now()))
  timer.unref?.()
  confessionTimers.set(key, timer)
}

const initializeConfessionTimers = (conn) => {
  const botJid = normalizeJid(conn?.user?.jid || conn?.user?.id)
  if (!botJid) return
  for (const [userJid, user] of Object.entries(global.db?.data?.users || {})) {
    const pending = user?.confessionPending
    if (!pending?.group || !Number.isFinite(Number(pending.sendAt))) continue
    if (pending.botJid && normalizeJid(pending.botJid) !== botJid) continue
    pending.botJid = pending.botJid || botJid
    pending.sending = false
    scheduleConfession(conn, userJid, pending)
  }
}

const handler = async (m, { conn, command, text, usedPrefix }) => {
  if (command !== 'confess') return
  if (m.isGroup || String(m.chat || '').endsWith('@g.us')) {
    return conn.reply(m.chat, 'Mandame la confesión por privado al bot.', m)
  }

  const user = getUser(m.sender)
  if (String(text || '').trim().toLowerCase() === 'delete') {
    const pending = user.confessionPending
    if (!pending) return conn.reply(m.chat, 'No tenés ninguna confesión pendiente para borrar.', m)
    if (pending.sending) return conn.reply(m.chat, 'La confesión ya se está publicando y no se puede cancelar.', m)
    const timerKey = getConfessionTimerKey(m.sender, pending.botJid || conn.user?.jid || conn.user?.id)
    const timer = confessionTimers.get(timerKey)
    if (timer) clearTimeout(timer)
    confessionTimers.delete(timerKey)
    user.confessionPending = null
    await global.db.write().catch((error) => console.error('[CONFESS] No se pudo guardar la cancelación:', error?.message || error))
    return conn.reply(m.chat, 'Confesión pendiente eliminada. No se enviará y no consume el tiempo de espera.', m)
  }

  if (user.confessionPending) {
    return conn.reply(m.chat, user.confessionPending.preparing
      ? 'Ya estoy preparando tu confesión; esperá un momento.'
      : 'Solo podés tener una confesión pendiente. Elegí el grupo respondiendo con su número.', m)
  }

  const remaining = CONFESSION_COOLDOWN - (Date.now() - Number(user.lastConfessionAt || 0))
  if (remaining > 0) {
    const minutes = Math.floor(remaining / 60000)
    const seconds = Math.ceil((remaining % 60000) / 1000)
    return conn.reply(m.chat, `Esperá ${minutes}:${String(seconds).padStart(2, '0')} para mandar otra confesión.`, m)
  }

  const confession = parseConfession(text)
  if (!confession) {
    return conn.reply(m.chat, `Formato: ${usedPrefix}confess HH:MM + mensaje\nHH:MM es la hora de publicación en Buenos Aires; si ya pasó, se programa para mañana.\nEjemplo: ${usedPrefix}confess 14:56 + Hoy me animé a decirlo.`, m)
  }

  const requestedSendAt = getNextConfessionTime(confession.time)
  const requestId = Date.now()
  user.confessionPending = { preparing: true, createdAt: requestId }
  let groups
  try {
    groups = await getParticipatingGroups(conn, m)
  } catch (error) {
    if (user.confessionPending?.createdAt !== requestId) return
    user.confessionPending = null
    await global.db.write()
    console.error('[CONFESS] No se pudieron listar los grupos:', error?.stack || error)
    return conn.reply(m.chat, 'No pude revisar tus grupos. Intentá de nuevo en un momento.', m)
  }
  if (user.confessionPending?.createdAt !== requestId) return
  if (!groups.length) {
    user.confessionPending = null
    await global.db.write()
    return conn.reply(m.chat, 'No encontré grupos en común con este bot para enviar la confesión.', m)
  }

  if (Date.now() >= requestedSendAt) {
    user.confessionPending = null
    await global.db.write()
    return conn.reply(m.chat, `Horario inválido: la hora pasó mientras buscaba tus grupos. Empezá de nuevo con ${usedPrefix}confess HH:MM + mensaje.`, m)
  }

  const pending = {
    confession,
    groups,
    createdAt: requestId,
    requestedSendAt,
    usedPrefix,
    botJid: normalizeJid(conn.user?.jid || conn.user?.id),
  }
  if (groups.length === 1) {
    pending.group = groups[0]
    pending.sendAt = requestedSendAt
    user.confessionPending = pending
    scheduleConfession(conn, m.sender, pending)
    await global.db.write().catch((error) => console.error('[CONFESS] No se pudo persistir el horario:', error?.message || error))
    await reactCheck(conn, m).catch(() => {})
    return
  }

  user.confessionPending = pending
  await global.db.write().catch((error) => console.error('[CONFESS] No se pudo persistir la selección:', error?.message || error))
  const options = groups.map((group, index) => `${index + 1}. ${group.name}`).join('\n')
  await conn.reply(m.chat, `¿A qué grupo querés que la mande? Respondé solo con el número.\n\n${options}`, m)
  await reactCheck(conn, m).catch(() => {})
}

handler.all = async function (m) {
  if (!m || m.isGroup || String(m.chat || '').endsWith('@g.us') || m.fromMe || m.key?.fromMe) return
  const text = getMessageText(m)
  if (!text || /^[%!#]/.test(text)) return

  const user = global.db?.data?.users?.[m.sender]
  const pending = user?.confessionPending
  if (!pending || !Array.isArray(pending.groups)) return

  const selection = /^\d+$/.test(text) ? Number(text) : 0
  const group = selection >= 1 ? pending.groups[selection - 1] : null
  if (!group) {
    await this.sendMessage(m.chat, { text: `No entendí la opción. Respondé con un número del 1 al ${pending.groups.length}.` }, { quoted: m })
    return
  }

  const requestedSendAt = Number(pending.requestedSendAt || getNextConfessionTime(pending.confession.time, pending.createdAt))
  if (Date.now() >= requestedSendAt) {
    user.confessionPending = null
    await global.db.write().catch((error) => console.error('[CONFESS] No se pudo limpiar el horario inválido:', error?.message || error))
    await this.sendMessage(m.chat, {
      text: `Horario inválido: la hora pasó mientras elegías el grupo. Empezá de nuevo con ${pending.usedPrefix || '%'}confess HH:MM + mensaje.`,
    }, { quoted: m })
    return
  }

  const scheduled = {
    ...pending,
    group,
    botJid: normalizeJid(this.user?.jid || this.user?.id),
    sendAt: requestedSendAt,
  }
  delete scheduled.requestedSendAt
  user.confessionPending = scheduled
  scheduleConfession(this, m.sender, scheduled)
  await global.db.write().catch((error) => console.error('[CONFESS] No se pudo persistir el horario:', error?.message || error))
  await reactCheck(this, m).catch(() => {})
}

handler.init = initializeConfessionTimers
handler.help = ['confess HH:MM + mensaje (por privado)', 'confess delete (borra una confesión pendiente)']
handler.tags = ['fun']
handler.command = ['confess']

export default handler
