import crypto from 'node:crypto'
import Jimp from 'jimp'
import jsQR from 'jsqr'
import QRCode from 'qrcode'

const FIXED_MESSAGES = [
  { id: 'morning', time: '08:00', label: 'Buenos días' },
  { id: 'afternoon', time: '14:00', label: 'Buenas tardes' },
  { id: 'night', time: '23:00', label: 'Buenas noches' },
  { id: 'wake-up', time: '04:20', label: 'Prendanlooo' },
]
const BOT_TIME_ZONE = process.env.BOT_TIME_ZONE || 'America/Argentina/Buenos_Aires'
const argentinaCalendarFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BOT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const argentinaWeekdayFormatter = new Intl.DateTimeFormat('es-AR', {
  timeZone: BOT_TIME_ZONE,
  weekday: 'long',
})
const MAX_CUSTOM_MESSAGES = 6
const schedulerKey = Symbol.for('joa-king.botamigo.scheduler')
const schedulerOwner = {}
const inFlight = new Set()

const getArgentinaDateParts = (date) => Object.fromEntries(
  argentinaCalendarFormatter.formatToParts(date)
    .filter(({ type }) => type !== 'literal')
    .map(({ type, value }) => [type, value]),
)
const getDateKey = (date) => {
  const { year, month, day } = getArgentinaDateParts(date)
  return `${year}-${month}-${day}`
}
const getTimeKey = (date) => {
  const { hour, minute } = getArgentinaDateParts(date)
  return `${hour}:${minute}`
}

const getFixedMessage = (id, groupName, date) => {
  const weekday = argentinaWeekdayFormatter.format(date)
  const greetings = {
    morning: [
      `☀️🌷 ¡Muy buenos días, ${groupName}! 🌷☀️\n\nHoy es ${weekday}, una nueva oportunidad para empezar con una sonrisa, agradecer lo lindo que tenemos cerca y llenar el día de buenos momentos. Que cada cosa que hagan hoy salga mejor de lo esperado, que no les falten motivos para reír, personas que les hagan bien y energía para cumplir todo lo que se propongan. Tómense un ratito para disfrutar algo rico, respirar profundo y recordar que incluso los días comunes pueden traer sorpresas hermosas. ¡Que tengan un día precioso, lleno de luz, cariño y buenas noticias! 💛✨🌈`,
      `🌞🌼 ¡Buen día, ${groupName}! 🌼🌞\n\nArranca este ${weekday} con una página nueva: ojalá les encuentre de buen humor, con algo rico para desayunar y ganas de que pasen cosas lindas. Que el trabajo, el estudio y cada pendiente se hagan más llevaderos, que aparezca una buena noticia cuando menos la esperen y que siempre haya alguien cerca para compartir una risa. Vayan a su ritmo, celebren lo que salga bien y no se olviden de hacer una pausa. ¡Que tengan un día hermoso! ☕💛✨`,
      `🌻☀️ ¡Muy buenos días, gente de ${groupName}! ☀️🌻\n\nYa llegó el ${weekday}, así que arriba de a poquito, estiren los brazos y prepárense algo rico. No hace falta tener todo resuelto para que hoy sea un buen día: alcanza con avanzar un paso, cruzarse con buena gente y encontrar algún motivo para sonreír. Ojalá les sobren energía, paciencia y buenos momentos, y que al final del día puedan decir: “che, no estuvo nada mal”. ¡A disfrutarlo! 🌈🧉💛`,
    ],
    afternoon: [
      `🌤️💛 ¡Muy buenas tardes, ${groupName}! 💛🌤️\n\nOjalá la tarde les esté regalando un momento de calma, una charla linda o una razón inesperada para sonreír. Si el día viene intenso, hagan una pausa, tomen algo rico y sigan de a poquito: también cuenta todo lo que ya hicieron. Que lo que queda del día venga con buena energía, buenas noticias y mucho cariño para todos. 🌻☕✨`,
      `🌷☕ ¡Buenas tardes, gente de ${groupName}! ☕🌷\n\nA esta altura del día ya se ganaron una pausa, aunque sea cortita: aflojen los hombros, tomen agua o un mate y respiren un segundo. Ojalá lo que queda venga más tranquilo, aparezca una charla que les alegre la tarde y cada pendiente se acomode sin tanto drama. Lo que ya hicieron también vale, así que no se exijan de más. ¡Les mando un abrazo grande y mucha buena onda! 💛🌤️`,
      `🌞🌼 ¡Muy buenas tardes, ${groupName}! 🌼🌞\n\nQue esta tarde les traiga un poquito de sol aunque el día esté nublado, algo rico para compartir y noticias que den ganas de festejar. Si todavía queda mucho por hacer, vayan de a una cosa por vez; si ya terminaron, disfruten ese merecido descanso. Ojalá encuentren un ratito para ustedes y cierren el día con una sonrisa. ¡Que siga la buena energía por acá! 🧉✨`,
    ],
    night: [
      `🌙✨ Buenas noches, ${groupName} ✨🌙\n\nQue esta noche les dé el descanso que se merecen y les permita soltar las preocupaciones del día. Ojalá se vayan a dormir con el corazón tranquilo, agradeciendo algún momento bonito y sabiendo que mañana habrá una nueva oportunidad para intentarlo, disfrutar y compartir. Descansen mucho, cuídense y que tengan sueños preciosos. 💤💫🤍`,
      `🌜🕯️ Buenas noches, gente de ${groupName} 🕯️🌜\n\nSe va terminando el día: dejen para mañana lo que pueda esperar, pónganse cómodos y regálense un rato de calma. Ojalá hoy haya habido aunque sea una pequeña cosa que les hizo bien, y que mañana llegue con nuevas oportunidades y menos apuro. Gracias por compartir un pedacito del día por acá. Descansen, cuídense mucho y sueñen lindo. 🌟💤🤍`,
      `🌙💫 ¡Que descansen, ${groupName}! 💫🌙\n\nPor hoy ya hicieron bastante. Suelten un poco las preocupaciones, tomen aire y quédense con lo bueno, aunque haya sido algo chiquito: una risa, una charla o un momento de tranquilidad. Mañana habrá otra oportunidad para probar, aprender y disfrutar. Que tengan una noche serena, un descanso reparador y sueños de esos que te dejan de buen humor al despertar. 💤✨🌷`,
    ],
    'wake-up': `🔥⏰ ¡Prendanlooo! ⏰🔥\n\n¡Arriba esa energía, que el grupo no se va a activar solo! 😴😂 Vayan despertando de a poquito, estiren los brazos, tomen agüita y pónganle onda a este horario misterioso. ¡Que nadie se quede dormido justo cuando empieza la diversión! 🚀☕🤣`,
  }
  const message = greetings[id]
  return Array.isArray(message) ? message[Math.floor(Math.random() * message.length)] : message
}

