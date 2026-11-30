import { geoEquirectangular, geoPath } from 'd3-geo'
import countries from 'world-countries'
import { feature } from 'topojson-client'
import sharp from 'sharp'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
const topology = require('world-atlas/countries-110m.json')

const ROUND_DURATION = 5 * 60 * 1000
const expiryTimersKey = Symbol.for('joa-king.geocapi.expiry-timers')
const mapWidth = 1200
const mapHeight = 650
const provinceQuestions = [
  { place: 'la provincia de Buenos Aires', answers: ['La Plata'] },
  { place: 'la provincia de Catamarca', answers: ['San Fernando del Valle de Catamarca', 'Catamarca'] },
  { place: 'la provincia del Chaco', answers: ['Resistencia'] },
  { place: 'la provincia del Chubut', answers: ['Rawson'] },
  { place: 'la provincia de Córdoba', answers: ['Córdoba'] },
  { place: 'la provincia de Corrientes', answers: ['Corrientes'] },
  { place: 'la provincia de Entre Ríos', answers: ['Paraná'] },
  { place: 'la provincia de Formosa', answers: ['Formosa'] },
  { place: 'la provincia de Jujuy', answers: ['San Salvador de Jujuy', 'Jujuy'] },
  { place: 'la provincia de La Pampa', answers: ['Santa Rosa'] },
  { place: 'la provincia de La Rioja', answers: ['La Rioja'] },
  { place: 'la provincia de Mendoza', answers: ['Mendoza'] },
  { place: 'la provincia de Misiones', answers: ['Posadas'] },
  { place: 'la provincia del Neuquén', answers: ['Neuquén'] },
  { place: 'la provincia de Río Negro', answers: ['Viedma'] },
  { place: 'la provincia de Salta', answers: ['Salta'] },
  { place: 'la provincia de San Juan', answers: ['San Juan'] },
  { place: 'la provincia de San Luis', answers: ['San Luis'] },
  { place: 'la provincia de Santa Cruz', answers: ['Río Gallegos'] },
  { place: 'la provincia de Santa Fe', answers: ['Santa Fe'] },
  { place: 'la provincia de Santiago del Estero', answers: ['Santiago del Estero'] },
  { place: 'la provincia de Tierra del Fuego, Antártida e Islas del Atlántico Sur', answers: ['Ushuaia'] },
  { place: 'la provincia de Tucumán', answers: ['San Miguel de Tucumán', 'Tucumán'] },
]

