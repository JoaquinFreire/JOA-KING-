import { mentionText, participantMentionJid, observedParticipantDevicePlatform } from '../lib/group-mentions.js'

const handler = async (m, { conn, text, participants, groupMetadata, command }) => {
  const action = String(command || '').toLowerCase()
  const platform = action === 'tagios' ? 'ios' : 'android'
  const groupMembers = participants?.length ? participants : groupMetadata?.participants || []
  if (!groupMembers.length) return conn.reply(m.chat, 'No pude obtener la lista de participantes del grupo.', m)

  const mentions = [...new Set(groupMembers
    .filter((member) => {
      const observed = observedParticipantDevicePlatform(member)
      return platform === 'ios' ? observed === 'ios' || !observed : observed === 'android'
    })
    .map((member) => participantMentionJid(member, groupMetadata?.addressingMode))
    .filter(Boolean))]

  if (!mentions.length) {
    const label = platform === 'ios' ? 'iPhone/iOS' : 'Android'
    return conn.reply(m.chat, `No hay integrantes para mencionar como *${label}*. Baileys clasifica iPhone y Android a partir del ID de los mensajes recibidos; los no identificados se presumen iPhone.`, m)
  }

  const label = platform === 'ios' ? 'iPhone/iOS' : 'Android'
  const note = String(text || '').trim()
  return conn.sendMessage(m.chat, {
    text: [`📱 *${label} del grupo (${mentions.length})*`, note, mentions.map(mentionText).join(' ')].filter(Boolean).join('\n\n'),
    mentions,
  }, { quoted: m })
}

handler.help = ['tagios [mensaje]', 'tagoid [mensaje]']
handler.tags = ['group']
handler.command = ['tagios', 'tagoid', 'tagiod', 'tagandroid']
handler.group = true

export default handler
