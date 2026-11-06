const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const isDisplayName = (value) => typeof value === 'string' &&
  value.trim() &&
  !/^\+?[\d\s().-]+$/.test(value.trim())

const handler = async (m, { conn, command, text, usedPrefix, isOwner, participants = [] }) => {
  if (command === 'list' && String(text || '').trim().toLowerCase() !== 'nosex') return
  if (command === 'list') {
    if (!m.isGroup) return conn.reply(m.chat, 'Este comando solo funciona dentro de un grupo.', m)
    const users = global.db.data.users || {}
    const missingGender = participants.filter((participant) => {
      const identities = [
        participant.id,
        participant.jid,
        participant.lid,
        participant.phoneNumber,
      ].filter((identity) => typeof identity === 'string' && identity)
      for (const identity of [...identities]) {
        if (/^\d+$/.test(identity)) identities.push(`${identity}@s.whatsapp.net`)
        if (identity.endsWith('@lid')) {
          const mappedJid = global.lidResolver?.getUserInfo?.(identity.split('@')[0])?.jid
          if (typeof mappedJid === 'string' && mappedJid) identities.push(mappedJid)
        }
      }
      const user = identities
        .map((identity) => users[identity] || users[normalizeJid(identity)])
        .find((entry) => entry?.genre)
      return !user
    })
    if (!missingGender.length) return conn.reply(m.chat, '✅ Todos los integrantes del grupo tienen el sexo registrado.', m)
    const lines = await Promise.all(missingGender.map(async (participant, index) => {
      const identities = [
        participant.notify,
        participant.name,
        participant.pushName,
        participant.verifiedName,
      ]
      let name = identities.find(isDisplayName) || ''
      if (!name && typeof conn.getName === 'function') {
        const participantIds = [
          participant.id,
          participant.jid,
          participant.lid,
          participant.phoneNumber,
        ].filter((identity) => typeof identity === 'string' && identity)
        for (const identity of participantIds) {
          name = await conn.getName(identity)
          if (isDisplayName(name)) break
          name = ''
        }
      }
      if (!name) {
        const participantIds = new Set([
          participant.id,
          participant.jid,
          participant.lid,
          participant.phoneNumber,
          ...(participant.id?.endsWith('@lid')
            ? [global.lidResolver?.getUserInfo?.(participant.id.split('@')[0])?.jid]
            : []),
        ].filter(Boolean).flatMap((identity) =>
          /^\d+$/.test(identity) ? [normalizeJid(identity), `${normalizeJid(identity)}@s.whatsapp.net`] : [normalizeJid(identity)]
        ))
        name = Object.entries(users).find(([jid, user]) =>
          participantIds.has(normalizeJid(jid)) && isDisplayName(user?.name)
        )?.[1]?.name || 'Integrante'
      }
      return `${index + 1}. ${String(name).replace(/\s+/g, ' ').trim()}`
    }))
    return conn.reply(m.chat, `👥 *INTEGRANTES SIN SEXO REGISTRADO · ${lines.length}*\n\n${lines.join('\n')}`, m)
  }
  const parts = String(text || '').trim().split(/\s+/).filter(Boolean)
  const requestedGender = parts.at(-1)?.toLowerCase()
  const gender = requestedGender === 'hombre' ? 'Hombre' : requestedGender === 'mujer' ? 'Mujer' : null
  if (!gender) {
    return conn.reply(m.chat, `Elige *hombre* o *mujer*. Ejemplo: *${usedPrefix}misexo mujer*`, m)
  }

  const mentionedJid = await m.mentionedJid
  const contextMentions = m.msg?.contextInfo?.mentionedJid ||
    m.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
    []
  const parsedMentions = typeof conn.parseMention === 'function'
    ? conn.parseMention(text || '')
    : []
  const targetMention = [
    ...(Array.isArray(mentionedJid) ? mentionedJid : []),
    ...(Array.isArray(contextMentions) ? contextMentions : [contextMentions]),
    ...(Array.isArray(parsedMentions) ? parsedMentions : []),
  ].find((jid) => typeof jid === 'string' && jid)
  const target = targetMention || m.sender

  if (target !== m.sender && !isOwner) {
    return conn.reply(m.chat, 'Solo el owner puede cambiar el sexo registrado de otra persona.', m)
  }

  const user = global.db.data.users[target] = global.db.data.users[target] || {}
  if (user.genre && user.genre !== gender && !(isOwner && targetMention)) {
    const subject = target === m.sender ? 'Ya tienes' : 'Esa persona ya tiene'
    return conn.reply(m.chat, `${subject} registrado *${user.genre}* y no se puede cambiar sin que lo haga el owner con una mención.`, m)
  }
  if (user.genre === gender) {
    const subject = target === m.sender ? 'Ya tienes' : 'Esa persona ya tiene'
    return conn.reply(m.chat, `${subject} registrado *${gender}*.`, m)
  }

  user.genre = gender
  await global.db.write()
  const subject = target === m.sender ? 'tu sexo' : `el sexo de @${target.split('@')[0]}`
  return conn.reply(m.chat, `Listo, registré ${subject} como *${gender}*.`, m, {
    mentions: target === m.sender ? [] : [target],
  })
}

handler.help = ['misexo hombre|mujer', 'misexo @usuario hombre|mujer (owner)', 'list nosex']
handler.tags = ['rg']
handler.command = ['misexo', 'list']

export default handler
