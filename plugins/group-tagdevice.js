import { mentionText, participantMentionJid, observedParticipantDevicePlatform } from '../lib/group-mentions.js'

const normalize = (value) => String(value || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const isLid = (value) => /@(?:hosted\.)?lid$/i.test(String(value || ''))

const handler = async (m, { conn, text, participants, groupMetadata, command }) => {
  const action = String(command || '').toLowerCase()
  const platform = action === 'tagios' ? 'ios' : 'android'
  const groupMembers = participants?.length ? participants : groupMetadata?.participants || []
  if (!groupMembers.length) return conn.reply(m.chat, 'No pude obtener la lista de participantes del grupo.', m)

  const rawText = String(text || '').trim()
  const simpleMode = /^simple(?:\s|$)/i.test(rawText)
  const note = simpleMode ? rawText.replace(/^simple\s*/i, '').trim() : rawText
  const selected = [...new Map(groupMembers
    .filter((member) => observedParticipantDevicePlatform(member) === platform)
    .map((member) => participantMentionJid(member, groupMetadata?.addressingMode))
    .filter(Boolean)
    .map((jid) => [normalize(jid), jid])).values()]

  const label = platform === 'ios' ? 'iPhone/iOS' : 'Android'
  if (!selected.length) {
    return conn.reply(m.chat, `No hay integrantes con dispositivo ${label} detectado.`, m)
  }

  if (simpleMode) {
    const users = global.db?.data?.users || {}
    const rows = []
    for (const [index, jid] of selected.entries()) {
      const member = groupMembers.find((entry) => [entry?.phoneNumber, entry?.pn, entry?.jid, entry?.id, entry?.lid]
        .some((value) => normalize(value) === normalize(jid))) || {}
      const lid = [member.lid, member.id, member.jid, jid].find(isLid)
      const resolvedJid = lid
        ? global.lidResolver?.getUserInfo?.(String(lid).split('@')[0])?.jid
        : null
      const aliases = [member.phoneNumber, member.pn, member.jid, member.id, member.lid, jid, resolvedJid]
        .filter(Boolean).map(normalize)
      const user = Object.entries(users).find(([key]) => aliases.includes(normalize(key)))?.[1]

      let name = [member.notify, member.name, member.verifiedName, member.shortName, user?.name]
        .find((value) => typeof value === 'string' && value.trim())?.trim()
      if (!name) {
        try { name = await conn.getName(resolvedJid || jid) } catch {}
      }
      name = String(name || '').replace(/^@+/, '').trim()

      const identities = [member.phoneNumber, member.pn, member.jid, member.id, resolvedJid, jid]
      let number = ''
      for (const identity of identities) {
        const value = String(identity || '').replace(/:\d+(?=@)/, '')
        const match = value.match(/^\+?(\d{5,20})(?:@s\.whatsapp\.net)?$/i)
        if (match) {
          number = match[1]
          break
        }
      }
      if (!name) name = number ? `Usuario ${number}` : `Usuario ${index + 1}`
      rows.push(`${index + 1}. ${name}${number ? ` (+${number})` : ''}`)
    }

    return conn.sendMessage(m.chat, {
      text: [`📱 *${label} del grupo (${selected.length})*`, note, rows.join('\n')].filter(Boolean).join('\n\n'),
    }, { quoted: m })
  }

  return conn.sendMessage(m.chat, {
    text: [`📱 *${label} del grupo (${selected.length})*`, note, selected.map((jid, index) => `${index + 1}. ${mentionText(jid)}`).join('\n')].filter(Boolean).join('\n\n'),
    mentions: selected,
  }, { quoted: m })
}

handler.help = ['tagios [simple] [mensaje]', 'tagoid [simple] [mensaje]']
handler.tags = ['group']
handler.command = ['tagios', 'tagoid', 'tagiod', 'tagandroid']
handler.group = true

export default handler
