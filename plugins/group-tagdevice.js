import { mentionText, participantMentionJid, observedParticipantDevicePlatform } from '../lib/group-mentions.js'

const handler = async (m, { conn, text, participants, groupMetadata, command }) => {
  const action = String(command || '').toLowerCase()
  const platform = action === 'tagios' ? 'ios' : 'android'
  const groupMembers = participants?.length ? participants : groupMetadata?.participants || []
  if (!groupMembers.length) return conn.reply(m.chat, 'No pude obtener la lista de participantes del grupo.', m)

  const mentions = [...new Set(groupMembers
    .filter((member) => observedParticipantDevicePlatform(member) === platform)
    .map((member) => participantMentionJid(member, groupMetadata?.addressingMode))
    .filter(Boolean))]

  const label = platform === 'ios' ? 'iPhone/iOS' : 'Android'
  if (!mentions.length) {
    return conn.reply(m.chat, `No hay integrantes con dispositivo ${label} detectado.`, m)
  }

  const note = String(text || '').trim()
  return conn.sendMessage(m.chat, {
    text: [`📱 *${label} del grupo (${mentions.length})*`, note, mentions.map((jid, index) => `${index + 1}. ${mentionText(jid)}`).join('\n')].filter(Boolean).join('\n\n'),
    mentions,
  }, { quoted: m })
}

handler.help = ['tagios [mensaje]', 'tagoid [mensaje]']
handler.tags = ['group']
handler.command = ['tagios', 'tagoid', 'tagiod', 'tagandroid']
handler.group = true

export default handler
