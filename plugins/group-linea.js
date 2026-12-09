import { getParticipantIds, mentionText, participantMentionJid } from '../lib/group-mentions.js'

const MAX_RECEIPT_WAIT_MS = 120_000
const EDIT_DEBOUNCE_MS = 500
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const isUserJid = (jid) => typeof jid === 'string' && /^.+@(?:s\.whatsapp\.net|lid)$/.test(jid)

const makeParticipantLookup = (participants, addressingMode) => {
  const lookup = new Map()
  for (const participant of participants) {
    const mentionJid = participantMentionJid(participant, addressingMode)
    if (!mentionJid) continue
    for (const alias of getParticipantIds(participant)) lookup.set(normalizeJid(alias), mentionJid)
  }
  return lookup
}

const renderReaders = ({ chat, readers, participants, participantLookup, addressingMode, finished }) => {
  const ordered = []
  const seen = new Set()
  for (const participant of participants) {
    const mentionJid = participantMentionJid(participant, addressingMode)
    if (mentionJid && readers.has(normalizeJid(mentionJid)) && !seen.has(normalizeJid(mentionJid))) {
      seen.add(normalizeJid(mentionJid))
      ordered.push(mentionJid)
    }
  }
  for (const jid of readers.values()) {
    const mentionJid = participantLookup.get(normalizeJid(jid)) || jid
    if (isUserJid(mentionJid) && !seen.has(normalizeJid(mentionJid))) {
      seen.add(normalizeJid(mentionJid))
      ordered.push(mentionJid)
    }
  }

  const title = finished ? 'Lecturas registradas' : 'Leyeron este mensaje'
  const text = ordered.length
    ? `📖 *${title} (${ordered.length})*\n\n${ordered.map((jid, index) => `${index + 1}. ${mentionText(jid)}`).join('\n')}`
    : 'Aun no llego ningun recibo de lectura.'
  return { chat, text, mentions: ordered }
}

const handler = async (m, { conn, participants = [], groupMetadata }) => {
  const groupId = m.chat
  const groupParticipants = participants.length ? participants : groupMetadata?.participants || conn.chats?.[groupId]?.metadata?.participants || []
  const participantLookup = makeParticipantLookup(groupParticipants, groupMetadata?.addressingMode || conn.chats?.[groupId]?.metadata?.addressingMode)
  const addressingMode = groupMetadata?.addressingMode || conn.chats?.[groupId]?.metadata?.addressingMode
  const readers = new Map()
  const pendingReceipts = []
  let messageKey
  let closed = false
  let editTimer
  let expiryTimer

  const renderArgs = () => ({
    chat: groupId,
    readers,
    participants: groupParticipants,
    participantLookup,
    addressingMode,
    finished: closed,
  })
  const editMessage = async () => {
    if (!messageKey) return
    try {
      const content = renderReaders(renderArgs())
      await conn.sendMessage(groupId, { text: content.text, mentions: content.mentions, edit: messageKey })
    } catch (error) {
      console.error('[LINEA] No se pudo actualizar el resultado:', error?.stack || error)
    }
  }
  const scheduleEdit = () => {
    if (editTimer) clearTimeout(editTimer)
    editTimer = setTimeout(() => { void editMessage() }, EDIT_DEBOUNCE_MS)
    editTimer.unref?.()
  }
  const handleReceipt = (updates = []) => {
    for (const { key, receipt } of updates) {
      if (!messageKey) {
        pendingReceipts.push({ key, receipt })
        if (pendingReceipts.length > 100) pendingReceipts.shift()
        continue
      }
      if (closed || key?.remoteJid !== groupId || key?.id !== messageKey.id || key?.fromMe !== true) continue
      if (!(Number(receipt?.readTimestamp) > 0) || !isUserJid(receipt?.userJid)) continue

      const reader = participantLookup.get(normalizeJid(receipt.userJid)) || receipt.userJid
      const botAliases = [conn.user?.jid, conn.user?.lid].filter(Boolean).map(normalizeJid)
      if (botAliases.includes(normalizeJid(reader))) continue
      readers.set(normalizeJid(reader), reader)
      scheduleEdit()
    }
  }

  conn.ev.on('message-receipt.update', handleReceipt)
  try {
    const sent = await conn.sendMessage(groupId, {
      text: '📖 Consultando quien leyo este mensaje. El resultado se actualiza con los recibos de lectura.',
    }, { quoted: m })
    messageKey = sent?.key
    if (!messageKey?.id) throw new Error('WhatsApp no devolvio el ID del mensaje de consulta.')

    if (pendingReceipts.length) {
      const earlyReceipts = pendingReceipts.splice(0)
      handleReceipt(earlyReceipts)
    }

    expiryTimer = setTimeout(() => {
      closed = true
      if (editTimer) clearTimeout(editTimer)
      void editMessage().finally(() => conn.ev.off('message-receipt.update', handleReceipt))
    }, MAX_RECEIPT_WAIT_MS)
    expiryTimer.unref?.()
    return sent
  } catch (error) {
    closed = true
    if (editTimer) clearTimeout(editTimer)
    conn.ev.off('message-receipt.update', handleReceipt)
    console.error('[LINEA] No se pudo iniciar la consulta de lecturas:', error?.stack || error)
    return conn.reply(groupId, `No pude publicar la consulta de lecturas.\n> ${String(error?.message || error).slice(0, 300)}`, m)
  }
}

handler.help = ['linea']
handler.tags = ['group']
handler.command = ['linea']
handler.group = true

export default handler
