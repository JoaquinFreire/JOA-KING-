import { mentionText, participantMentionJid, registeredParticipantGender } from '../lib/group-mentions.js'

const handler = async (m, { conn, text, participants, groupMetadata, command, usedPrefix }) => {
  const gender = command === 'tagmujeres' ? 'mujer' : 'hombre'
  const groupMembers = participants?.length ? participants : groupMetadata?.participants || []
  if (!groupMembers.length) return conn.reply(m.chat, 'No pude obtener la lista de participantes del grupo.', m)

  const mentions = [...new Set(groupMembers
    .filter(member => registeredParticipantGender(member) === gender)
    .map(member => participantMentionJid(member, groupMetadata?.addressingMode))
    .filter(Boolean))]

  if (!mentions.length) {
    return conn.reply(m.chat, `No hay integrantes registrados como *${gender}*. Cada persona puede usar *${usedPrefix}misexo ${gender}*.`, m)
  }

  const title = gender === 'mujer' ? 'Mujeres' : 'Hombres'
  const message = [`✦ *${title} del grupo (${mentions.length})*`, text?.trim(), mentions.map(mentionText).join(' ')]
  return conn.sendMessage(m.chat, { text: message.filter(Boolean).join('\n\n'), mentions }, { quoted: m })
}

handler.help = ['tagmujeres [mensaje]', 'taghombres [mensaje]']
handler.tags = ['group']
handler.command = ['tagmujeres', 'taghombres']
handler.group = true

export default handler
