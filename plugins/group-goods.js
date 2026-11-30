import { getGoodRoleForCount, getGroupRoleLabel } from '../lib/group-roles.js'

const normalizeJid = (value) => String(value || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const digits = (value) => String(value || '').replace(/\D/g, '')

const getTarget = async (m, text, participants) => {
  const mention = (await m.mentionedJid)?.[0]
  const quoted = m.quoted ? await m.quoted.sender : null
  if (mention || quoted) {
    const wanted = normalizeJid(mention || quoted)
    return participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => normalizeJid(identity) === wanted)) || null
  }
  const number = String(text || '').match(/(?:^|\s)\+?(\d{8,15})(?:$|\s)/)?.[1]
  if (!number) return null
  return participants.find((participant) => [participant.phoneNumber, participant.id, participant.jid, participant.lid]
    .some((identity) => digits(identity) === number)) || null
}

const targetJid = (participant) => participant?.jid || participant?.id || participant?.phoneNumber || ''
const cleanInput = (text) => String(text || '').replace(/@\d+/g, '').trim().replace(/\s+/g, ' ')

const refreshGoodRole = (chat, jid, count) => {
  chat.groupGoodRoles = chat.groupGoodRoles && typeof chat.groupGoodRoles === 'object' && !Array.isArray(chat.groupGoodRoles)
    ? chat.groupGoodRoles
    : {}
  const aliases = [jid]
  for (const key of Object.keys(chat.groupGoodRoles)) {
    if (aliases.some((alias) => normalizeJid(alias) === normalizeJid(key))) delete chat.groupGoodRoles[key]
  }
  const role = getGoodRoleForCount(count)
  if (role) chat.groupGoodRoles[jid] = role
  return role
}

const handler = async (m, { conn, text, command, usedPrefix, participants = [], chat, isAdmin, isOwner, isROwner }) => {
  if (!isAdmin && !isOwner && !isROwner) return
  chat ||= global.db.data.chats[m.chat] || (global.db.data.chats[m.chat] = {})
  const action = String(command || '').toLowerCase()
  const actorJid = normalizeJid(m.sender)
  const actorParticipant = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
    .some((identity) => normalizeJid(identity) === actorJid))
  const actorAliases = [m.sender, actorParticipant?.id, actorParticipant?.jid, actorParticipant?.lid, actorParticipant?.phoneNumber]
    .map(normalizeJid).filter(Boolean)
  chat.goodBannedUsers = Array.isArray(chat.goodBannedUsers) ? chat.goodBannedUsers : []
  if (action === 'good' && chat.goodBannedUsers.some((jid) => actorAliases.includes(normalizeJid(jid)))) {
    return m.reply('El owner principal te quitó el permiso para dar goods en este grupo.', m)
  }
  if (action === 'bangood' && !isROwner) {
    return m.reply('Solo el owner principal puede quitarle a un admin el permiso de dar goods.', m)
  }
  const target = await getTarget(m, text, participants)
  if (!target) return m.reply(`Menciona a un miembro, responde a su mensaje o indica su número.\n> ${usedPrefix}good @usuario [motivo]\n> ${usedPrefix}goods @usuario\n> ${usedPrefix}ungood @usuario número`, m)
  const jid = targetJid(target)
  if (!jid) return m.reply('No pude identificar a esa persona en el grupo.', m)

  if (action === 'bangood') {
    if (!(target.admin || target.isAdmin || target.isSuperAdmin)) return m.reply('Menciona a un admin del grupo para quitarle el permiso de dar goods.', m)
    const targetId = normalizeJid(jid)
    const targetAliases = [target.id, target.jid, target.lid, target.phoneNumber, jid].map(normalizeJid).filter(Boolean)
    for (const alias of targetAliases) {
      if (!chat.goodBannedUsers.some((entry) => normalizeJid(entry) === alias)) chat.goodBannedUsers.push(alias)
    }
    await global.db.write()
    return conn.sendMessage(m.chat, {
      text: `🚫 @${targetId.split('@')[0]} ya no puede dar goods en este grupo.`,
      mentions: [targetId],
    }, { quoted: m })
  }

  const users = global.db.data.users
  const user = users[jid] || (users[jid] = { name: target.notify || target.name || jid.split('@')[0] })
  user.goodRecords = Array.isArray(user.goodRecords) ? user.goodRecords : []
  const groupRecords = user.goodRecords.filter((record) => record.group === m.chat)
  const input = cleanInput(text)

  if (action === 'goods') {
    const lines = groupRecords.map((record, index) => {
      const date = Number(record.at) ? new Date(record.at).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' }) : 'fecha desconocida'
      return `${index + 1}. ${date} · ${record.reason || 'Sin motivo'}`
    })
    const role = getGoodRoleForCount(groupRecords.length)
    const status = role ? `\nRango por goods: *${getGroupRoleLabel(role)}*` : `\nPróximo rango: *${5 - groupRecords.length} goods* para Friend`
    return conn.sendMessage(m.chat, {
      text: `🌟 *GOODS DE @${jid.split('@')[0]}*\nTotal en este grupo: *${groupRecords.length}*${status}\n\n${lines.length ? lines.join('\n') : 'Todavía no tiene goods.'}\n\nPara quitar uno: *${usedPrefix}ungood @usuario número*.`,
      mentions: [jid],
    }, { quoted: m })
  }

  if (action === 'ungood') {
    const index = Number(input.split(' ').at(-1))
    if (!Number.isInteger(index) || index < 1 || index > groupRecords.length) {
      return m.reply(`Indica un número de la lista de *${usedPrefix}goods @usuario*.`, m)
    }
    const record = groupRecords[index - 1]
    const recordIndex = user.goodRecords.indexOf(record)
    if (recordIndex < 0) return m.reply('No encontré ese good. Actualiza la lista y prueba otra vez.', m)
    user.goodRecords.splice(recordIndex, 1)
    user.good = user.goodRecords.length
    const role = refreshGoodRole(chat, jid, groupRecords.length - 1)
    await global.db.write()
    return conn.sendMessage(m.chat, {
      text: `✅ Se quitó el good número *${index}* de @${jid.split('@')[0]}.\nTotal en este grupo: *${groupRecords.length - 1}*\nRango por goods: *${role ? getGroupRoleLabel(role) : 'sin rango'}*.`,
      mentions: [jid],
    }, { quoted: m })
  }

  const reason = input.replace(/(?:^|\s)\+?\d{8,15}(?:$|\s)/, ' ').trim() || 'Sin motivo'
  user.goodRecords.push({ at: Date.now(), reason, by: m.sender, group: m.chat })
  user.good = user.goodRecords.length
  const role = refreshGoodRole(chat, jid, groupRecords.length + 1)
  await global.db.write()
  return conn.sendMessage(m.chat, {
    text: `🌟 *GOOD REGISTRADO*\n\n@${jid.split('@')[0]} recibió un reconocimiento.\n📝 Motivo: *${reason}*\n🏅 Goods en este grupo: *${groupRecords.length + 1}*\n${role ? `✨ Rango por goods: *${getGroupRoleLabel(role)}*` : `Próximo rango: *${5 - groupRecords.length - 1} goods* para Friend`}`,
    mentions: [jid],
  }, { quoted: m })
}

handler.help = ['good @usuario [motivo]', 'goods @usuario', 'ungood @usuario número', 'bangood @admin (owner principal)']
handler.tags = ['grupo']
handler.command = ['good', 'goods', 'ungood', 'bangood']
handler.group = true
handler.admin = true
handler.adminOnly = true

export default handler