const getBotAmigoState = (chat) => {
  if (!chat.botamigo || typeof chat.botamigo !== 'object') {
    chat.botamigo = { enabled: false, messages: [], lastSent: {} }
  }
  const state = chat.botamigo
  if (typeof state.enabled !== 'boolean') state.enabled = false
  if (!Array.isArray(state.messages)) state.messages = []
  if (!state.lastSent || typeof state.lastSent !== 'object') state.lastSent = {}
  return state
}

const getListedMessages = (state) => [
  ...FIXED_MESSAGES.map((message) => ({ ...message, fixed: true })),
  ...state.messages.map((message) => ({ ...message, fixed: false })),
]

const parseTime = (value) => {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value || '')
  return match ? `${match[1].padStart(2, '0')}:${match[2]}` : null
}

const sendDueMessages = async (conn) => {
  const chats = global.db?.data?.chats || {}
  const botJid = String(conn?.user?.jid || conn?.user?.id || '')
  if (!botJid) return
  const scopedPrefix = `${botJid}::`
  const now = new Date()
  const dateKey = getDateKey(now)
  const timeKey = getTimeKey(now)

  for (const [storedChatId, chat] of Object.entries(chats)) {
    if (!storedChatId.startsWith(scopedPrefix)) continue
    const groupId = storedChatId.slice(scopedPrefix.length)
    if (!groupId.endsWith('@g.us') || !chat?.botamigo?.enabled) continue
    const state = getBotAmigoState(chat)
    const dueMessages = getListedMessages(state).filter((message) => message.time === timeKey)
    if (!dueMessages.length) continue

    let groupName = 'este grupo'
    let participantIds = []
    try {
      const metadata = await conn.groupMetadata(groupId)
      groupName = String(metadata?.subject || groupName)
      participantIds = (metadata?.participants || [])
        .map((participant) => String(participant?.id || participant?.jid || ''))
        .filter((jid) => jid && jid !== botJid)
    } catch (error) {
      console.error(`[BOTAMIGO] No se pudo obtener el nombre del grupo ${groupId}:`, error?.message || error)
    }

    for (const message of dueMessages) {
      const lastSentKey = message.fixed ? `fixed:${message.id}` : `custom:${message.id}`
      const flightKey = `${storedChatId}:${lastSentKey}:${dateKey}`
      if (state.lastSent[lastSentKey] === dateKey || inFlight.has(flightKey)) continue
      inFlight.add(flightKey)
      try {
        let content = message.fixed
          ? getFixedMessage(message.id, groupName, now)
          : String(message.text || '').replace(/\{grupo\}/gi, groupName)
        if (['morning', 'afternoon', 'night'].includes(message.id) && participantIds.length && Math.random() < 0.3) {
          const taggedJid = participantIds[Math.floor(Math.random() * participantIds.length)]
          const taggedNumber = taggedJid.split('@')[0].split(':')[0]
          content += `\n\nY hoy le toca a @${taggedNumber} poner la buena onda del grupo 😄`
        }
        const mentions = typeof conn.parseMention === 'function' ? conn.parseMention(content) : []
        await conn.sendMessage(groupId, { text: content, mentions })
        state.lastSent[lastSentKey] = dateKey
        await global.db.write()
      } catch (error) {
        console.error(`[BOTAMIGO] No se pudo enviar el mensaje ${message.id} al grupo ${groupId}:`, error?.message || error)
      } finally {
        inFlight.delete(flightKey)
      }
    }
  }
}