const normalizeAnswer = (value) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .replace(/['’‘ʼ`]/gu, '')
  .toLocaleLowerCase('es')
  .replace(/[^\p{L}\p{N}]+/gu, ' ')
  .trim()

const countryQuestions = countries
  .filter((country) => country?.name?.common && Array.isArray(country.capital) && country.capital.length)
  .map((country) => ({
    place: country.translations?.spa?.common || country.name.common,
    answers: country.capital.filter((capital) => typeof capital === 'string' && capital.trim()),
  }))
  .filter((question) => question.answers.length)

const mapFeatures = feature(topology, topology.objects.countries).features
const mapCountryIds = new Set(mapFeatures.map((country) => String(country.id).padStart(3, '0')))
const mapCountries = countries
  .filter((country) => country.ccn3 && mapCountryIds.has(String(country.ccn3).padStart(3, '0')))
  .map((country) => ({
    id: String(country.ccn3).padStart(3, '0'),
    place: country.translations?.spa?.common || country.name.common,
    answers: [...new Set([
      country.translations?.spa?.common,
      country.name.common,
      country.name.official,
      ...Object.values(country.name.native || {}).flatMap((name) => [name.common, name.official]),
      ...(country.altSpellings || []),
    ].filter((answer) => typeof answer === 'string' && answer.trim()))],
  }))
  .filter((country) => country.answers.length)

const createMapImage = async (targetCountryId) => {
  const projection = geoEquirectangular().fitExtent(
    [[32, 90], [mapWidth - 32, mapHeight - 35]],
    { type: 'FeatureCollection', features: mapFeatures },
  )
  const path = geoPath(projection)
  const countryPaths = mapFeatures.map((country) => {
    const id = String(country.id).padStart(3, '0')
    const fill = id === targetCountryId ? '#ffb703' : '#24415f'
    return `<path d="${path(country)}" fill="${fill}" stroke="#d7e4f2" stroke-width="0.8"/>`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${mapWidth}" height="${mapHeight}" viewBox="0 0 ${mapWidth} ${mapHeight}">
    <rect width="100%" height="100%" fill="#101b2c"/>
    <text x="600" y="46" fill="#ffffff" font-family="Arial,sans-serif" font-size="29" font-weight="700" text-anchor="middle">GEOMUNDI · ¿QUÉ PAÍS ESTÁ MARCADO?</text>
    ${countryPaths}
    <rect x="500" y="590" width="200" height="32" rx="16" fill="#ffb703"/>
    <text x="600" y="612" fill="#101b2c" font-family="Arial,sans-serif" font-size="16" font-weight="700" text-anchor="middle">PAÍS SEÑALADO</text>
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

const getExpiryTimers = () => {
  if (!(global[expiryTimersKey] instanceof Map)) global[expiryTimersKey] = new Map()
  return global[expiryTimersKey]
}

const expireRound = async (conn, chat, groupId, timerKey, roundId, roundKey = 'geocapiRound') => {
  const round = chat[roundKey]
  if (!round || round.id !== roundId || round.status !== 'active') return
  round.status = 'expired'
  round.finishedAt = Date.now()
  const timer = getExpiryTimers().get(timerKey)
  if (timer) clearTimeout(timer)
  getExpiryTimers().delete(timerKey)
  await global.db.write()
  const message = round.game === 'geomundi'
    ? '⏰ Se terminó el tiempo de la ronda de Geomundi. ¡Habrá otra oportunidad!'
    : `⏰ Se terminó el tiempo de la ronda. No diré la respuesta, pero empezaba con la letra *${round.answerInitial}*. ¡La próxima sale!`
  await conn.sendMessage(groupId, { text: message })
}

const scheduleExpiry = (conn, chat, groupId, timerKey, round, roundKey = 'geocapiRound') => {
  const timers = getExpiryTimers()
  const previous = timers.get(timerKey)
  if (previous) clearTimeout(previous)
  const timer = setTimeout(() => {
    expireRound(conn, chat, groupId, timerKey, round.id, roundKey).catch((error) => {
      console.error(`[${round.game === 'geomundi' ? 'GEOMUNDI' : 'GEOCAPI'}] No se pudo cerrar la ronda:`, error?.stack || error)
    })
  }, Math.max(0, round.endsAt - Date.now()))
  timer.unref?.()
  timers.set(timerKey, timer)
}

const pickQuestion = () => {
  const questions = [...countryQuestions, ...provinceQuestions]
  return questions[Math.floor(Math.random() * questions.length)]
}

const handler = async (m, { conn, command, chat }) => {
  if (!['geocapi', 'geomundi'].includes(command)) return
  if (!m.isGroup) return m.reply('🌍 Este juego se puede iniciar dentro de un grupo.')

  const game = command
  const roundKey = game === 'geocapi' ? 'geocapiRound' : 'geomundiRound'
  const previousRound = chat[roundKey]
  const timerKey = `${conn.user?.jid || conn.user?.id}::${m.chat}::${game}`
  if (previousRound?.status === 'active' && previousRound.endsAt > Date.now()) {
    return m.reply(`🌍 Ya hay una ronda de ${game} en curso. ¡Respondan citando el mensaje del juego!`)
  }
  if (previousRound?.status === 'active') {
    await expireRound(conn, chat, m.chat, timerKey, previousRound.id, roundKey)
  }

  const question = game === 'geocapi'
    ? pickQuestion()
    : mapCountries[Math.floor(Math.random() * mapCountries.length)]
  const round = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    game,
    place: question.place,
    answers: question.answers,
    answerInitial: Array.from(question.place)[0].toLocaleUpperCase('es'),
    status: 'active',
    endsAt: Date.now() + ROUND_DURATION,
    messageId: '',
  }
  const sentMessage = game === 'geocapi'
    ? await conn.sendMessage(m.chat, {
      text: `🌍 *GEOCAPI*\n\n¿Cuál es la capital de *${question.place}*?\n\n⏳ Tienen 5 minutos. Respondan citando este mensaje.`,
    }, { quoted: m })
    : await conn.sendMessage(m.chat, {
      image: await createMapImage(question.id),
      caption: '🗺️ *GEOMUNDI*\n\n¿Qué país está marcado en amarillo?\n\n⏳ Tienen 5 minutos. Respondan citando este mapa.',
    }, { quoted: m })
  round.messageId = sentMessage?.key?.id || ''
  chat[roundKey] = round
  await global.db.write()
  scheduleExpiry(conn, chat, m.chat, timerKey, round, roundKey)
}

handler.before = async (m, { conn, chat, user }) => {
  if (!m.isGroup || !m.quoted || !chat) return
  const activeRounds = [
    ['geocapiRound', chat.geocapiRound],
    ['geomundiRound', chat.geomundiRound],
  ]
  const activeRound = activeRounds.find(([, round]) =>
    round?.status === 'active' && m.quoted.id === round.messageId
  )
  if (!activeRound) return
  const [roundKey, round] = activeRound
  const game = round.game === 'geomundi' ? 'geomundi' : 'geocapi'
  const timerKey = `${conn.user?.jid || conn.user?.id}::${m.chat}::${game}`

  if (round.endsAt <= Date.now()) {
    await expireRound(conn, chat, m.chat, timerKey, round.id, roundKey)
    return true
  }

  const answer = normalizeAnswer(m.text)
  if (!answer) return true
  if (!round.answers.some((candidate) => normalizeAnswer(candidate) === answer)) {
    await m.react('❌')
    return true
  }

  round.status = 'won'
  round.winner = m.sender
  round.finishedAt = Date.now()
  const timer = getExpiryTimers().get(timerKey)
  if (timer) clearTimeout(timer)
  getExpiryTimers().delete(timerKey)

  const winner = global.db.data.users[m.sender] || (global.db.data.users[m.sender] = {})
  const reward = game === 'geomundi' ? 500 : 400
  winner.exp = (Number.isFinite(Number(winner.exp)) ? Number(winner.exp) : 0) + reward
  await global.db.write()
  await conn.sendMessage(m.chat, {
    text: `🎉 ¡Correcto, @${m.sender.split('@')[0]}! Conseguiste *+${reward} de aura*. 🌟`,
    mentions: [m.sender],
  }, { quoted: m })
  return true
}

handler.init = (conn) => {
  const botJid = String(conn?.user?.jid || conn?.user?.id || '')
  if (!botJid) return
  const prefix = `${botJid}::`
  for (const [storedChatId, chat] of Object.entries(global.db?.data?.chats || {})) {
    if (!storedChatId.startsWith(prefix) || !storedChatId.slice(prefix.length).endsWith('@g.us')) continue
    for (const [roundKey, round] of [['geocapiRound', chat?.geocapiRound], ['geomundiRound', chat?.geomundiRound]]) {
      if (round?.status === 'active') {
        scheduleExpiry(conn, chat, storedChatId.slice(prefix.length), `${storedChatId}::${round.game || 'geocapi'}`, round, roundKey)
      }
    }
  }
}

handler.help = ['geocapi', 'geomundi']
handler.tags = ['games']
handler.command = ['geocapi', 'geomundi']
handler.group = true

export default handler
