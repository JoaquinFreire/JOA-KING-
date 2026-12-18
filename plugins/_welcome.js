import { rememberMembers } from '../lib/birthdays.js'

const timeZone = 'America/Argentina/Buenos_Aires'
const participantUpdateListenerKey = Symbol.for('joa-king.welcome.participant-update-listener')
const dateFormatter = new Intl.DateTimeFormat('es-AR', {
  timeZone,
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const timeFormatter = new Intl.DateTimeFormat('es-AR', {
  timeZone,
  hour: '2-digit',
  minute: '2-digit',
})
const dateTimeFormatter = new Intl.DateTimeFormat('es-AR', {
  timeZone,
  dateStyle: 'long',
  timeStyle: 'short',
})
const weekdayFormatter = new Intl.DateTimeFormat('es-AR', { timeZone, weekday: 'long' })
const monthFormatter = new Intl.DateTimeFormat('es-AR', { timeZone, month: 'long' })
const yearFormatter = new Intl.DateTimeFormat('es-AR', { timeZone, year: 'numeric' })

const decodeJid = (conn, value) => {
  const jid = String(value || '').trim()
  if (!jid) return ''
  const normalized = jid.includes('@') ? jid : `${jid}@s.whatsapp.net`
  return conn.decodeJid?.(normalized) || normalized
}

const parseStubParticipant = (parameter) => {
  if (parameter && typeof parameter === 'object') return parameter
  if (typeof parameter !== 'string' || !parameter.trim()) return null
  try {
    const parsed = JSON.parse(parameter)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {}
  return { id: parameter }
}

export const getStubParticipants = (parameters, conn) => {
  const seen = new Set()
  return (Array.isArray(parameters) ? parameters : [])
    .map(parseStubParticipant)
    .map((participant) => {
      if (!participant) return null
      const userId = [
        participant.phoneNumber,
        participant.id,
        participant.jid,
        participant.lid,
      ].map((value) => decodeJid(conn, value)).find(Boolean)
      if (!userId || seen.has(userId)) return null
      seen.add(userId)
      return { userId, participant }
    })
    .filter(Boolean)
}

const sameJid = (conn, first, second) => {
  const normalize = (value) => decodeJid(conn, value).replace(/:\d+(?=@)/, '').toLowerCase()
  return Boolean(first && second && normalize(first) === normalize(second))
}

const getMemberCount = (participants, participant, isJoin) => {
  const members = Array.isArray(participants) ? participants : []
  const identities = [
    participant?.id,
    participant?.jid,
    participant?.lid,
    participant?.phoneNumber,
  ].filter(Boolean).map((value) =>
    String(value).includes('@') ? String(value).replace(/:\d+(?=@)/, '').toLowerCase() : `${value}@s.whatsapp.net`.toLowerCase()
  )
  const included = members.some((member) =>
    [member?.id, member?.jid, member?.lid, member?.phoneNumber]
      .filter(Boolean)
      .some((identity) => {
        const normalized = String(identity).includes('@')
          ? String(identity).replace(/:\d+(?=@)/, '').toLowerCase()
          : `${identity}@s.whatsapp.net`.toLowerCase()
        return identities.includes(normalized)
      })
  )
  return Math.max(0, members.length + (isJoin && !included ? 1 : !isJoin && included ? -1 : 0))
}

const getProfilePicture = async (conn, userId) => {
  if (typeof conn.profilePictureUrl !== 'function') return ''
  try {
    return await conn.profilePictureUrl(userId, 'image')
  } catch {
    return ''
  }
}

export const renderWelcomeTemplate = ({ template, userId, userName, groupMetadata, groupSize, date }) => {
  const subject = String(groupMetadata.subject || 'este grupo')
  const description = String(groupMetadata.desc || 'Sin descripción')
  const currentDate = dateFormatter.format(date)
  const currentTime = timeFormatter.format(date)
  const values = {
    user: `@${userId.split('@')[0]}`,
    usuario: `@${userId.split('@')[0]}`,
    mention: `@${userId.split('@')[0]}`,
    username: userName || `@${userId.split('@')[0]}`,
    name: userName || `@${userId.split('@')[0]}`,
    nombre: userName || `@${userId.split('@')[0]}`,
    group: subject,
    grupo: subject,
    desc: description,
    description,
    descripcion: description,
    members: String(groupSize),
    miembros: String(groupSize),
    count: String(groupSize),
    date: currentDate,
    fecha: currentDate,
    time: currentTime,
    hora: currentTime,
    datetime: dateTimeFormatter.format(date),
    fecha_hora: dateTimeFormatter.format(date),
    fechahora: dateTimeFormatter.format(date),
    weekday: weekdayFormatter.format(date),
    dia: weekdayFormatter.format(date),
    diasemana: weekdayFormatter.format(date),
    month: monthFormatter.format(date),
    mes: monthFormatter.format(date),
    year: yearFormatter.format(date),
    anio: yearFormatter.format(date),
    año: yearFormatter.format(date),
  }
  return String(template || '').replace(/\{([\p{L}_]+)\}/giu, (placeholder, key) =>
    Object.hasOwn(values, key.toLowerCase()) ? values[key.toLowerCase()] : placeholder
  )
}

const generateMessage = async ({ conn, userId, participant, groupMetadata, participants, chat, isJoin, isBye }) => {
  const date = new Date()
  const username = `@${userId.split('@')[0]}`
  let userName = ''
  if (typeof conn.getName === 'function') {
    try {
      userName = await conn.getName(userId)
    } catch {}
  }
  const pp = await getProfilePicture(conn, userId)
  const subject = String(groupMetadata.subject || 'este grupo')
  const groupSize = getMemberCount(participants, participant || { id: userId }, isJoin)
  const dateText = dateFormatter.format(date)
  const timeText = timeFormatter.format(date)
  const template = isBye
    ? chat.sBye || 'Adiós {user}, te esperamos de vuelta en {group}.'
    : chat.sWelcome || '¡Bienvenido/a {user} a {group}!'
  const message = renderWelcomeTemplate({
    template,
    userId,
    userName,
    groupMetadata,
    groupSize,
    date,
  })
  const title = isBye ? '❀ Despedida' : '❀ Bienvenida/o'
  const caption = `${title} de *"_${subject}_"*\n✰ _Usuario_ » ${username}\n● ${message}\n◆ _Ahora somos ${groupSize} miembros._\nꕥ Fecha » ${dateText} · ${timeText}\n${isBye ? '(˶˃⤙˂˂˶) Te esperamos pronto!' : 'Disfruta tu tiempo en el grupo!'}\n> *➮ Puedes usar _%help_ para ver la lista de comandos.*`
  return { pp, caption, mentions: [userId] }
}

const generarBienvenida = async (options) => generateMessage({ ...options, isJoin: true, isBye: false })
const generarDespedida = async (options) => generateMessage({ ...options, isJoin: false, isBye: true })

const sendMemberMessage = async (conn, chatId, generated, quoted) => {
  const { pp, caption, mentions } = generated
  if (pp) {
    await conn.sendMessage(chatId, { image: { url: pp }, caption, mentions }, { quoted })
  } else {
    await conn.sendMessage(chatId, { text: caption, mentions }, { quoted })
  }
}

const handler = (m) => m
const processParticipantUpdate = async (conn, update) => {
  const groupId = String(update?.id || '').trim()
  const action = String(update?.action || '').toLowerCase()
  if (!groupId.endsWith('@g.us') || !['add', 'remove', 'promote', 'demote'].includes(action)) return

  const participants = getStubParticipants(update.participants, conn)
    .filter(({ userId }) => !sameJid(conn, userId, conn.user?.jid || conn.user?.id))
  const subject = conn.chats?.[groupId]?.metadata?.subject || conn.chats?.[groupId]?.subject || groupId
  const identities = participants.map(({ userId }) => userId.split('@')[0]).join(',')
  console.info(`[GROUP-MEMBER] action=${action} group=${subject} (${groupId}) affected=${identities || 'unknown'}`)
  if (!participants.length) return
  if (action === 'remove' || action === 'add') {
    rememberMembers(global.db?.data, groupId, participants.map(entry => entry.participant))
  }

  const botJid = conn.user?.jid || conn.user?.id
  const scopedChat = global.db?.data?.chats?.[`${botJid}::${groupId}`]
  const chat = scopedChat || global.db?.data?.chats?.[groupId] || {}
  if (chat.primaryBot && !sameJid(conn, botJid, chat.primaryBot)) return

  let groupMetadata = conn.chats?.[groupId]?.metadata || { subject, participants: [] }
  // Baileys' participant event already contains the changed members. Use the
  // local snapshot; a metadata IQ for every join/leave quickly hits rate limits.
  const groupParticipants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : []
  const isJoin = action === 'add'
  const isBye = action === 'remove'
  if (isJoin ? !chat.welcome : isBye && !Boolean(chat.bye ?? chat.welcome)) return
  if (!isJoin && !isBye) return

  for (const { userId, participant } of participants) {
    const options = {
      conn,
      userId,
      groupMetadata,
      participants: groupParticipants,
      participant,
      chat,
      isJoin,
      isBye,
    }
    const generated = isBye
      ? await generarDespedida(options)
      : await generarBienvenida(options)
    await sendMemberMessage(conn, groupId, generated, null)
  }
}

handler.init = (conn) => {
  if (typeof conn?.ev?.on !== 'function') return
  const previousListener = conn[participantUpdateListenerKey]
  if (previousListener) conn.ev.off('group-participants.update', previousListener)
  const listener = (update) => {
    processParticipantUpdate(conn, update).catch((error) => {
      console.error('[GROUP-MEMBER] No se pudo procesar el evento:', error?.stack || error)
    })
  }
  conn[participantUpdateListenerKey] = listener
  conn.ev.on('group-participants.update', listener)
}

export { generarBienvenida, generarDespedida, processParticipantUpdate }
export default handler
