import { getParticipantIds, mentionText, participantMentionJid } from '../lib/group-mentions.js'

const FIRST_RESULT_WAIT_MS = 2_000
const MAX_RECEIPT_WAIT_MS = 60_000
const EDIT_DEBOUNCE_MS = 250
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

const createResolver = (participantLookup) => (jid) => {
  const normalized = normalizeJid(jid)
  if (participantLookup.has(normalized)) return participantLookup.get(normalized)
  if (normalized.endsWith('@lid')) {
    const pnJid = global.lidResolver?.getUserInfo?.(normalized.split('@')[0])?.jid
    if (pnJid && participantLookup.has(normalizeJid(pnJid))) return participantLookup.get(normalizeJid(pnJid))
  }
  return isUserJid(jid) ? jid : null
}

const renderReaders = ({ readers, requesterJid, resolveMentionJid, finished }) => {
  const entries = new Map()
  if (requesterJid) entries.set(normalizeJid(requesterJid), { jid: requesterJid, note: 'pidio la consulta' })
  for (const jid of readers.values()) {
    const mentionJid = resolveMentionJid(jid)
    if (mentionJid && !entries.has(normalizeJid(mentionJid))) {
      entries.set(normalizeJid(mentionJid), { jid: mentionJid, note: '' })
    }
  }

  const list = [...entries.values()]
  const title = finished ? 'Consulta cerrada' : 'Recibos de lectura'
  const count = readers.size
  const rows = list.map(({ jid, note }, index) => `${index + 1}. ${mentionText(jid)}${note ? ` (${note})` : ''}`)
  if (!count) rows.push('Todavia no llego ningun recibo de lectura.')
  return {
    text: `\u{1F4D6} *${title} (${count})*\n\n${rows.join('\n')}`,
    mentions: list.map(({ jid }) => jid),
  }
}

const handler = async (m, { conn, participants = [], groupMetadata }) => {
  const groupId = m.chat
  const metadata = groupMetadata || conn.chats?.[groupId]?.metadata || {}
  const groupParticipants = participants.length ? participants : metadata.participants || []
  const addressingMode = metadata.addressingMode
  const participantLookup = makeParticipantLookup(groupParticipants, addressingMode)
  const resolveMentionJid = createResolver(participantLookup)
  const senderAliases = [m.sender, m.key?.participant, m.key?.senderPn].filter(Boolean)
  const requesterJid = senderAliases.map(resolveMentionJid).find(Boolean) || null
  const readers = new Map()
  const pendingReceipts = []
  let messageKey
  let closed = false
  let editTimer
  let firstResultTimer
  let expiryTimer
  let hasEdited

  const editMessage = async () => {
    if (!messageKey) return
    try {
      const content = renderReaders({ readers, requesterJid, resolveMentionJid, finished: closed })
      await conn.sendMessage(groupId, { text: content.text, mentions: content.mentions, edit: messageKey })
      hasEdited = true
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
      if (closed || key?.remoteJid !== groupId || key?.id !== messageKey.id) continue
      if (!(Number(receipt?.readTimestamp) > 0) || !isUserJid(receipt?.userJid)) continue

      const reader = resolveMentionJid(receipt.userJid)
      if (!reader) continue
      const botAliases = [conn.user?.jid, conn.user?.lid].filter(Boolean).map(normalizeJid)
      if (botAliases.includes(normalizeJid(reader))) continue
      readers.set(normalizeJid(reader), reader)
      scheduleEdit()
    }
  }

  conn.ev.on('message-receipt.update', handleReceipt)
  try {
    const sent = await conn.sendMessage(groupId, {
      text: '\u{1F4D6} Consulta de lecturas iniciada. El mensaje se actualiza en unos segundos y cuando lleguen recibos.',
    }, { quoted: m })
    messageKey = sent?.key
    if (!messageKey?.id) throw new Error('WhatsApp no devolvio el ID del mensaje de consulta.')

    if (pendingReceipts.length) handleReceipt(pendingReceipts.splice(0))

    firstResultTimer = setTimeout(() => { if (!hasEdited) void editMessage() }, FIRST_RESULT_WAIT_MS)
    firstResultTimer.unref?.()
    expiryTimer = setTimeout(() => {
      closed = true
      if (editTimer) clearTimeout(editTimer)
      if (firstResultTimer) clearTimeout(firstResultTimer)
      void editMessage().finally(() => conn.ev.off('message-receipt.update', handleReceipt))
    }, MAX_RECEIPT_WAIT_MS)
    expiryTimer.unref?.()
    return sent
  } catch (error) {
    closed = true
    if (editTimer) clearTimeout(editTimer)
    if (firstResultTimer) clearTimeout(firstResultTimer)
    if (expiryTimer) clearTimeout(expiryTimer)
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
