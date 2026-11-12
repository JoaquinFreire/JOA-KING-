import {
  getAssignedGroupRole,
  getGroupRoleLabel,
  getGroupRoleRank,
  isGroupRolesEnabled,
  resolveGroupMember,
} from '../lib/group-roles.js'

const handler = async (m, { conn, text, command, usedPrefix, participants = [], chat, isAdmin, isOwner, isROwner }) => {
  const raw = String(text || '').trim()
  const isOwnerAccess = Boolean(isOwner || isROwner)

  const roleMode = command === 'unpromo'
  if (roleMode) {
    if (!isGroupRolesEnabled(chat)) return conn.reply(m.chat, 'El sistema de roles está apagado. Un owner puede prenderlo con *%on roles*.', m)
    const rest = raw.replace(/^rol\s*/i, '').trim()
    const target = await resolveGroupMember({
      conn,
      chatId: m.chat,
      input: rest,
      mentionedJid: await m.mentionedJid,
      quotedSender: await m.quoted?.sender,
      participants,
    })
    if (!target) return conn.reply(m.chat, `No encontré a esa persona entre los miembros del grupo. Usa *${usedPrefix}unpromo @usuario* o *${usedPrefix}unpromo +549...*.`, m)

    chat.groupRoles = chat.groupRoles && typeof chat.groupRoles === 'object' ? chat.groupRoles : {}
    const assignedEntry = Object.entries(chat.groupRoles).find(([jid]) => [target.jid, target.participant.id, target.participant.jid, target.participant.lid, target.participant.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === jid.replace(/:\d+(?=@)/, '').toLowerCase()))
    chat.groupGoodRoles = chat.groupGoodRoles && typeof chat.groupGoodRoles === 'object' ? chat.groupGoodRoles : {}
    const targetIds = [target.jid, target.participant.id, target.participant.jid, target.participant.lid, target.participant.phoneNumber].filter(Boolean)
    const earnedEntry = Object.entries(chat.groupGoodRoles).find(([jid]) => targetIds.some((identity) => String(identity).replace(/:\d+(?=@)/, '').toLowerCase() === jid.replace(/:\d+(?=@)/, '').toLowerCase()))
    const oldRole = getAssignedGroupRole(chat, target.jid, target.participant)
    if (!oldRole) return conn.reply(m.chat, `@${target.jid.split('@')[0]} no tiene un rol interno.`, m, { mentions: [target.jid] })

    const actorParticipant = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === String(m.sender || '').replace(/:\d+(?=@)/, '').toLowerCase())) || {}
    const actorRole = getAssignedGroupRole(chat, m.sender, actorParticipant)
    const canManageRoles = isAdmin || isOwnerAccess || actorRole === 'coordinador'
    if (!canManageRoles) return conn.reply(m.chat, 'Solo los admins reales del grupo, los owners o un Coordinador pueden quitar roles.', m)
    if (!isAdmin && !isOwnerAccess && getGroupRoleRank(oldRole) >= getGroupRoleRank(actorRole)) {
      return conn.reply(m.chat, 'Un Coordinador solo puede quitar roles inferiores al suyo.', m)
    }

    if (assignedEntry) delete chat.groupRoles[assignedEntry[0]]
    if (earnedEntry) delete chat.groupGoodRoles[earnedEntry[0]]
    await global.db.write()
    return conn.reply(m.chat, `✅ @${target.jid.split('@')[0]} ya no tiene el rol *${getGroupRoleLabel(oldRole)}*.`, m, { mentions: [target.jid] })
  }

  if (/^rol(?:\s|$)/i.test(raw)) return conn.reply(m.chat, `Para quitar un rol interno usa *${usedPrefix}unpromo @usuario*. Para quitar un admin real usa *${usedPrefix}demote +549...*.`, m)
  if (!isAdmin && !isOwnerAccess) return conn.reply(m.chat, 'Solo los admins reales del grupo o los owners pueden degradar admins de WhatsApp.', m)
  const target = await resolveGroupMember({
    conn,
    chatId: m.chat,
    input: raw,
    mentionedJid: await m.mentionedJid,
    quotedSender: await m.quoted?.sender,
    participants,
  })
  if (!target) return conn.reply(m.chat, `Menciona a un miembro o escribe su número con código de país.
> Admin real: *${usedPrefix}${command} +549...*
> Quitar rol del bot: *${usedPrefix}unpromo +549...*`, m)

  try {
    const groupInfo = await conn.groupMetadata(m.chat)
    const ownerIds = [groupInfo.owner, groupInfo.ownerPn].filter(Boolean).map((id) => String(id).replace(/:\d+(?=@)/, '').toLowerCase())
    const targetIds = [target.jid, target.participant.id, target.participant.jid, target.participant.lid, target.participant.phoneNumber]
      .filter(Boolean).map((id) => String(id).replace(/:\d+(?=@)/, '').toLowerCase())
    const member = groupInfo.participants?.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => targetIds.includes(String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase())))
    if (ownerIds.some((id) => targetIds.includes(id))) return conn.reply(m.chat, 'No se puede degradar al creador del grupo.', m)
    if (targetIds.some((id) => id === String(conn.user?.jid || '').replace(/:\d+(?=@)/, '').toLowerCase())) return conn.reply(m.chat, 'No puedes degradar al bot.', m)
    if (!member?.admin) return conn.reply(m.chat, 'Esa persona no tiene admin real de WhatsApp.', m)
    await conn.groupParticipantsUpdate(m.chat, [target.jid], 'demote')
    return conn.reply(m.chat, `✅ @${target.jid.split('@')[0]} fue degradado de admin real de WhatsApp.`, m, { mentions: [target.jid] })
  } catch (error) {
    return conn.reply(m.chat, `No se pudo degradar el admin real. Revisa que el bot sea admin del grupo.
> ${error.message}`, m)
  }
}

handler.help = ['demote @usuario', 'demote +549... (admin real)', 'unpromo @usuario (quitar rol interno)']
handler.tags = ['grupo']
handler.command = ['demote', 'degradar', 'unpromo']
handler.group = true

export default handler
