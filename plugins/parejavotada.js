import { createHash, randomBytes } from 'node:crypto'
import fetch from 'node-fetch'
import sharp from 'sharp'
import { decryptPollVote, jidNormalizedUser } from '@whiskeysockets/baileys'
import { getKeyAuthor } from '@whiskeysockets/baileys/lib/Utils/generics.js'

const PAIR_VOTE_DURATION_MS = 60 * 60 * 1000
const PAIR_COMMAND_COOLDOWN_MS = 12 * 60 * 60 * 1000
const MAX_PAIRS = 12
const timerKey = Symbol.for('joa-king.parejavotada.timers')

const getTimers = () => {
  if (!(global[timerKey] instanceof Map)) global[timerKey] = new Map()
  return global[timerKey]
}

const botId = (conn) => String(conn?.user?.jid || conn?.user?.id || '')

const getTimerId = (conn, chatId) => `${botId(conn)}::${chatId}`

const formatDuration = (durationMs) => {
  const minutes = Math.ceil(durationMs / 60000)
  if (minutes < 1) return `${Math.ceil(durationMs / 1000)} ${durationMs < 2000 ? 'segundo' : 'segundos'}`
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`
  const hours = Math.floor(minutes / 60)
  const remainingMinutes = minutes % 60
  const hourText = `${hours} ${hours === 1 ? 'hora' : 'horas'}`
  return remainingMinutes ? `${hourText} y ${remainingMinutes} ${remainingMinutes === 1 ? 'minuto' : 'minutos'}` : hourText
}

const digitsFrom = (value) => {
  const digits = String(value || '').replace(/\D/g, '')
  return digits ? `+${digits.slice(-15)}` : ''
}

const getParticipantIds = (participant) => [
  participant?.phoneNumber,
  participant?.jid,
  participant?.id,
  participant?.lid,
].filter((value) => typeof value === 'string' && value)

const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const isDisplayName = (value) => typeof value === 'string' &&
  value.trim() &&
  !/^\+?[\d\s().-]+$/.test(value.trim())

const resolveGender = (participant) => {
  for (const id of getParticipantIds(participant)) {
    const keys = [id]
    if (/^\d+$/.test(id)) keys.push(`${id}@s.whatsapp.net`)
    for (const key of keys) {
      const gender = String(global.db.data.users[key]?.genre || '').toLowerCase()
      if (gender === 'hombre' || gender === 'mujer') return gender
    }
  }
  return ''
}

const randomize = (items) => {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index--) {
    const swap = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[swap]] = [result[swap], result[index]]
  }
  return result
}

const displayName = async (conn, participant) => {
  const identities = getParticipantIds(participant)
  const identitySet = new Set(identities.map(normalizeJid))
  const user = identities
    .map((id) => global.db.data.users[id] || global.db.data.users[normalizeJid(id)])
    .find((entry) => isDisplayName(entry?.name))
  let name = [
    participant.notify,
    participant.name,
    participant.pushName,
    participant.verifiedName,
    user?.name,
  ].find(isDisplayName) || ''
  if (!name && typeof conn.getName === 'function') {
    for (const identity of identities) {
      name = await conn.getName(identity)
      if (name && !/^\+?[\d\s().-]+$/.test(String(name).trim())) break
      name = ''
    }
  }
  if (!name) {
    const matchingUser = Object.entries(global.db.data.users || {})
      .find(([id, entry]) => identitySet.has(normalizeJid(id)) && isDisplayName(entry?.name))
    name = matchingUser?.[1]?.name
  }
  return String(name || 'Integrante').replace(/\s+/g, ' ').trim().slice(0, 24)
}

const personJid = (participant) => {
  const ids = getParticipantIds(participant)
  return ids.find((id) => id.endsWith('@s.whatsapp.net')) ||
    ids.find((id) => id.endsWith('@lid')) ||
    (ids[0] && /^\d+$/.test(ids[0]) ? `${ids[0]}@s.whatsapp.net` : ids[0]) ||
    ''
}

const makePairs = (participants) => {
  const men = randomize(participants.filter((person) => person.gender === 'hombre'))
  const women = randomize(participants.filter((person) => person.gender === 'mujer'))
  const pairs = []
  while (men.length && women.length) pairs.push([men.pop(), women.pop()])

  const remaining = randomize([...men, ...women])
  while (remaining.length > 1) pairs.push([remaining.pop(), remaining.pop()])
  if (remaining.length && pairs.length) {
    const partner = randomize(pairs.flat())[0]
    pairs.push([remaining[0], partner])
  }
  return pairs.slice(0, MAX_PAIRS)
}

const findPollUpdate = (message) => {
  const visited = new Set()
  const visit = (value, depth = 0) => {
    if (!value || typeof value !== 'object' || visited.has(value) || depth > 6) return null
    visited.add(value)
    if (value.pollUpdateMessage) return value.pollUpdateMessage
    for (const nested of Object.values(value)) {
      const result = visit(nested, depth + 1)
      if (result) return result
    }
    return null
  }
  return visit(message)
}

const escapeXml = (value) => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')

const fetchAvatar = async (conn, person) => {
  if (typeof conn.profilePictureUrl !== 'function') return null
  const candidates = [...new Set((person.jids || [person.jid]).filter(Boolean).map((jid) => {
    const normalized = normalizeJid(jid)
    if (/^\d{5,20}$/.test(normalized)) return `${normalized}@s.whatsapp.net`
    return normalized
  }))]
  const lidJid = candidates.find((jid) => jid.endsWith('@lid'))
  if (lidJid) {
    const mappedJid = global.lidResolver?.getUserInfo?.(lidJid.split('@')[0])?.jid
    if (mappedJid && !String(mappedJid).endsWith('@lid')) candidates.unshift(normalizeJid(mappedJid))
  }
  for (const jid of candidates) {
    try {
      const url = await conn.profilePictureUrl(jid, 'image')
      if (!url) continue
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return await sharp(Buffer.from(await response.arrayBuffer()))
        .resize(220, 220, { fit: 'cover' })
        .png()
        .toBuffer()
    } catch (error) {
      console.warn(`[PAREJAVOTADA] No se pudo obtener la foto de ${jid}:`, error?.message || error)
    }
  }
  return null
}

const createWinnerImage = async (conn, pair, groupName) => {
  const [first, second] = pair
  const [firstAvatar, secondAvatar] = await Promise.all([
    fetchAvatar(conn, first),
    fetchAvatar(conn, second),
  ])
  const avatar = (buffer) => buffer
    ? `data:image/png;base64,${buffer.toString('base64')}`
    : ''
  const avatarMarkup = (buffer, x) => buffer
    ? `<image href="${avatar(buffer)}" x="${x}" y="236" width="220" height="220" clip-path="url(#avatar)"/>`
    : `<g clip-path="url(#avatar)"><circle cx="${x + 110}" cy="346" r="110" fill="#f5bd63"/><circle cx="${x + 110}" cy="342" r="92" fill="#754526"/><ellipse cx="${x + 110}" cy="363" rx="72" ry="75" fill="#f0c38d"/><ellipse cx="${x + 78}" cy="350" rx="9" ry="12" fill="#352218"/><ellipse cx="${x + 142}" cy="350" rx="9" ry="12" fill="#352218"/><ellipse cx="${x + 110}" cy="379" rx="29" ry="21" fill="#fff0d8"/><ellipse cx="${x + 110}" cy="374" rx="8" ry="6" fill="#352218"/><path d="M${x + 98} 389 Q${x + 110} 400 ${x + 122} 389" fill="none" stroke="#754526" stroke-width="5" stroke-linecap="round"/></g>`
  const group = escapeXml(String(groupName || 'Nuestro grupo').slice(0, 32))
  const firstName = escapeXml(first.name.slice(0, 24))
  const secondName = escapeXml(second.name.slice(0, 24))
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#54204d"/><stop offset="1" stop-color="#e45b82"/></linearGradient><clipPath id="avatar" clipPathUnits="userSpaceOnUse"><circle cx="110" cy="346" r="110"/></clipPath></defs>
    <rect width="1024" height="1024" rx="72" fill="url(#bg)"/>
    <circle cx="512" cy="510" r="360" fill="#ffffff" opacity=".08"/>
    <text x="512" y="115" text-anchor="middle" fill="#fff5f7" font-size="34" font-family="Arial,sans-serif" font-weight="700">${group}</text>
    <text x="512" y="190" text-anchor="middle" fill="#ffffff" font-size="58" font-family="Arial,sans-serif" font-weight="700">PAREJA VOTADA</text>
    <g transform="translate(170 0)">${avatarMarkup(firstAvatar, 0)}</g>
    <g transform="translate(634 0)">${avatarMarkup(secondAvatar, 0)}</g>
    <text x="512" y="514" text-anchor="middle" fill="#fff" font-size="88" font-family="Arial,sans-serif">♥</text>
    <rect x="110" y="590" width="804" height="236" rx="44" fill="#fff" opacity=".96"/>
    <text x="512" y="685" text-anchor="middle" fill="#672b4f" font-size="42" font-family="Arial,sans-serif" font-weight="700">${firstName}</text>
    <text x="512" y="750" text-anchor="middle" fill="#df4775" font-size="42" font-family="Arial,sans-serif">♥</text>
    <text x="512" y="805" text-anchor="middle" fill="#672b4f" font-size="42" font-family="Arial,sans-serif" font-weight="700">${secondName}</text>
    <text x="512" y="930" text-anchor="middle" fill="#fff5f7" font-size="30" font-family="Arial,sans-serif">¡Gracias por votar! 💞</text>
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

const finishRound = async (conn, chatId, chat, roundId) => {
  const round = chat.parejavotada
  if (!round || round.id !== roundId || round.status !== 'active') return
  round.status = 'closing'
  const timer = getTimers().get(getTimerId(conn, chatId))
  if (timer) clearTimeout(timer)
  getTimers().delete(getTimerId(conn, chatId))

  const counts = round.pairs.map(() => 0)
  for (const option of Object.values(round.votes || {})) {
    if (Number.isInteger(option) && option >= 0 && option < counts.length) counts[option]++
  }
  const highest = Math.max(0, ...counts)
  if (!highest) {
    round.status = 'closed'
    round.finishedAt = Date.now()
    await global.db.write()
    await conn.sendMessage(chatId, { text: '⏰ Terminó la votación de parejas, pero no hubo votos. No se cambió la foto del grupo.' })
    return
  }

  const winners = counts.map((votes, index) => votes === highest ? index : -1).filter((index) => index >= 0)
  const winnerIndex = winners[Math.floor(Math.random() * winners.length)]
  const winnerPair = round.pairs[winnerIndex]
  let winnerImage
  try {
    const metadata = await conn.groupMetadata(chatId)
    winnerImage = await createWinnerImage(conn, winnerPair, metadata?.subject)
    await conn.updateProfilePicture(chatId, winnerImage)
  } catch (error) {
    round.status = 'failed'
    round.finishedAt = Date.now()
    round.failure = String(error?.message || error)
    await global.db.write()
    console.error(`[PAREJAVOTADA] No se pudo cerrar la votación en ${chatId}:`, error?.stack || error)
    await conn.sendMessage(chatId, {
      text: `⏰ La votación terminó y ganó *${winnerPair[0].name}* + *${winnerPair[1].name}*, pero no pude actualizar la foto del grupo. Revisa que el bot siga siendo administrador y tenga permiso para cambiarla.`,
    })
    return
  }

  round.status = 'closed'
  round.finishedAt = Date.now()
  round.winnerIndex = winnerIndex
  round.winnerVotes = highest
  round.tied = winners.length > 1
  await global.db.write()
  const tieNote = round.tied ? '\n🤝 Hubo empate entre las parejas más votadas; se eligió una al azar.' : ''
  const caption = `💞 *¡Terminó la votación!*\n\nLa pareja ganadora es *${winnerPair[0].name}* + *${winnerPair[1].name}* con *${highest} ${highest === 1 ? 'voto' : 'votos'}*. 🎉${tieNote}`
  try {
    await conn.sendMessage(chatId, { image: winnerImage, caption })
  } catch (error) {
    console.error(`[PAREJAVOTADA] No se pudo enviar la imagen ganadora a ${chatId}:`, error?.stack || error)
    await conn.sendMessage(chatId, { text: `${caption}\n⚠️ No pude enviar la imagen al chat, pero la foto del grupo sí se actualizó.` })
  }
}

const scheduleRound = (conn, chatId, chat, round) => {
  const timers = getTimers()
  const key = getTimerId(conn, chatId)
  const oldTimer = timers.get(key)
  if (oldTimer) clearTimeout(oldTimer)
  const timer = setTimeout(() => {
    finishRound(conn, chatId, chat, round.id).catch((error) => {
      console.error(`[PAREJAVOTADA] Error al finalizar ronda en ${chatId}:`, error?.stack || error)
    })
  }, Math.max(0, round.endsAt - Date.now()))
  timer.unref?.()
  timers.set(key, timer)
}

const handler = async (m, { conn, command, chat, groupMetadata, isBotAdmin, isROwner }) => {
  if (command === 'reinicio') {
    if (String(m.text || '').slice(String(m.text || '').indexOf(' ') + 1).trim().toLowerCase() !== 'parejavotada') return
    if (!isROwner) return m.reply('⛔ Este comando solo lo puede usar el owner principal.')
    if (!m.isGroup) return m.reply('💞 Usa este comando dentro del grupo cuya votación quieres reiniciar.')

    const timerId = getTimerId(conn, m.chat)
    const timer = getTimers().get(timerId)
    if (timer) clearTimeout(timer)
    getTimers().delete(timerId)
    if (chat.parejavotada?.status === 'active') {
      chat.parejavotada.status = 'cancelled'
      chat.parejavotada.finishedAt = Date.now()
    }
    chat.parejavotadaCooldownUntil = 0
    await global.db.write()
    return m.reply('✅ Reinicié los tiempos de Pareja Votada. La ronda anterior quedó cancelada; ya puedes iniciar otra con %parejavotada.')
  }
  if (command !== 'parejavotada') return
  if (!m.isGroup) return m.reply('💞 Este comando solo se puede usar dentro de un grupo.')
  if (!isBotAdmin) {
    return m.reply('⚠️ No puedo iniciar la encuesta porque no soy administrador de este grupo. Hazme administrador y vuelve a usar %parejavotada.')
  }

  const previous = chat.parejavotada
  if (previous?.status === 'active' && previous.endsAt > Date.now()) {
    return m.reply('💞 Ya hay una votación de parejas en curso en este grupo.')
  }
  const cooldownUntil = Number(chat.parejavotadaCooldownUntil) || 0
  if (cooldownUntil > Date.now()) {
    const remainingSeconds = Math.ceil((cooldownUntil - Date.now()) / 1000)
    return m.reply(`⏳ Espera *${remainingSeconds} segundos* antes de iniciar otra votación de parejas.`)
  }

  const participants = (groupMetadata?.participants || [])
    .map((participant) => ({ participant, gender: resolveGender(participant) }))
    .filter(({ gender }) => gender)
    .map(({ participant, gender }) => ({ participant, gender }))
  const eligible = randomize(participants).slice(0, MAX_PAIRS * 2)
  if (eligible.length < 2) {
    return m.reply('💞 Necesito al menos dos integrantes del grupo con género registrado para formar parejas.')
  }

  const people = await Promise.all(eligible.map(async ({ participant, gender }) => ({
    jid: personJid(participant),
    jids: getParticipantIds(participant),
    gender,
    name: await displayName(conn, participant),
    phone: digitsFrom(participant.phoneNumber || participant.jid || participant.id),
  })))
  const pairs = makePairs(people)
  if (!pairs.length) return m.reply('💞 No pude formar parejas con los integrantes disponibles.')

  const options = pairs.map(([first, second], index) =>
    `${index + 1}. *${first.name}* (${first.phone || 'número no disponible'}) 💞 *${second.name}* (${second.phone || 'número no disponible'})`
  )
  const secret = randomBytes(32)
  const round = {
    id: `${Date.now()}-${randomBytes(5).toString('hex')}`,
    status: 'active',
    startedAt: Date.now(),
    endsAt: Date.now() + PAIR_VOTE_DURATION_MS,
    pairs,
    optionHashes: options.map((option) => createHash('sha256').update(option).digest('hex')),
    votes: {},
    messageId: '',
    messageSecret: [...secret],
    creatorJid: '',
  }
  let sentMessage
  try {
    sentMessage = await conn.sendMessage(m.chat, {
      poll: {
        name: `💞 *PAREJA VOTADA* 💞 · hasta ${MAX_PAIRS} parejas\nElegí tu pareja favorita · Cierra en ${formatDuration(PAIR_VOTE_DURATION_MS)}`,
        values: options,
        selectableCount: 1,
        messageSecret: secret,
      },
    }, { quoted: m })
  } catch (error) {
    console.error(`[PAREJAVOTADA] Baileys no pudo enviar la encuesta a ${m.chat}:`, error?.stack || error)
    return m.reply(`⚠️ No pude enviar la encuesta de parejas. No se inició la ronda ni se activó la espera.\n> ${String(error?.message || error).slice(0, 500)}`)
  }
  if (!sentMessage?.key?.id) throw new Error('Baileys no devolvió el identificador de la encuesta.')
  round.messageId = sentMessage.key.id
  const generatedSecret = sentMessage.message?.messageContextInfo?.messageSecret ||
    sentMessage.messageContextInfo?.messageSecret
  if (generatedSecret?.length) round.messageSecret = [...generatedSecret]
  round.creatorJid = getKeyAuthor(sentMessage.key, jidNormalizedUser(botId(conn)))
  chat.parejavotada = round
  chat.parejavotadaCooldownUntil = Date.now() + PAIR_COMMAND_COOLDOWN_MS
  await global.db.write()
  scheduleRound(conn, m.chat, chat, round)
  console.info(`[PAREJAVOTADA] Encuesta enviada a ${m.chat} con ${pairs.length} parejas; mensaje ${round.messageId}.`)
}

handler.all = async function (m, { chat }) {
  const round = chat?.parejavotada
  if (!m.isGroup || !round || round.status !== 'active') return
  const update = findPollUpdate(m.message) || findPollUpdate(m.msg)
  if (!update?.pollCreationMessageKey || update.pollCreationMessageKey.id !== round.messageId) return

  if (round.endsAt <= Date.now()) {
    await finishRound(this, m.chat, chat, round.id)
    return
  }

  try {
    const voterCandidates = [...new Set([
      getKeyAuthor(m.key, botId(this)),
      m.sender,
      m.key?.participantAlt,
      m.key?.participant,
      m.key?.senderPn,
    ].filter((jid) => typeof jid === 'string' && jid && !jid.endsWith('@g.us'))
      .map((jid) => jidNormalizedUser(jid)))]
    const pollKey = update.pollCreationMessageKey
    const creatorCandidates = [...new Set([
    getKeyAuthor(pollKey, jidNormalizedUser(botId(this))),
    round.creatorJid,
    pollKey.participantAlt,
    pollKey.participant,
    pollKey.remoteJidAlt,
    pollKey.remoteJid,
    ].filter((jid) => typeof jid === 'string' && jid)
    .map((jid) => jidNormalizedUser(jid)))]
    let voterJid = ''
    let vote
    let decryptError
    for (const creatorJid of creatorCandidates) {
    for (const candidate of voterCandidates) {
      try {
        vote = decryptPollVote(update.vote, {
          pollCreatorJid: creatorJid,
          pollMsgId: round.messageId,
          pollEncKey: Buffer.from(round.messageSecret),
          voterJid: candidate,
        })
        voterJid = candidate
        break
      } catch (error) {
        decryptError = error
      }
    }
    if (vote) break
    }
    if (!vote || !voterJid) throw decryptError || new Error('No se pudo identificar al votante de la encuesta.')
    const selected = (vote.selectedOptions || []).map((option) => Buffer.from(option).toString('hex'))
    const selectedIndex = round.optionHashes.findIndex((hash) => selected.includes(hash))
    if (selectedIndex < 0) delete round.votes[voterJid]
    else round.votes[voterJid] = selectedIndex
    await global.db.write()
    console.info(`[PAREJAVOTADA] Voto actualizado en ${m.chat}; votos registrados: ${Object.keys(round.votes).length}.`)
  } catch (error) {
    console.error(`[PAREJAVOTADA] No se pudo descifrar el voto ${m.key?.id || ''}:`, error?.stack || error)
  }
}

handler.init = (conn) => {
  const scopedPrefix = `${botId(conn)}::`
  if (!botId(conn)) return
  for (const [storedChatId, chat] of Object.entries(global.db?.data?.chats || {})) {
    if (!storedChatId.startsWith(scopedPrefix) || !storedChatId.slice(scopedPrefix.length).endsWith('@g.us')) continue
    if (chat?.parejavotada?.status === 'active') {
      scheduleRound(conn, storedChatId.slice(scopedPrefix.length), chat, chat.parejavotada)
    }
  }
}

handler.help = ['parejavotada']
handler.tags = ['fun']
handler.command = ['parejavotada', 'reinicio']
handler.group = true

export default handler