const handler = async (m, { conn, command, text, usedPrefix, chat, isAdmin, hasRoleCommandAccess }) => {
  if (command === 'list' && String(text || '').trim().toLowerCase() === 'nosex') return
  if (command === 'leerqr') {
    const quotedImage = m.quoted && /image/i.test(String(m.quoted.mimetype || m.quoted.msg?.mimetype || ''))
      ? m.quoted
      : null
    const currentImage = /image/i.test(String(m.mimetype || m.msg?.mimetype || '')) ? m : null
    const imageMessage = quotedImage || currentImage
    if (!imageMessage?.download) {
      return m.reply(`📷 Responde a una imagen con un código QR o envía una imagen junto con ${usedPrefix}leerqr.`)
    }
    try {
      const buffer = await imageMessage.download()
      const image = await Jimp.read(buffer)
      const decoded = jsQR(
        Uint8ClampedArray.from(image.bitmap.data),
        image.bitmap.width,
        image.bitmap.height,
        { inversionAttempts: 'attemptBoth' },
      )
      if (!decoded?.data) return m.reply('⚠️ No encontré un código QR legible en esa imagen.')
      await conn.sendMessage(m.chat, { text: decoded.data }, { quoted: m })
    } catch (error) {
      console.error('[BOTAMIGO] Error al leer un QR:', error)
      await m.reply(`⚠️ No pude leer esa imagen: ${error.message || 'formato no compatible'}`)
    }
    return
  }

  if (command === 'createqr') {
    const value = String(text || '').trim()
    if (!value) return m.reply(`Escribe el texto o enlace que quieres convertir.\nEjemplo: ${usedPrefix}createqr https://ejemplo.com`)
    try {
      const image = await QRCode.toBuffer(value, {
        type: 'png',
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
      })
      await conn.sendMessage(m.chat, { image, caption: `✅ Código QR creado para:\n${value}` }, { quoted: m })
    } catch (error) {
      console.error('[BOTAMIGO] Error al crear un QR:', error)
      await m.reply(`⚠️ No pude crear el código QR: ${error.message || 'texto no compatible'}`)
    }
    return
  }

  if (!/^botamigo(?:\s|$)/i.test(String(text || '').trim())) return
  if (!m.isGroup) return m.reply('⚠️ Los ajustes de botamigo solo están disponibles dentro de un grupo.')
  if (!isAdmin && !hasRoleCommandAccess?.(command)) return m.reply('⚠️ Solo los administradores del grupo o el rol autorizado pueden configurar botamigo.')
  const args = String(text || '').trim()
  const state = getBotAmigoState(chat)

  if (command === 'list') {
    const messages = getListedMessages(state)
    const rows = messages.map((message, index) => {
      const description = message.fixed ? 'predeterminado · fijo' : message.text.replace(/\s+/g, ' ')
      return `${index + 1}. *${message.time}* · ${message.label || description}`
    })
    const customCount = state.messages.length
    return m.reply(
      `🤖 *Botamigo — ${state.enabled ? 'activado' : 'desactivado'}*\n\n${rows.join('\n')}\n\n` +
      `Mensajes personalizados: ${customCount}/${MAX_CUSTOM_MESSAGES}. ` +
      `Los mensajes 1–4 son fijos; los editables se numeran del 5 al 10.`,
    )
  }

  if (command === 'on' || command === 'off') {
    if (String(text || '').trim().toLowerCase() !== 'botamigo') return
    state.enabled = command === 'on'
    await global.db.write()
    return m.reply(state.enabled
      ? `🤖 Botamigo quedó activado en este grupo. Enviará los mensajes según la hora de ${BOT_TIME_ZONE}.`
      : '🤖 Botamigo quedó desactivado en este grupo.')
  }

  if (command === 'add') {
    const match = /^botamigo\s+(\d{1,2}:\d{2})\s*\+\s*([\s\S]+)$/i.exec(args)
    if (!match) return m.reply(`Uso: ${usedPrefix}add botamigo 7:00 + El mensaje que quieres enviar`)
    if (state.messages.length >= MAX_CUSTOM_MESSAGES) {
      return m.reply(`Ya alcanzaste el límite de ${MAX_CUSTOM_MESSAGES} mensajes personalizados.`)
    }
    const time = parseTime(match[1])
    const message = match[2].trim()
    if (!time) return m.reply('⚠️ El horario debe estar entre 00:00 y 23:59.')
    if (!message || message.length > 1500) return m.reply('⚠️ El mensaje debe tener entre 1 y 1500 caracteres.')
    state.messages.push({ id: crypto.randomUUID(), time, text: message })
    await global.db.write()
    return m.reply(`✅ Mensaje agregado como número ${FIXED_MESSAGES.length + state.messages.length}, a las ${time}.`)
  }

  if (command === 'edit') {
    if (/^mudae\b/i.test(String(text || '').trim())) return
    const match = /^botamigo\s+(\d+)\s*\+\s*(\d{1,2}:\d{2})\s*\+\s*([\s\S]+)$/i.exec(args)
    if (!match) return m.reply(`Uso: ${usedPrefix}edit botamigo 5 + 7:43 + Nuevo mensaje`)
    const index = Number(match[1])
    if (index <= FIXED_MESSAGES.length) return m.reply('⚠️ Los cuatro mensajes predeterminados son fijos y no se pueden editar.')
    const message = state.messages[index - FIXED_MESSAGES.length - 1]
    if (!message) return m.reply('⚠️ Ese número no existe en la lista. Usa %list botamigo para ver los números disponibles.')
    const time = parseTime(match[2])
    const newText = match[3].trim()
    if (!time) return m.reply('⚠️ El horario debe estar entre 00:00 y 23:59.')
    if (!newText || newText.length > 1500) return m.reply('⚠️ El mensaje debe tener entre 1 y 1500 caracteres.')
    message.time = time
    message.text = newText
    await global.db.write()
    return m.reply(`✅ Mensaje ${index} actualizado para las ${time}.`)
  }

  if (['del', 'delete', 'remove'].includes(command)) {
    const match = /^botamigo\s+(\d+)$/i.exec(args)
    if (!match) return m.reply(`Uso: ${usedPrefix}del botamigo 5`)
    const index = Number(match[1])
    if (index <= FIXED_MESSAGES.length) return m.reply('⚠️ Los cuatro mensajes predeterminados no se pueden borrar.')
    const customIndex = index - FIXED_MESSAGES.length - 1
    if (!state.messages[customIndex]) return m.reply('⚠️ Ese número no existe en la lista. Usa %list botamigo para ver los números disponibles.')
    state.messages.splice(customIndex, 1)
    await global.db.write()
    return m.reply(`✅ Mensaje ${index} eliminado. Los números de la lista se actualizaron.`)
  }
}

