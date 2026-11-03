const CONFESSION_COOLDOWN = 5 * 60 * 1000
const CONFESSION_MAX_LENGTH = 1500

const normalizeJid = (value) => String(value || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()

const getUser = (jid) => {
  global.db.data.users ||= {}
  return global.db.data.users[jid] ||= {}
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

const sendConfession = async (conn, group, confession) => conn.sendMessage(group.jid, {
  text: `╭─〔 *CONFESIÓN ANÓNIMA* 〕─╮\n🕒 ${confession.time}\n\nHan confesado que:\n_${confession.message}_\n╰────────────────╯`,
})

const reactCheck = async (conn, m) => {
  if (!m?.key?.id) return
  await conn.sendMessage(m.chat, { react: { text: '✅', key: m.key } })
}

const finishPendingConfession = async (conn, m, user, pending, group) => {
  await sendConfession(conn, group, pending.confession)
  user.confessionPending = null
  user.lastConfessionAt = Date.now()
  await global.db.write()
  await reactCheck(conn, m).catch(() => {})
}

const handler = async (m, { conn, command, text, usedPrefix }) => {
  if (command !== 'confess') return
  if (m.isGroup || String(m.chat || '').endsWith('@g.us')) {
    return conn.reply(m.chat, 'Mandame la confesión por privado al bot.', m)
  }

  const user = getUser(m.sender)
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
    return conn.reply(m.chat, `Formato: ${usedPrefix}confess HH:MM + mensaje\nEjemplo: ${usedPrefix}confess 14:56 + Hoy me animé a decirlo. (máximo ${CONFESSION_MAX_LENGTH} caracteres)`, m)
  }

  user.confessionPending = { preparing: true, createdAt: Date.now() }
  let groups
  try {
    groups = await getParticipatingGroups(conn, m)
  } catch (error) {
    user.confessionPending = null
    await global.db.write()
    console.error('[CONFESS] No se pudieron listar los grupos:', error?.stack || error)
    return conn.reply(m.chat, 'No pude revisar tus grupos. Intentá de nuevo en un momento.', m)
  }
  if (!groups.length) {
    user.confessionPending = null
    await global.db.write()
    return conn.reply(m.chat, 'No encontré grupos en común con este bot para enviar la confesión.', m)
  }

  const pending = { confession, groups, createdAt: Date.now() }
  if (groups.length === 1) {
    try {
      await finishPendingConfession(conn, m, user, pending, groups[0])
    } catch (error) {
      user.confessionPending = null
      await global.db.write()
      console.error('[CONFESS] No se pudo enviar la confesión:', error?.stack || error)
      return conn.reply(m.chat, 'No pude enviar la confesión. Revisá que el bot siga en el grupo e intentá de nuevo.', m)
    }
    return
  }

  user.confessionPending = pending
  await global.db.write()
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

  try {
    await finishPendingConfession(this, m, user, pending, group)
  } catch (error) {
    user.confessionPending = null
    await global.db.write()
    console.error('[CONFESS] No se pudo enviar la confesión elegida:', error?.stack || error)
    await this.sendMessage(m.chat, { text: 'No pude enviar la confesión a ese grupo. Ya podés intentar de nuevo.' }, { quoted: m })
  }
}

handler.help = ['confess HH:MM + mensaje (por privado)']
handler.tags = ['fun']
handler.command = ['confess']

export default handler
