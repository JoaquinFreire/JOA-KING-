import {
  addAdditionalOwner,
  clearAdditionalOwners,
  parseHhMm,
  getPrimaryOwnerNumber,
  removeAdditionalOwner,
} from '../lib/owner-management.js'

const getPhoneNumber = (value) => {
  const candidate = String(value || '').trim()
  if (candidate.includes('@') && !candidate.endsWith('@s.whatsapp.net')) return ''
  const number = candidate.replace(/:\d+(?=@)/, '').replace(/\D/g, '')
  return /^\d{8,15}$/.test(number) ? number : ''
}

const getTargetNumber = async (m, mentions, text, participants) => {
  const target = mentions[0] || text.replace(/^@/, '') || await m.quoted?.sender
  if (!target) return ''
  const directNumber = getPhoneNumber(target)
  if (directNumber) return directNumber

  const normalizedTarget = String(target || '').trim().toLowerCase()
  const participant = participants.find((entry) =>
    [entry.id, entry.jid, entry.lid].some((value) => String(value || '').trim().toLowerCase() === normalizedTarget)
  )
  const participantNumber = getPhoneNumber(participant?.phoneNumber) ||
    getPhoneNumber(participant?.jid) ||
    getPhoneNumber(participant?.id)
  if (participantNumber) return participantNumber

  try {
    const resolved = await global.lidResolver?.resolveLid?.(target, m.chat, 2)
    const resolvedNumber = getPhoneNumber(resolved)
    if (resolvedNumber) return resolvedNumber
  } catch (error) {
    console.warn(`[OWNERS] No se pudo resolver el número de ${target}:`, error?.message || error)
  }
  return ''
}

const handler = async (m, { conn, text, command, usedPrefix, isPrimaryOwner, participants = [] }) => {
  if (!isPrimaryOwner) {
    return conn.reply(m.chat, 'Solo el owner principal puede agregar o quitar owners.', m)
  }
  const input = String(text || '').trim()
  try {
    if (command === 'delowner' && /^all$/i.test(input)) {
      const count = await clearAdditionalOwners()
      return conn.reply(m.chat, `✅ Se quitaron ${count} owners adicionales. El owner principal conserva sus permisos.`, m)
    }
    const time = input.match(/(?:^|\s)(\d{1,2}:\d{2})$/)?.[1]
    const duration = time && parseHhMm(time)
    const numberText = time ? input.slice(0, -time.length).trim() : input
    if (numberText.includes(':') || (time && (!duration || command !== 'addowner'))) {
      return conn.reply(m.chat, 'Duración inválida. Usá HH:MM, por ejemplo 1:00 o 00:30.', m)
    }
    const mentions = await m.mentionedJid || []
    if (numberText && !/^@?\+?[\d ().-]+$/.test(numberText) && !mentions.length) {
      return conn.reply(m.chat, 'Indicá un número con código de país o mencioná a una persona.', m)
    }
    const targetNumber = await getTargetNumber(m, mentions, numberText, participants)
    if (!targetNumber) {
      return conn.reply(m.chat, `Mencioná a alguien, citá su mensaje o usá ${usedPrefix}${command} con su número y código de país.`, m)
    }
    if (command === 'addowner') {
      await addAdditionalOwner(targetNumber, duration ? Date.now() + duration : null)
      return conn.reply(
        m.chat,
        `✅ @${targetNumber} ahora es owner. Duración: ${time ? time + ' (horas:minutos)' : 'permanente'}.`,
        m,
        { mentions: [`${targetNumber}@s.whatsapp.net`] }
      )
    }

    if (targetNumber === getPrimaryOwnerNumber()) {
      return conn.reply(m.chat, 'El owner principal no se puede quitar.', m)
    }
    const result = await removeAdditionalOwner(targetNumber)
    return conn.reply(
      m.chat,
      result.removed ? `✅ Se quitó a @${targetNumber} de los owners.` : `@${targetNumber} no era owner agregado.`,
      m,
      { mentions: [`${targetNumber}@s.whatsapp.net`] }
    )
  } catch (error) {
    console.error(`[OWNERS] No se pudo ejecutar ${command}:`, error?.stack || error)
    return conn.reply(m.chat, `No se pudo actualizar la lista de owners.\n> ${error.message}`, m)
  }
}

handler.help = ['addowner @usuario o número [HH:MM]', 'delowner @usuario o número', 'delowner all']
handler.tags = ['owner']
handler.command = ['addowner', 'delowner']

export default handler