handler.init = (conn) => {
  const botJid = String(conn?.user?.jid || conn?.user?.id || '')
  if (!botJid) return
  let scheduler = global[schedulerKey]
  if (scheduler?.owner !== schedulerOwner) {
    if (scheduler?.timer) clearInterval(scheduler.timer)
    scheduler = {
      owner: schedulerOwner,
      connections: scheduler?.connections || new Map(),
      timer: null,
    }
    global[schedulerKey] = scheduler
  }
  scheduler.connections.set(botJid, conn)
  const tick = () => {
    for (const [jid, activeConn] of scheduler.connections) {
      if (activeConn.ws?.socket?.readyState === 3) {
        scheduler.connections.delete(jid)
        continue
      }
      sendDueMessages(activeConn).catch((error) => {
        console.error('[BOTAMIGO] Error al revisar los mensajes programados:', error)
      })
    }
  }
  if (!scheduler.timer) scheduler.timer = setInterval(tick, 30 * 1000)
  tick()
}

handler.help = [
  'on botamigo',
  'off botamigo',
  'add botamigo <HH:MM> + <mensaje>',
  'edit botamigo <número> + <HH:MM> + <mensaje>',
  'del botamigo <número>',
  'list botamigo',
  'leerqr',
  'createqr <texto o enlace>',
]
handler.tags = ['group', 'tools']
handler.command = ['on', 'off', 'add', 'edit', 'del', 'delete', 'remove', 'list', 'leerqr', 'createqr']

export default handler
