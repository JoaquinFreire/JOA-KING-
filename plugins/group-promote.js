import {
  getAssignedGroupRole,
  getGroupRoleCapabilities,
  getGroupRoleLabel,
  getGroupRoleNames,
  getGroupRoleRank,
  getRoleCommandAccessList,
  isGroupRolesEnabled,
  normalizeGroupRole,
  resolveGroupMember,
} from '../lib/group-roles.js'

const rolePowerLabels = {
  fake_messages: '%fakemsg, %fakemsg2',
  warnings: '%warn, %good, %goods, %delwarn, %listadv',
  delete_messages: '%del',
  kick_members: '%kick',
  mass_moderation: '%kicknum, %inactivos, %kickinactivos',
  tag_members: '%hidetag',
  group_settings: '%edit welcome/bye, ajustes, comandos personalizados y datos del grupo',
  bot_settings: '%setprimary, %bot on/off',
  execute_html: '%ejecutar (mini-apps HTML)',
}

const splitLines = (text, limit = 3200) => {
  const chunks = []
  let chunk = ''
  for (const line of text.split('\n')) {
    const next = chunk ? `${chunk}\n${line}` : line
    if (next.length > limit && chunk) {
      chunks.push(chunk)
      chunk = line
    } else chunk = next
  }
  if (chunk) chunks.push(chunk)
  return chunks
}

const getRoleMembers = (chat, role, participants = []) => {
  const entries = Object.entries(chat?.groupRoles || {}).filter(([, assignedRole]) => normalizeGroupRole(assignedRole) === role)
  return entries.map(([jid]) => {
    const normalized = jid.replace(/:\d+(?=@)/, '').toLowerCase()
    const participant = participants.find((entry) => [entry.id, entry.jid, entry.lid, entry.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === normalized))
    const number = String(participant?.phoneNumber || participant?.jid || participant?.id || jid).replace(/\D/g, '')
    const name = String(participant?.notify || participant?.name || '').trim()
    return name ? `${name} (+${number})` : `+${number || jid.split('@')[0]}`
  })
}

const getRoleDescription = (chat, role, participants) => {
  const powers = getGroupRoleCapabilities(role).map((capability) => rolePowerLabels[capability]).filter(Boolean)
  if (role === 'coordinador') powers.push('asignar y quitar roles inferiores')
  const assignedCommands = getRoleCommandAccessList(chat, role)
  if (assignedCommands.length) powers.push(`Comandos asignados: ${assignedCommands.join(', ')}`)
  const members = getRoleMembers(chat, role, participants)
  const memberLines = []
  let memberLine = `Integrantes (${members.length}):`
  for (const member of members) {
    if (memberLine.length + member.length + 2 > 2200) {
      memberLines.push(memberLine)
      memberLine = '  '
    }
    memberLine += `${memberLine.trim() ? ' ' : ''}${member},`
  }
  if (memberLine.trim()) memberLines.push(memberLine.replace(/,$/, ''))
  if (!members.length) memberLines.push('Integrantes (0): ninguno')
  const status = isGroupRolesEnabled(chat) ? '' : '\nEstado: sistema de roles apagado; estos permisos no están activos.'
  return `*${getGroupRoleLabel(role)}*${status}\nPermisos: ${powers.join('; ') || 'sin permisos adicionales'}\n${memberLines.join('\n')}`
}

const sendRoleList = async (m, conn, text) => {
  const chunks = splitLines(text)
  for (let index = 0; index < chunks.length; index++) {
    if (index === 0) await conn.reply(m.chat, chunks[index], m)
    else await conn.sendMessage(m.chat, { text: chunks[index] })
  }
}

