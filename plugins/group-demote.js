import {
  getAssignedGroupRole,
  getGroupRoleLabel,
  getGroupRoleRank,
  isGroupRolesEnabled,
  normalizeGroupRole,
  resolveGroupMember,
} from '../lib/group-roles.js'

const handler = async (m, { conn, text, command, usedPrefix, participants = [], chat, isAdmin, isOwner, isROwner }) => {
  const raw = String(text || '').trim()
  const isOwnerAccess = Boolean(isOwner || isROwner)

  if (/^rol(?:\s|$)/i.test(raw)) {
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
    if (!target) return conn.reply(m.chat, `No encontré a esa persona entre los miembros del grupo. Usa *${usedPrefix}${command} rol @usuario* o *${usedPrefix}${command} rol +549...*.`, m)

    chat.groupRoles = chat.groupRoles && typeof chat.groupRoles === 'object' ? chat.groupRoles : {}
    const assignedEntry = Object.entries(chat.groupRoles).find(([jid]) => [target.jid, target.participant.id, target.participant.jid, target.participant.lid, target.participant.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === jid.replace(/:\d+(?=@)/, '').toLowerCase()))
    if (!assignedEntry) return conn.reply(m.chat, `@${target.jid.split('@')[0]} no tiene un rol interno.`, m, { mentions: [target.jid] })

    const oldRole = normalizeGroupRole(assignedEntry[1])
    const actorParticipant = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === String(m.sender || '').replace(/:\d+(?=@)/, '').toLowerCase())) || {}
    const actorRole = getAssignedGroupRole(chat, m.sender, actorParticipant)
    const canManageRoles = isAdmin || isOwnerAccess || actorRole === 'coordinador'
    if (!canManageRoles) return conn.reply(m.chat, 'Solo los admins reales del grupo, los owners o un Coordinador pueden quitar roles.', m)
    if (!isAdmin && !isOwnerAccess && getGroupRoleRank(oldRole) >= getGroupRoleRank(actorRole)) {
      return conn.reply(m.chat, 'Un Coordinador solo puede quitar roles inferiores al suyo.', m)
    }

    delete chat.groupRoles[assignedEntry[0]]
    await global.db.write()
    return conn.reply(m.chat, `✅ @${target.jid.split('@')[0]} ya no tiene el rol *${getGroupRoleLabel(oldRole)}*.`, m, { mentions: [target.jid] })
  }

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
> Quitar rol del bot: *${usedPrefix}${command} rol +549...*`, m)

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

handler.help = ['demote @usuario', 'demote +549... (admin real)', 'demote rol @usuario (quitar rol interno)']
handler.tags = ['grupo']
handler.command = ['demote', 'degradar']
handler.group = true

export default handler
