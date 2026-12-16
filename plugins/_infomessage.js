const participantListenerKey = Symbol.for('joa-king.group-alerts.participants')
const groupListenerKey = Symbol.for('joa-king.group-alerts.groups')
const joinRequestListenerKey = Symbol.for('joa-king.group-alerts.requests')
const recentAlertsKey = Symbol.for('joa-king.group-alerts.recent')

const normalizeJid = (conn, value) => {
  const jid = String(value || '').trim()
  if (!jid) return ''
  const normalized = jid.includes('@') ? jid : `${jid}@s.whatsapp.net`
  return conn.decodeJid?.(normalized) || normalized
}

const alertSettings = (conn, groupId) => {
  const chats = global.db?.data?.chats || {}
  const botJid = String(conn.user?.jid || conn.user?.id || '')
  return chats[`${botJid}::${groupId}`] || chats[groupId] || {}
}

const enabled = (conn, groupId) => alertSettings(conn, groupId).detect !== false
const mention = (jid) => `@${String(jid || '').split('@')[0]}`

const getActor = (conn, update) => normalizeJid(conn, update?.authorPn || update?.author)
const getAffected = (conn, participants = []) => participants
  .map((participant) => normalizeJid(conn, participant?.phoneNumber || participant?.pn || participant?.id || participant?.jid || participant?.lid || participant))
  .filter(Boolean)

const sendAlert = async (conn, groupId, text, mentions = []) => {
  const uniqueMentions = [...new Set(mentions.filter(Boolean))]
  await conn.sendMessage(groupId, { text, mentions: uniqueMentions }, { quoted: null })
}

const withDuplicateGuard = (conn, key, operation) => {
  if (!(conn[recentAlertsKey] instanceof Map)) conn[recentAlertsKey] = new Map()
  const recent = conn[recentAlertsKey]
  const now = Date.now()
  for (const [value, timestamp] of recent) if (now - timestamp > 2500) recent.delete(value)
  if (recent.has(key)) return
  recent.set(key, now)
  if (recent.size > 150) recent.delete(recent.keys().next().value)
  return operation()
}

const processParticipantUpdate = async (conn, update) => {
  const groupId = String(update?.id || '')
  if (!groupId.endsWith('@g.us') || !enabled(conn, groupId)) return
  const affected = getAffected(conn, update.participants)
    .filter((jid) => normalizeJid(conn, conn.user?.jid || conn.user?.id) !== jid)
  if (!affected.length) return

  const actor = getActor(conn, update)
  const action = String(update.action || '').toLowerCase()
  const lines = affected.map((jid) => {
    if (action === 'add') return actor
      ? `👋 ${mention(jid)} fue añadido/a al grupo por ${mention(actor)}.`
      : `🔗 ${mention(jid)} se unió al grupo mediante un enlace de invitación.`
    if (action === 'remove') {
      const selfLeft = !actor || String(actor).replace(/:\d+(?=@)/, '').toLowerCase() === String(jid).replace(/:\d+(?=@)/, '').toLowerCase()
      return selfLeft ? `👋 ${mention(jid)} salió del grupo.` : `👋 ${mention(jid)} fue expulsado/a por ${mention(actor)}.`
    }
    if (action === 'promote') return `🎉 ${actor ? mention(actor) : 'Un administrador'} ascendió a ${mention(jid)} a administrador.`
    if (action === 'demote') return `⬇️ ${actor ? mention(actor) : 'Un administrador'} quitó el rol de administrador a ${mention(jid)}.`
    if (action === 'modify') return `ℹ️ ${actor ? mention(actor) : 'Un administrador'} actualizó el número de ${mention(jid)}.`
    return ''
  }).filter(Boolean)
  if (!lines.length) return

  const key = `participants:${groupId}:${action}:${affected.join(',')}:${actor}`
  return withDuplicateGuard(conn, key, async () => {
    console.log(`[GROUP-ALERT] action=${action} group=${groupId} affected=${affected.join(',')} actor=${actor || 'unknown'}`)
    await sendAlert(conn, groupId, lines.join('\n'), [...affected, actor])
  })
}

const processJoinRequest = async (conn, update) => {
  const groupId = String(update?.id || '')
  if (!groupId.endsWith('@g.us') || !enabled(conn, groupId)) return
  const participant = normalizeJid(conn, update.participantPn || update.participant)
  const actor = getActor(conn, update)
  if (!participant) return
  const action = String(update.action || 'created')
  const text = action === 'created'
    ? `📨 ${mention(participant)} pidió unirse al grupo.`
    : `📨 La solicitud de ${mention(participant)} fue ${action === 'revoked' ? 'retirada' : 'rechazada'}.`
  await sendAlert(conn, groupId, text, [participant, actor])
}

const handler = () => {}
handler.before = async function (m) {
  if (m?.messageStubType && process.env.DEBUG_WA_STUBS === 'true') {
    const { WAMessageStubType } = await import('@whiskeysockets/baileys')
    console.log(`[WA-STUB] type=${WAMessageStubType[m.messageStubType] || m.messageStubType} chat=${m.chat || m.key?.remoteJid} actor=${m.sender || m.key?.participant || 'unknown'} params=${JSON.stringify(m.messageStubParameters || [])}`)
  }
}

handler.init = (conn) => {
  if (typeof conn?.ev?.on !== 'function') return
  if (conn[participantListenerKey]) conn.ev.off('group-participants.update', conn[participantListenerKey])
  if (conn[groupListenerKey]) {
    conn.ev.off('groups.update', conn[groupListenerKey])
    delete conn[groupListenerKey]
  }
  if (conn[joinRequestListenerKey]) conn.ev.off('group.join-request', conn[joinRequestListenerKey])

  conn[participantListenerKey] = (update) => processParticipantUpdate(conn, update).catch((error) => {
    console.error('[GROUP-ALERT] No se pudo procesar el cambio de miembros:', error?.stack || error)
  })
  conn[joinRequestListenerKey] = (update) => processJoinRequest(conn, update).catch((error) => {
    console.error('[GROUP-ALERT] No se pudo procesar la solicitud de ingreso:', error?.stack || error)
  })

  conn.ev.on('group-participants.update', conn[participantListenerKey])
  conn.ev.on('group.join-request', conn[joinRequestListenerKey])
}

handler.help = ['on alertas', 'off alertas']
handler.tags = ['groups']
handler.command = []

export default handler
