const recentWindow = 15 * 86400000
const dateFormat = new Intl.DateTimeFormat('es-AR', {
  timeZone: 'America/Argentina/Buenos_Aires', day: 'numeric', month: 'long', year: 'numeric',
})
const months = 'enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre'.split(' ')

function birthday(value) {
  const text = String(value || '').trim().toLowerCase()
  const numeric = /^(\d{1,2})[/-](\d{1,2})(?:[/-]\d{4})?$/.exec(text)
  if (numeric) return `${Number(numeric[1])} de ${months[Number(numeric[2]) - 1]}`
  return text.replace(/ de \d{4}$/, '').replace(/^0/, '')
}

function identities(member) {
  const ids = typeof member === 'string' ? [member] : [member?.phoneNumber, member?.jid, member?.id, member?.lid]
  const aliases = new Set()
  for (let id of ids.filter(Boolean)) {
    id = String(id).replace(/:\d+(?=@)/, '')
    if (/^\d+$/.test(id)) id += '@s.whatsapp.net'
    if (!/^\d+@(lid|s\.whatsapp\.net)$/.test(id)) continue
    aliases.add(id)
    if (id.endsWith('@lid')) {
      const phone = global.lidResolver?.getUserInfo?.(id.split('@')[0])?.jid
      if (phone?.endsWith('@s.whatsapp.net')) aliases.add(phone)
    }
  }
  return [...aliases].sort((a, b) => Number(a.endsWith('@lid')) - Number(b.endsWith('@lid')))
}

function groupRecord(data, id) {
  const records = data.birthdays ||= {}
  return records[id] ||= { recent: {}, sent: {} }
}

export function rememberMembers(data, id, participants, now = Date.now()) {
  if (!data || !id?.endsWith('@g.us')) return
  const { recent } = groupRecord(data, id)
  for (const member of participants) {
    const aliases = identities(member)
    if (!aliases.length) continue
    let at = now
    for (const jid of aliases) {
      const previous = recent[jid]
      if (!previous) continue
      at = Math.max(at, previous.at)
      for (const alias of previous.aliases) if (!aliases.includes(alias)) aliases.push(alias)
      delete recent[jid]
    }
    recent[aliases[0]] = { aliases, at }
  }
}

// Aprovechar los remitentes y fechas que el bot ya conserva al instalar la actualización.
function restoreRecentMembers(data, now) {
  for (const message of global.__antideleteMessages?.values() || []) {
    const key = message?.key
    const at = Number(message?.messageTimestamp) * 1000 || Number(message?.timestamp)
    if (!at || at > now || now - at > recentWindow || key?.fromMe) continue
    const member = { id: message.sender, jid: key?.participant, lid: key?.participantAlt, phoneNumber: key?.senderPn }
    if (identities(member).some(jid => data.users[jid]?.birth)) {
      rememberMembers(data, message.chat || key?.remoteJid, [member], at)
    }
  }
}

let running = false

export async function checkBirthdays(sockets, data, now = Date.now()) {
  if (running || !data?.users) return
  running = true
  try {
    if (!data.birthdayHistoryInitialized && global.__antideleteMessages) {
      restoreRecentMembers(data, now)
      data.birthdayHistoryInitialized = true
    }
    data.birthdays ||= {}
    const date = dateFormat.format(now)
    const today = birthday(date)
    const registered = new Set(Object.keys(data.users).filter(jid => data.users[jid]?.birth))
    for (const record of Object.values(data.birthdays || {})) {
      for (const [id, member] of Object.entries(record.recent)) {
        if (now - member.at > recentWindow) delete record.recent[id]
      }
      if (record.date !== date) record.sent = {}
    }
    if (!registered.size) return
    const hasBirthday = [...registered].some(jid => birthday(data.users[jid].birth) === today)
    if (!hasBirthday && data.birthdayRosterDate === date) return
    data.birthdayRosterDate = date
    const visited = new Set()
    for (const conn of new Set(sockets)) {
      const bot = conn?.user?.jid || conn?.user?.id
      if (!bot || !conn.groupFetchAllParticipating || conn.ws?.isOpen === false) continue
      let groups
      try {
        groups = await conn.groupFetchAllParticipating()
      } catch (error) {
        console.warn('[Cumpleaños] No se pudieron consultar los grupos', error.message)
        continue
      }
      for (const [id, group] of Object.entries(groups || {})) {
        if (!id.endsWith('@g.us') || visited.has(id)) continue
        const chat = data.chats?.[`${bot}::${id}`] || data.chats?.[id] || {}
        if (chat.isBanned || chat.isMute || (chat.primaryBot && chat.primaryBot !== bot)) continue
        visited.add(id)
        const current = (group.participants || []).filter(member => identities(member).some(jid => registered.has(jid)))
        if (!current.length && !data.birthdays?.[id]) continue
        rememberMembers(data, id, current, now)
        const record = groupRecord(data, id)
        record.date = date
        for (const { aliases } of Object.values(record.recent)) {
          if (aliases.some(jid => record.sent[jid])) {
            for (const alias of aliases) record.sent[alias] = true
            continue
          }
          if (!aliases.some(jid => birthday(data.users[jid]?.birth) === today)) continue
          const jid = aliases[0]
          try {
            await conn.sendMessage(id, {
              text: `🎂 ¡Feliz cumpleaños, @${jid.split('@')[0]}! 🎉 Que tengas un día hermoso y lo disfrutes mucho. 🥳`,
              mentions: [jid],
            })
            for (const alias of aliases) record.sent[alias] = true
          } catch (error) {
            console.warn('[Cumpleaños] No se pudo enviar el saludo', error.message)
          }
        }
      }
    }
  } finally {
    running = false
  }
}
