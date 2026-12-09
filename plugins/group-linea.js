import { mentionText, participantMentionJid } from '../lib/group-mentions.js'

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const getParticipantJid = (participant, addressingMode) => participantMentionJid(participant, addressingMode)
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()

const handler = async (m, { conn, args = [], usedPrefix, groupMetadata }) => {
  const groupId = args?.[0]?.match(/\d+-\d+@g\.us/)?.[0] || m.chat
  const metadata = groupMetadata || conn.chats?.[groupId]?.metadata || await conn.groupMetadata(groupId).catch(() => null)
  const participants = metadata?.participants || []
  if (!participants.length) return conn.reply(m.chat, 'No pude obtener los integrantes del grupo.', m)

  const announced = await conn.sendMessage(m.chat, { text: '\u{1F50E} Consultando la presencia que informa WhatsApp...' }, { quoted: m })
  const presences = new Map()
  const listener = ({ id, presences: update = {} }) => {
    if (id !== groupId) return
    for (const [jid, value] of Object.entries(update)) presences.set(normalizeJid(jid), value?.lastKnownPresence || 'unknown')
  }

  try {
    conn.ev.on('presence.update', listener)
    await conn.presenceSubscribe(groupId)
    await wait(3000)
    const online = participants
      .map((participant) => ({ jid: getParticipantJid(participant, metadata?.addressingMode), participant }))
      .filter(({ jid, participant }) => {
        if (!jid) return false
        const aliases = [participant.id, participant.jid, participant.lid, participant.phoneNumber].filter(Boolean)
        const state = aliases.map(normalizeJid).map((alias) => presences.get(alias)).find(Boolean)
        return ['available', 'composing', 'recording'].includes(state)
      })
    const body = online.length
      ? `\u{1F7E2} *En linea segun WhatsApp (${online.length})*\n\n${online.map(({ jid }, i) => `${i + 1}. ${mentionText(jid)}`).join('\n')}`
      : 'No recibi estados de presencia en linea para los integrantes del grupo. WhatsApp puede ocultarlos por privacidad o no enviar una actualizacion en este momento.'
    return await conn.sendMessage(m.chat, { text: body, mentions: online.map(({ jid }) => jid), edit: announced.key })
  } catch (error) {
    console.error('[LINEA] No pude consultar la presencia:', error?.stack || error)
    return conn.sendMessage(m.chat, { text: `No pude consultar la presencia del grupo.\n> ${String(error?.message || error).slice(0, 300)}`, edit: announced.key })
  } finally {
    conn.ev.off('presence.update', listener)
  }
}

handler.help = ['linea']
handler.tags = ['group']
handler.command = ['linea']
handler.group = true

export default handler
