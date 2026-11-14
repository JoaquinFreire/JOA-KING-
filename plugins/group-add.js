import moment from 'moment-timezone'

const parseNumber = (text) => String(text || '').trim().replace(/^user\s+/i, '').replace(/\s+/g, '').replace(/^\+/, '')
const isSuccessfulAdd = (result) => Array.isArray(result) && result.some((entry) => Number(entry?.status) === 200 || entry?.status === '200')

const sendInvite = async ({ conn, m, number, usedPrefix, legacy = false, notify = true }) => {
  const link = `https://chat.whatsapp.com/${await conn.groupInviteCode(m.chat)}`
  const tag = m.sender ? `@${m.sender.split('@')[0]}` : 'Usuario'
  const chatLabel = await Promise.resolve(conn.getName(m.chat)).catch(() => 'Grupo') || 'Grupo'
  const horario = moment.tz('America/Argentina/Buenos_Aires').format('DD/MM/YYYY hh:mm:ss A')
  const invite = `Invitación a un grupo\n\nUsuario: ${tag}\nGrupo: ${chatLabel}\nFecha: ${horario}\nEnlace: ${link}`
  await conn.sendMessage(`${number}@s.whatsapp.net`, { text: invite, mentions: [m.sender].filter(Boolean) })
  if (!notify) return
  return m.reply(legacy
    ? `Te envié el enlace de invitación a +${number}. Para invitar explícitamente, usa *${usedPrefix}addinv +${number}*.`
    : `Le envié el enlace de invitación a +${number}.`)
}

const handler = async (m, { conn, text, usedPrefix, command, isAdmin, isOwner, isROwner, hasRoleCapability, hasRoleCommandAccess, isRoleCommandOpen }) => {
  const input = String(text || '').trim()
  if (/^(?:cmd|botamigo)(?:\s|$)/i.test(input)) return
  if (/^rol(?:\s|$)/i.test(input)) return
  if (!input) return conn.reply(m.chat, `Usa *${usedPrefix}add +549...* para agregar directamente. Si WhatsApp no lo permite, le enviaré una invitación.
> Usa *${usedPrefix}addinv +549...* para enviar solo el enlace.`, m)

  const legacyInvite = /^user\s+/i.test(input)
  const number = parseNumber(input)
  if (!/^\d{8,15}$/.test(number)) {
    return conn.reply(m.chat, `Ingresa un número válido con código de país, con o sin +.
> Agregar: *${usedPrefix}add +549...*
> Invitar: *${usedPrefix}addinv +549...*`, m)
  }

  if (command === 'addinv' || legacyInvite) {
    try {
      return await sendInvite({ conn, m, number, usedPrefix, legacy: legacyInvite })
    } catch (error) {
      return conn.reply(m.chat, `No pude enviar la invitación. Revisa que el bot pueda obtener el enlace y enviar mensajes privados.
> ${error.message}`, m)
    }
  }

  if (!isAdmin && !isOwner && !isROwner && !hasRoleCapability?.('group_settings') && !hasRoleCommandAccess?.(command) && !isRoleCommandOpen?.(command)) {
    return conn.reply(m.chat, 'Solo un admin real, un Coordinador o un owner puede agregar directamente a alguien. Puedes usar %addinv para enviar una invitación.', m)
  }

  const target = `${number}@s.whatsapp.net`
  try {
    const result = await conn.groupParticipantsUpdate(m.chat, [target], 'add')
    if (isSuccessfulAdd(result)) return conn.reply(m.chat, `✅ +${number} fue agregado directamente al grupo.`, m)
    await sendInvite({ conn, m, number, usedPrefix, notify: false })
    return conn.reply(m.chat, `WhatsApp no permitió agregar directamente a +${number}; le envié una invitación para que pueda entrar.`, m)
  } catch (error) {
    try {
      await sendInvite({ conn, m, number, usedPrefix, notify: false })
      return conn.reply(m.chat, `WhatsApp no permitió agregar directamente a +${number}; le envié una invitación para que pueda entrar.`, m)
    } catch (inviteError) {
      return conn.reply(m.chat, `No pude agregar a +${number} ni enviarle una invitación.
> Agregar: ${error.message}
> Invitar: ${inviteError.message}`, m)
    }
  }
}

handler.help = ['add +549... (agrega; si no se puede, invita)', 'addinv +549... (envía invitación)']
handler.tags = ['group']
handler.command = ['add', 'agregar', 'añadir', 'addinv']
handler.group = true
handler.botAdmin = true
handler.before = (m, { match }) => {
  const prefix = match?.[0]?.[0]
  if (!prefix || typeof m.text !== 'string') return false
  const input = m.text.slice(prefix.length).trim()
  return /^add\s+(?:cmd|chiste|piropo|impostor|impostorc|tv|botamigo)(?:\s|$)/i.test(input)
}

export default handler