const handler = async (m, { conn, text, command, usedPrefix, participants = [], chat, isAdmin, isOwner, isROwner }) => {
  const raw = String(text || '').trim()
  const isOwnerAccess = Boolean(isOwner || isROwner)

  if (command === 'list') {
    const match = /^rol(?:\s+([\w-]+))?$/i.exec(raw)
    if (!match) return
    if (!isAdmin && !isOwnerAccess) return conn.reply(m.chat, 'Solo los admins reales del grupo y los owners pueden consultar los roles.', m)
    if (match[1]) {
      const role = normalizeGroupRole(match[1])
      if (!role) return conn.reply(m.chat, 'Rol desconocido. Usa *%list rol* para ver todos los roles.', m)
      return sendRoleList(m, conn, getRoleDescription(chat, role, participants))
    }
    const descriptions = getGroupRoleNames().map(({ role }) => getRoleDescription(chat, role, participants))
    return sendRoleList(m, conn, descriptions.join('\n\n'))
  }

  const roleMode = /^rol(?:\s|$)/i.test(raw)

  if (roleMode) {
    if (!isGroupRolesEnabled(chat)) return conn.reply(m.chat, 'El sistema de roles está apagado. Un owner puede prenderlo con *%on roles*.', m)
    const rest = raw.replace(/^rol\s*/i, '').trim()
    if (!rest || /^lista$/i.test(rest)) {
      if (!isAdmin && !isOwnerAccess) return conn.reply(m.chat, 'Solo los admins reales del grupo y los owners pueden consultar los roles.', m)
      const roles = getGroupRoleNames().map(({ role, label }) => {
        const powers = {
          ayudante: 'fakemsg y fakemsg2',
          moderador: 'lo anterior + advertencias y borrar mensajes',
          supervisor: 'lo anterior + expulsiones y moderación masiva',
          coordinador: 'lo anterior + configuración del grupo y del bot; puede asignar roles inferiores',
        }[role]
        return `• *${label}* — ${powers}`
      })
      return conn.reply(m.chat, `Roles internos del bot:\n${roles.join('\n')}\n\nSe asignan con *${usedPrefix}${command} rol [nombre] @usuario*.`, m)
    }
    const first = rest.split(/\s+/, 1)[0]
    const requestedRole = normalizeGroupRole(first)
    const role = requestedRole || 'ayudante'
    const targetInput = requestedRole ? rest.slice(first.length).trim() : rest
    const target = await resolveGroupMember({
      conn,
      chatId: m.chat,
      input: targetInput,
      mentionedJid: await m.mentionedJid,
      quotedSender: await m.quoted?.sender,
      participants,
    })
    if (!target) return conn.reply(m.chat, `No encontré a esa persona entre los miembros del grupo. Usa *${usedPrefix}${command} rol @usuario* o *${usedPrefix}${command} rol +549...*.`, m)

    const targetIds = [target.jid, target.participant.id, target.participant.jid, target.participant.lid, target.participant.phoneNumber]
      .filter(Boolean).map((identity) => String(identity).replace(/:\d+(?=@)/, '').toLowerCase())
    const currentEntry = Object.entries(chat?.groupRoles || {}).find(([jid]) => targetIds.includes(jid.replace(/:\d+(?=@)/, '').toLowerCase()))
    const currentRole = currentEntry?.[1] || null
    if (normalizeGroupRole(currentRole) === role) {
      return conn.reply(m.chat, `@${target.jid.split('@')[0]} ya tiene el rol *${getGroupRoleLabel(role)}*.`, m, { mentions: [target.jid] })
    }

    const actorParticipant = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === String(m.sender || '').replace(/:\d+(?=@)/, '').toLowerCase())) || {}
    const actorRole = getAssignedGroupRole(chat, m.sender, actorParticipant)
    const canManageRoles = isAdmin || isOwnerAccess || actorRole === 'coordinador'
    if (!canManageRoles) return conn.reply(m.chat, 'Solo los admins reales del grupo, los owners o un Coordinador pueden asignar roles.', m)
    if (!isAdmin && !isOwnerAccess && getGroupRoleRank(role) >= getGroupRoleRank(actorRole)) {
      return conn.reply(m.chat, 'Un Coordinador solo puede asignar roles inferiores al suyo.', m)
    }

    chat.groupRoles = chat.groupRoles && typeof chat.groupRoles === 'object' ? chat.groupRoles : {}
    if (currentEntry) delete chat.groupRoles[currentEntry[0]]
    chat.groupRoles[target.jid] = role
    await global.db.write()
    const powers = {
      ayudante: 'usar %fakemsg y %fakemsg2',
      moderador: 'usar mensajes falsos, gestionar advertencias y borrar mensajes',
      supervisor: 'hacer lo anterior y moderar o expulsar miembros',
      coordinador: 'hacer lo anterior y gestionar la configuración del grupo y del bot',
    }[role]
    return conn.reply(m.chat, `✅ @${target.jid.split('@')[0]} fue promovido a *${getGroupRoleLabel(role)}*. Ahora podrá ${powers}.`, m, { mentions: [target.jid] })
  }

  if (!isAdmin && !isOwnerAccess) return conn.reply(m.chat, 'Solo los admins reales del grupo o los owners pueden promover admins de WhatsApp.', m)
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
> Rol del bot: *${usedPrefix}${command} rol moderador +549...*`, m)

  try {
    const groupInfo = await conn.groupMetadata(m.chat)
    const member = groupInfo.participants?.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .some((identity) => String(identity || '').replace(/:\d+(?=@)/, '').toLowerCase() === target.jid.replace(/:\d+(?=@)/, '').toLowerCase()))
    if (member?.admin) return conn.reply(m.chat, 'Esa persona ya es admin real del grupo.', m)
    await conn.groupParticipantsUpdate(m.chat, [target.jid], 'promote')
    return conn.reply(m.chat, `✅ @${target.jid.split('@')[0]} fue promovido a *admin real de WhatsApp*.`, m, { mentions: [target.jid] })
  } catch (error) {
    return conn.reply(m.chat, `No se pudo promover como admin real. Revisa que el bot sea admin del grupo.
> ${error.message}`, m)
  }
}

handler.help = ['promote @usuario', 'promote +549... (admin real)', 'promote rol [ayudante|moderador|supervisor|coordinador] @usuario', 'list rol [nombre]']
handler.tags = ['grupo']
handler.command = ['promote', 'promover', 'list']
handler.group = true

export default handler
