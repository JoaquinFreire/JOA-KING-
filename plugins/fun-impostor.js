import { createRequire } from 'module'
import Jimp from 'jimp'

const require = createRequire(import.meta.url)
const catalog = require('../data/impostor-palabras.json')

const pick = (items) => items[Math.floor(Math.random() * items.length)]
const shuffle = (items) => {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}
const normalize = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
const normalizeWord = (value = '') => normalize(value).replace(/\s+/g, ' ')
const mention = (jid) => '@' + String(jid).split('@')[0].split(':')[0]
const getChatState = (chat) => global.db.data.chats[chat] || (global.db.data.chats[chat] = {})
const save = async () => global.db.write?.()
const announce = (conn, chat, text, mentions = []) => conn.sendMessage(chat, { text, mentions })
const roleFonts = Promise.all([
  Jimp.loadFont(Jimp.FONT_SANS_64_WHITE),
  Jimp.loadFont(Jimp.FONT_SANS_32_WHITE),
  Jimp.loadFont(Jimp.FONT_SANS_16_WHITE)
])
const wrapCardText = (text, font, width) => {
  const lines = []
  let line = ''
  for (const word of String(text).split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word
    if (Jimp.measureText(font, candidate) <= width) line = candidate
    else {
      if (line) lines.push(line)
      line = word
    }
  }
  if (line) lines.push(line)
  return lines.join('\n')
}
const makeRoleCard = async ({ isImpostor, category, word, code, round }) => {
  const [titleFont, bodyFont, smallFont] = await roleFonts
  const width = 720
  const height = 900
  const card = await Jimp.create(width, height, 0x080b16ff)
  card.scan(0, 0, width, height, (_x, y, index) => {
    const shade = Math.round(12 + 22 * y / height)
    card.bitmap.data[index] = shade
    card.bitmap.data[index + 1] = shade + 3
    card.bitmap.data[index + 2] = shade + 18
  })
  const accentColor = isImpostor ? 0xe34b65ff : 0x48a9e6ff
  const accent = await Jimp.create(8, 760, accentColor)
  card.composite(accent, 48, 65)
  card.print(smallFont, 86, 82, 'JOA-KING  /  EL IMPOSTOR')
  card.print(titleFont, 86, 190, isImpostor ? 'IMPOSTOR' : 'CIVIL', 550, 90)
  card.print(bodyFont, 86, 305, isImpostor ? 'Tu identidad es secreta.' : 'Esta es tu palabra secreta.', 550, 55)
  const secret = isImpostor ? `Categoría: ${category}` : word
  const secretLines = wrapCardText(secret, bodyFont, 530)
  const secretHeight = Math.max(90, secretLines.split('\n').length * 44 + 24)
  const panel = await Jimp.create(550, secretHeight, isImpostor ? 0x351521ff : 0x102b43ff)
  card.composite(panel, 86, 390)
  card.print(bodyFont, 104, 410, { text: secretLines, alignmentX: Jimp.HORIZONTAL_ALIGN_CENTER, alignmentY: Jimp.VERTICAL_ALIGN_MIDDLE }, 514, secretHeight - 35)
  const instruction = isImpostor
    ? 'Mézclate con el grupo, escucha las pistas e intenta deducir la palabra.'
    : 'Da pistas sin decir la palabra y descubre quién no la conoce.'
  const instructionText = wrapCardText(instruction, smallFont, 540)
  card.print(smallFont, 86, 550, { text: instructionText, alignmentX: Jimp.HORIZONTAL_ALIGN_LEFT }, 550, 100)
  card.print(smallFont, 86, 790, `SALA ${code}  /  RONDA ${round}`)
  card.quality(78)
  return card.getBufferAsync(Jimp.MIME_JPEG)
}
const getMentionTargets = async (m, conn, text) => {
  const context = m.msg?.contextInfo?.mentionedJid || m.message?.extendedTextMessage?.contextInfo?.mentionedJid || []
  const quoted = m.quoted ? await m.quoted.sender : ''
  const parsed = typeof conn.parseMention === 'function' ? conn.parseMention(text || '') : []
  const initial = [...(Array.isArray(context) ? context : []), ...(Array.isArray(parsed) ? parsed : [])]
  const direct = initial.length ? [] : await m.mentionedJid
  return [...new Set([...initial, ...(Array.isArray(direct) ? direct : []), quoted]
    .filter(Boolean).map((jid) => conn.decodeJid?.(jid) || jid))]
}
const normalizeIdentity = (value, conn) => {
  if (!value) return ''
  const raw = String(value)
  if (raw.includes('@')) return conn?.decodeJid?.(raw) || raw
  const digits = raw.replace(/\D/g, '')
  return digits ? `${digits}@s.whatsapp.net` : ''
}
const jidAliases = (jid, message, userGroup, conn) => [...new Set([
  jid, message?.sender, message?.key?.participant, message?.key?.participantAlt,
  message?.key?.senderPn, message?.key?.remoteJidAlt,
  userGroup?.id, userGroup?.jid, userGroup?.lid, userGroup?.phoneNumber
].filter(Boolean).map((value) => normalizeIdentity(value, conn)).filter(Boolean))]
const rememberPlayer = (game, player, aliases = []) => {
  game.playerAliases = game.playerAliases || {}
  game.playerAliases[player] = [...new Set([...(game.playerAliases[player] || []), player, ...aliases].filter(Boolean))]
}
const resolveGamePlayer = (game, candidates = [], participants = []) => {
  const ids = new Set(candidates.filter(Boolean).map((value) => normalizeIdentity(value, null)).filter(Boolean))
  for (const participant of participants || []) {
    const participantIds = [participant.id, participant.jid, participant.lid, participant.phoneNumber].filter(Boolean).map((value) => normalizeIdentity(value, null)).filter(Boolean)
    if (participantIds.some((id) => ids.has(id))) for (const id of participantIds) ids.add(id)
  }
  return (game?.players || []).find((player) => player === [...ids][0] || (game.playerAliases?.[player] || [player]).some((id) => ids.has(id))) || null
}
const getWaMentionJid = (game, player, participants = []) => {
  const aliases = new Set((game?.playerAliases?.[player] || [player]).map((value) => normalizeIdentity(value, null)))
  const participant = (participants || []).find((member) => [member.id, member.jid, member.lid, member.phoneNumber]
    .filter(Boolean).map((value) => normalizeIdentity(value, null)).some((value) => aliases.has(value)))
  if (!participant) return player
  const ids = [participant.phoneNumber, participant.jid, participant.id, participant.lid]
    .filter(Boolean).map((value) => normalizeIdentity(value, null))
  return ids.find((jid) => jid.endsWith('@s.whatsapp.net')) || ids[0] || player
}
const mentionLine = (jid) => '@' + String(jid).split('@')[0].split(':')[0]
const deliverRoleCard = async (m, { conn, code, once = false, participants = [], userGroup = {} }) => {
  const sender = conn.decodeJid?.(m.sender) || m.sender
  const senderAliases = jidAliases(sender, m, userGroup, conn)
  const destination = m.chat || sender
  const found = Object.values(global.db.data.chats || {}).map((state) => state?.impostorGame)
    .find((item) => String(item?.code) === String(code) && item.phase !== 'lobby')
  if (!found) {
    console.log('[IMPOSTOR-ROLE-DM] active room not found; code=' + code + '; sender-domain=' + (sender.split('@')[1] || 'unknown'))
    return conn.sendMessage(destination, { text: 'No hay una partida activa con ese codigo. Revisa los cuatro numeros del grupo.' })
  }
  let player = resolveGamePlayer(found, senderAliases, participants)
  let roomParticipants = participants.length ? participants : conn.chats?.[found.chat]?.metadata?.participants || []
  if ((!player || !senderAliases.some((jid) => jid.endsWith('@s.whatsapp.net'))) && typeof conn.groupMetadata === 'function') {
    const metadata = await conn.groupMetadata(found.chat).catch(() => null)
    roomParticipants = metadata?.participants || roomParticipants
    if (!player) player = resolveGamePlayer(found, senderAliases, roomParticipants)
  }
  if (!player) {
    console.log('[IMPOSTOR-ROLE-DM] room found but player identity did not match; room=' + found.chat + '; aliases=' + senderAliases.map((jid) => jid.split('@')[1] || 'unknown').join(','))
    return conn.sendMessage(destination, { text: 'La partida esta activa, pero no pude vincular este privado con un jugador. Volve a abrir el enlace publicado en el grupo.' })
  }
  try {
    const isImpostor = player === found.impostor
    let result
    if (once) {
      const categoryHint = isImpostor && found.randomCategoryHint
        ? `Una de estas categorías: ${(found.categoryOptions || [found.category]).join(' · ')}`
        : found.category
      const image = await makeRoleCard({ isImpostor, category: categoryHint, word: found.word, code: found.code, round: found.round })
      const imageBuffer = Buffer.isBuffer(image) ? image : Buffer.from(image)
      result = await conn.sendMessage(destination, {
        image: imageBuffer,
        caption: '🎭 Tu carta secreta. Ábrela una sola vez y guarda tu rol en secreto.',
        viewOnce: true
      })
    } else {
      const roleText = isImpostor
        ? `🎭 *TU CARTA SECRETA · SALA #${found.code}*\n\n⚠️ Sos *EL IMPOSTOR*. La palabra pertenece a ${found.randomCategoryHint ? `una de estas categorías: *${(found.categoryOptions || [found.category]).join(' · ')}*` : `la categoría *${found.category}*`}.\n\nMezclate con el grupo, escucha las pistas e intenta deducir la palabra. Este mensaje se elimina en 10 segundos.`
        : `🎭 *TU CARTA SECRETA · SALA #${found.code}*\n\n🟦 Sos *CIVIL*. La palabra secreta es: *${found.word}*.\n\nDa pistas sin decirla y descubre quién no la conoce. Este mensaje se elimina en 10 segundos.`
      result = await conn.sendMessage(destination, { text: roleText })
      if (result?.key?.id) {
        const timer = setTimeout(() => {
          conn.sendMessage(destination, { delete: result.key }).catch((error) =>
            console.warn('[IMPOSTOR-ROLE-DM] no se pudo borrar la explicación:', error?.message || error)
          )
        }, 10_000)
        timer.unref?.()
      }
    }
    if (!result?.key?.id) console.warn('[IMPOSTOR-ROLE-DM] sendMessage no devolvió el ID de un mensaje saliente.')
    console.log('[IMPOSTOR-ROLE-DM] sendMessage returned; room=' + found.chat + '; reply-chat-domain=' + (destination.split('@')[1] || 'unknown') + '; message-id=' + (result?.key?.id || 'missing'))
    return result
  } catch (error) {
    console.error('[IMPOSTOR-ROLE-DM] image send failed:', error?.stack || error)
    try { return await conn.sendMessage(destination, { text: 'No pude enviar tu carta. Revisa los logs del bot y vuelve a intentarlo.' }) }
    catch (sendError) { console.error('[IMPOSTOR-ROLE-DM] notice send failed:', sendError?.stack || sendError) }
  }
}
const getCustomCatalog = () => global.db.data.impostorCustomCatalog || (global.db.data.impostorCustomCatalog = {})
const getBlockedWords = () => global.db.data.impostorBlockedWords || (global.db.data.impostorBlockedWords = [])
const getCategoryNames = () => [...new Set([...Object.keys(catalog), ...Object.keys(getCustomCatalog())])]
const resolveCategory = (input) => getCategoryNames().find((category) => normalize(category) === normalize(input))
const getCategoryWords = (category) => {
  const blocked = new Set(getBlockedWords())
  return [...new Set([...(catalog[category] || []), ...(getCustomCatalog()[category] || [])]
    .map((word) => String(word).trim()).filter((word) => word && !blocked.has(normalizeWord(word))))]
}
const nextWord = (category) => {
  const words = getCategoryWords(category)
  if (!words.length) {
    category = pick(getCategoryNames().filter((name) => getCategoryWords(name).length))
  }
  const pool = getCategoryWords(category)
  const history = global.db.data.impostorWordHistory || (global.db.data.impostorWordHistory = {})
  const used = new Set(history[category] || [])
  let available = pool.filter((word) => !used.has(word))
  if (!available.length) {
    history[category] = []
    available = pool
  }
  const word = pick(available)
  history[category] = [...(history[category] || []), word]
  return word
}
const resetLobby = (game) => {
  game.phase = 'lobby'
  game.players = [...(game.roomPlayers || game.players)]
  game.impostor = null
  game.round = 0
  game.order = []
  game.turn = 0
  game.said = []
  game.votes = {}
  if (!getCategoryWords(game.category).length) game.category = pick(getCategoryNames().filter((name) => getCategoryWords(name).length))
  game.word = nextWord(game.category)
}
const startRound = (game) => {
  game.round += 1
  game.order = shuffle(game.players)
  game.turn = 0
  game.said = []
  game.votes = {}
  game.phase = 'clues'
}

let handler = async (m, { conn, text = '', command = '', isAdmin = false, isROwner = false, isOwner = false, isPrimaryOwner = false, participants = [], userGroup = {}, hasRoleCommandAccess }) => {
  if (m.__impostorRoleHandled) return
  if (['add', 'del'].includes(normalize(command)) && /^rol(?:\s|$)/i.test(String(text || '').trim())) return
  const [actionRaw = '', ...rest] = text.trim().split(/\s+/)
  const action = normalize(actionRaw)
  const argument = rest.join(' ').trim()
  if (normalize(command) === 'list' && ['rol', 'roles'].includes(action)) return
  const sender = conn.decodeJid?.(m.sender) || m.sender
  const senderAliases = jidAliases(sender, m, userGroup, conn)
  if (normalize(command) === 'imgonce') {
    if (!m.isGroup) return m.reply('Usa *%imgonce* dentro del grupo donde quieras probar la imagen.')
    try {
      const result = await conn.sendMessage(m.chat, {
        image: { url: './img/profile-placeholder.png' },
        caption: 'Prueba tecnica de imagen de una sola visualizacion.',
        viewOnce: true
      })
      console.log('[IMPOSTOR-IMGONCE] payload URL enviado al grupo=' + m.chat + '; source=./img/profile-placeholder.png; message-id=' + (result?.key?.id || 'missing'))
      return result
    } catch (error) {
      console.error('[IMPOSTOR-IMGONCE] fallo el envio de prueba:', error?.stack || error)
      return m.reply('No pude enviar la imagen de prueba. Revisa los logs del bot.')
    }
  }
  if (['rol', 'role'].includes(action)) {
    if (m.isGroup) return m.reply('Pídeme el rol por privado con *%impostor rol 4545* (usa el código sin #).')
    const code = (argument.match(/#?(\d{4})/) || [])[1]
    if (!code) return m.reply('Escribe el codigo de cuatro numeros, por ejemplo *%impostor rol 4545*.')
    const roleOptions = argument.replace(/^#?\d{4}/, '').trim().split(/\s+/).filter(Boolean)
    if (roleOptions.some((option) => normalize(option) !== 'once')) return m.reply('Usa *%impostor rol 4545* para recibir la explicación por 10 segundos o agrega *once* para recibir la imagen de una sola vista.')
    return deliverRoleCard(m, { conn, code, once: roleOptions.includes('once'), participants, userGroup })
  }

  if (!m.isGroup) return m.reply('El juego se organiza en un grupo. Para consultar un rol, escribe *%impostor rol 4545* aquí en privado.')

  const chatState = getChatState(m.chat)
  let game = chatState.impostorGame
  const botOwner = isROwner || isOwner || isPrimaryOwner
  const canManage = (currentGame) => Boolean(currentGame && (sender === currentGame.creator || resolveGamePlayer(currentGame, senderAliases, participants) === currentGame.creator || isAdmin || botOwner))

  if (['add', 'list', 'del'].includes(normalize(command))) {
    const topCommand = normalize(command)
    const canEditCatalog = isAdmin || botOwner || hasRoleCommandAccess?.(command)
    if (topCommand === 'list' && action === 'impostorc') {
      const categories = getCategoryNames().map((category) => `• *${category}* — ${getCategoryWords(category).length} entradas`)
      return m.reply(`📚 *CATEGORÍAS DEL IMPOSTOR*\n\n${categories.join('\n')}\n\nPara crear una: *%add impostorc <nombre>*. Para agregar palabras: *%add impostor <palabra o frase> + <categoría>*.\nTotal: *${categories.length} categorías*.`)
    }
    if (topCommand === 'add' && action === 'impostorc') {
      if (!canEditCatalog) return m.reply('Solo los admins del grupo y el owner pueden crear categorías del catálogo.')
      if (!argument) return m.reply('Indica el nombre: *%add impostorc <nombre de categoría>*.')
      if (argument.length > 50) return m.reply('El nombre de la categoría debe tener 50 caracteres o menos.')
      if (resolveCategory(argument)) return m.reply('Esa categoría ya existe. Revisa *%list impostorc*.')
      getCustomCatalog()[argument] = []
      await save()
      return m.reply(`✅ Categoría *${argument}* creada. Ahora agrega palabras con *%add impostor <palabra o frase> + ${argument}*.`)
    }
    if (topCommand === 'add' && action === 'impostor') {
      if (!canEditCatalog) return m.reply('Solo los admins del grupo y el owner pueden agregar palabras al catálogo.')
      const separator = argument.indexOf('+')
      if (separator < 1) return m.reply('Usa: *%add impostor <palabra o frase> + <categoría>*.')
      const word = argument.slice(0, separator).trim()
      const requestedCategory = argument.slice(separator + 1).trim()
      const category = resolveCategory(requestedCategory)
      if (!word || !requestedCategory) return m.reply('Completa la palabra o frase y la categoría: *%add impostor <palabra o frase> + <categoría>*.')
      if (word.length > 120) return m.reply('La palabra o frase puede tener hasta 120 caracteres.')
      if (!category) return m.reply(`No existe la categoría *${requestedCategory}*. Créala primero con *%add impostorc ${requestedCategory}*.`)
      if (getCategoryWords(category).some((entry) => normalizeWord(entry) === normalizeWord(word))) return m.reply(`*${word}* ya existe en el catálogo de *${category}*.`)
      getBlockedWords().splice(0, getBlockedWords().length, ...getBlockedWords().filter((entry) => entry !== normalizeWord(word)))
      const custom = getCustomCatalog()
      custom[category] = custom[category] || []
      custom[category].push(word)
      await save()
      return m.reply(`✅ Se agregó *${word}* a la categoría *${category}*.`)
    }
    if (topCommand === 'del' && action === 'impostor') {
      if (!canEditCatalog) return m.reply('Solo los admins del grupo y el owner pueden eliminar palabras del catálogo.')
      if (!argument) return m.reply('Indica la palabra o frase completa: *%del impostor <palabra o frase>*.')
      const key = normalizeWord(argument)
      const categories = getCategoryNames().filter((category) => getCategoryWords(category).some((word) => normalizeWord(word) === key))
      if (!categories.length) return m.reply(`No encontré *${argument}* en el catálogo.`)
      const custom = getCustomCatalog()
      for (const category of categories) custom[category] = (custom[category] || []).filter((word) => normalizeWord(word) !== key)
      const blocked = getBlockedWords()
      if (!blocked.includes(key)) blocked.push(key)
      await save()
      return m.reply(`🗑️ Se eliminó *${argument}* de ${categories.map((category) => `*${category}*`).join(', ')}.`)
    }
    return
  }

  if (['crear', 'create'].includes(action)) {
    if (game) return m.reply('🚪 Ya hay una sala abierta en este grupo: #' + game.code + '. Usa %impostor entrar o espera a que termine.')
    const requested = normalize(argument)
    const aliases = { animal: 'animales', objeto: 'objetos', persona: 'profesiones', personas: 'profesiones', profesion: 'profesiones', comida: 'comidas', vehiculo: 'vehiculos', lugar: 'lugares', lugares: 'lugares', pais: 'lugares', provincia: 'lugares', provincias: 'lugares', ciudad: 'lugares', ciudades: 'lugares' }
    const available = getCategoryNames().filter((name) => getCategoryWords(name).length)
    const randomCategoryHint = requested === 'random'
    const chosen = randomCategoryHint || !requested ? null : resolveCategory(aliases[requested] || requested)
    if (requested && !randomCategoryHint && !chosen) return m.reply(`No conozco *${argument}*. Usa *%list impostorc* para ver las categorías o *%impostor crear random* para el modo sorpresa.`)
    if (chosen && !getCategoryWords(chosen).length) return m.reply(`La categoría *${chosen}* todavía no tiene palabras. Usa otra categoría o agrega entradas con *%add impostor <palabra> + ${chosen}*.`)
    const category = chosen || pick(available)
    const categoryOptions = randomCategoryHint
      ? [...new Set([category, ...shuffle(available.filter((name) => name !== category)).slice(0, 2)])]
      : []
    const activeCodes = new Set(Object.values(global.db.data.chats || {}).map((state) => state?.impostorGame?.code).filter(Boolean))
    let code
    do { code = String(Math.floor(1000 + Math.random() * 9000)) } while (activeCodes.has(code))
    game = { code, chat: m.chat, creator: sender, category, randomCategoryHint, categoryOptions, word: nextWord(category), players: [sender], roomPlayers: [sender], playerAliases: {}, phase: 'lobby', round: 0, order: [], turn: 0, said: [], votes: {}, impostor: null, createdAt: Date.now() }
    rememberPlayer(game, sender, senderAliases)
    chatState.impostorGame = game
    await save()
    const categoryNotice = randomCategoryHint
      ? 'en modo *random* (el impostor recibirá tres categorías posibles)'
      : `en la categoría *${category}*${!requested ? ' (elegida al azar)' : ''}`
    return m.reply(`🎭 Se creó la sala *#${code}* ${categoryNotice}. Ya estás jugando. Invita al grupo con *%impostor entrar*; hacen falta 3 jugadores para iniciar.`)
  }

  if (['entrar', 'unirme', 'join'].includes(action)) {
    if (!game || game.phase !== 'lobby') return m.reply('No hay una sala esperando jugadores en este grupo. Crea una con %impostor crear.')
    if (resolveGamePlayer(game, senderAliases, participants)) return m.reply('Ya estás en la sala.')
    game.players.push(sender)
    rememberPlayer(game, sender, senderAliases)
    game.roomPlayers = game.roomPlayers || [...game.players.filter((player) => player !== sender)]
    if (!game.roomPlayers.includes(sender)) game.roomPlayers.push(sender)
    await save()
    return announce(conn, m.chat, '🕯️ ' + mentionLine(getWaMentionJid(game, sender, participants)) + ' entra en la sala *#' + game.code + '*. Jugadores: *' + game.players.length + '*.' + (game.players.length >= 3 ? ' El creador ya puede iniciar.' : ' Faltan jugadores.'), [getWaMentionJid(game, sender, participants)])
  }

  if (['salir', 'leave'].includes(action)) {
    if (!game || game.phase !== 'lobby') return m.reply('No hay una sala abierta para salir.')
    const player = resolveGamePlayer(game, senderAliases, participants)
    if (!player) return m.reply('No formas parte de esta sala.')
    game.roomPlayers = (game.roomPlayers || game.players).filter((jid) => jid !== player)
    game.players = game.players.filter((jid) => jid !== player)
    await save()
    return m.reply(mentionLine(getWaMentionJid(game, player, participants)) + ' salió de la sala. Quedan *' + game.players.length + '* jugadores.')
  }

  if (action === 'agregar' || action === 'quitar') {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede administrar jugadores.')
    if (action === 'agregar' && game.phase !== 'lobby') return m.reply('Solo puedes agregar jugadores cuando la sala espera una partida nueva.')
    const targets = await getMentionTargets(m, conn, text)
    const target = resolveGamePlayer(game, targets, participants) || targets[0]
    if (!target) return m.reply('Menciona a la persona o responde a uno de sus mensajes.')
    game.roomPlayers = game.roomPlayers || [...game.players]
    if (action === 'agregar') {
      if (game.roomPlayers.includes(target)) return m.reply('Esa persona ya está en la sala.')
      game.roomPlayers.push(target)
      game.players = [...game.roomPlayers]
      const member = participants.find((item) => [item.id, item.jid, item.lid, item.phoneNumber].some((id) => targets.includes(id)))
      rememberPlayer(game, target, [...targets, ...jidAliases(target, null, member, conn)])
      await save()
      const waTarget = getWaMentionJid(game, target, participants)
      return announce(conn, m.chat, mentionLine(waTarget) + ' fue agregado a la sala *#' + game.code + '*. Ya son *' + game.players.length + '*.', [waTarget])
    }
    if (!game.roomPlayers.includes(target)) return m.reply('Esa persona no forma parte de esta sala.')
    const wasAlive = game.players.includes(target)
    const wasImpostor = game.phase !== 'lobby' && game.impostor === target
    game.roomPlayers = game.roomPlayers.filter((jid) => jid !== target)
    game.players = game.players.filter((jid) => jid !== target)
    let message = mentionLine(getWaMentionJid(game, target, participants)) + ' fue quitado de la sala *#' + game.code + '*.'
    if (game.phase === 'voting' || (game.phase === 'clues' && wasImpostor) || (game.phase === 'clues' && wasAlive && game.players.length < 3)) {
      resetLobby(game)
      message += '\nLa sala quedó lista para una nueva partida con una palabra nueva.'
    } else if (game.phase === 'clues' && wasAlive) {
      const removedAt = game.order.indexOf(target)
      if (removedAt >= 0) { game.order.splice(removedAt, 1); if (removedAt < game.turn) game.turn -= 1 }
      if (game.turn >= game.order.length) { game.phase = 'voting'; game.votes = {}; message += '\nTerminaron las pistas: es hora de votar.' }
      else message += '\nAhora le toca a ' + mentionLine(getWaMentionJid(game, game.order[game.turn], participants)) + '.'
    }
    await save()
    const mentions = [getWaMentionJid(game, target, participants), ...(game.phase === 'clues' ? [getWaMentionJid(game, game.order[game.turn], participants)] : [])]
    return announce(conn, m.chat, message, mentions)
  }

  if (action === 'skip') {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede cambiar la palabra.')
    resetLobby(game)
    await save()
    return m.reply('Se descartó la palabra. La sala conserva a sus jugadores; vuelvan a iniciar para recibir una palabra nueva.')
  }

  if (action === 'cambiar' && normalize(argument).startsWith('categoria')) {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (game.phase !== 'lobby') return m.reply('La categoría solo se cambia antes de iniciar o entre partidas.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede cambiar la categoría.')
    const requested = argument.replace(/^categoria\b/i, '').trim()
    const choices = getCategoryNames().filter((name) => getCategoryWords(name).length)
    const category = requested ? resolveCategory(requested) : pick(choices)
    if (requested && !category) return m.reply(`No conozco *${requested}*. Usa *%list impostorc* para ver las categorías.`)
    game.category = category
    game.randomCategoryHint = false
    game.categoryOptions = []
    game.word = nextWord(category)
    await save()
    return m.reply(`La sala *#${game.code}* ahora usa la categoría *${category}* y conserva a sus jugadores.`)
  }

  if (action === 'finalizar') {
    if (!game) return m.reply('No hay una sala abierta para finalizar.')
    if (!(isAdmin || botOwner || sender === game.creator)) return m.reply('Solo el creador, un admin o el owner puede finalizar la sala.')
    delete chatState.impostorGame
    await save()
    return m.reply('La sala *#' + game.code + '* fue finalizada.')
  }

  if (['iniciar', 'start'].includes(action)) {
    if (!game || game.phase !== 'lobby') return m.reply('No hay una sala lista para iniciar en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede iniciar la partida.')
    if (game.players.length < 3) return m.reply('Hacen falta al menos 3 jugadores y hay ' + game.players.length + '.')
    game.roomPlayers = game.roomPlayers || [...game.players]
    game.players = [...game.roomPlayers]
    game.impostor = pick(game.players)
    startRound(game)
    await save()
    const botJid = conn.decodeJid?.(conn.user?.jid || conn.user?.id || '') || conn.user?.jid || conn.user?.id || ''
    const botNumber = String(botJid).split('@')[0].split(':')[0].replace(/\D/g, '')
    const roleLink = botNumber ? `https://wa.me/${botNumber}?text=${encodeURIComponent(`%impostor rol ${game.code}`)}` : ''
    const orderMentions = game.order.map((jid) => getWaMentionJid(game, jid, participants))
    const orderText = orderMentions.map((jid, i) => (i + 1) + '. ' + mentionLine(jid)).join('\n')
    return announce(conn, m.chat, '*LA PARTIDA COMIENZA*\nSala *#' + game.code + '* en juego. Pídanme el rol por privado: *%impostor rol ' + game.code + '* (sin #).' + (roleLink ? '\nEnlace directo: ' + roleLink : '') + '\n\n*Ronda ' + game.round + ' · Orden de palabra*\n' + orderText + '\n\nCuando te toque, envía *%impostor decir <pista>*.', orderMentions)
  }

  if (['decir', 'say'].includes(action)) {
    if (!game || game.phase !== 'clues') return m.reply('No hay una ronda de pistas activa.')
    const player = resolveGamePlayer(game, senderAliases, participants)
    if (!player) return m.reply('No estás jugando esta partida.')
    if (!argument) return m.reply('Escribe una pista después de *%impostor decir*.')
    if (game.order[game.turn] !== player) {
      const nextPlayer = getWaMentionJid(game, game.order[game.turn], participants)
      return m.reply('Todavía no te toca. Ahora le toca a ' + mentionLine(nextPlayer) + '.', null, { mentions: [nextPlayer] })
    }
    game.said.push(player)
    game.turn += 1
    await save()
    if (game.turn < game.order.length) {
      const currentPlayer = getWaMentionJid(game, player, participants)
      const nextPlayer = getWaMentionJid(game, game.order[game.turn], participants)
      return announce(conn, m.chat, '🗣️ ' + mentionLine(currentPlayer) + ': _' + argument + '_\nAhora sigue ' + mentionLine(nextPlayer) + '.', [currentPlayer, nextPlayer])
    }
    game.phase = 'voting'
    game.votes = {}
    await save()
    const currentPlayer = getWaMentionJid(game, player, participants)
    const activeMentions = game.players.map((jid) => getWaMentionJid(game, jid, participants))
    return announce(conn, m.chat, '🗣️ ' + mentionLine(currentPlayer) + ': _' + argument + '_\n\n🗳️ Todos dejaron su pista. ¡Es hora de votar!\nUsen *%impostor votar @persona*. Cada jugador tiene un voto.', activeMentions)
  }

  if (['votar', 'vote'].includes(action)) {
    if (!game || game.phase !== 'voting') return m.reply('Todavía no es momento de votar.')
    const voter = resolveGamePlayer(game, senderAliases, participants)
    if (!voter) return m.reply('No estás jugando esta partida.')
    const targets = await getMentionTargets(m, conn, text)
    const target = resolveGamePlayer(game, targets, participants)
    if (!target) return m.reply('Menciona a alguien que siga en la partida: *%impostor votar @persona*.')
    if (target === voter) return m.reply('No puedes votarte a vos mismo.')
    if (game.votes[voter]) return m.reply('Tu voto ya está registrado. Cada jugador vota una sola vez.')
    game.votes[voter] = target
    await save()
    const submitted = Object.keys(game.votes).length
    if (submitted < game.players.length) return m.reply('🗳️ Voto registrado en secreto. Faltan *' + (game.players.length - submitted) + '* voto(s).')
    const tally = {}
    for (const vote of Object.values(game.votes)) tally[vote] = (tally[vote] || 0) + 1
    const highScore = Math.max(...Object.values(tally))
    const expelled = Object.keys(tally).filter((jid) => tally[jid] === highScore)
    game.votes = {}
    if (expelled.length > 1) {
      startRound(game)
      await save()
      const orderMentions = game.order.map((jid) => getWaMentionJid(game, jid, participants))
      return announce(conn, m.chat, '⚖️ *¡Empate!* Nadie queda fuera.\nLa tensión continúa… *Ronda ' + game.round + '*, nuevo orden:\n' + orderMentions.map((jid, i) => (i + 1) + '. ' + mentionLine(jid)).join('\n') + '\n\nSigan con *%impostor decir <pista>*.', orderMentions)
    }
    const eliminated = expelled[0]
    game.players = game.players.filter((jid) => jid !== eliminated)
    if (eliminated === game.impostor) {
      const word = game.word
      const eliminatedMention = getWaMentionJid(game, eliminated, participants)
      resetLobby(game)
      await save()
      return announce(conn, m.chat, '🔎 La votación señaló a ' + mentionLine(eliminatedMention) + '…\n\n☠️ *¡Era el impostor!*\n🎉 ¡Felicitaciones, equipo civil! Desenmascararon al infiltrado y salvaron la partida.\n🔐 La palabra era *' + word + '*.\n\nLa sala *#' + game.code + '* sigue abierta con sus jugadores. Hay una palabra nueva; usen *%impostor iniciar* para otra partida o *%impostor finalizar* para cerrarla.', [eliminatedMention, ...game.roomPlayers])
    }
    if (game.players.length === 2 && game.players.includes(game.impostor)) {
      const winner = game.impostor
      const word = game.word
      const eliminatedMention = getWaMentionJid(game, eliminated, participants)
      const winnerMention = getWaMentionJid(game, winner, participants)
      const user = global.db.data.users[winner] || (global.db.data.users[winner] = {})
      user.coin = (Number(user.coin) || 0) + 10000
      resetLobby(game)
      await save()
      return announce(conn, m.chat, '🔎 ' + mentionLine(eliminatedMention) + ' fue expulsado… era del equipo civil.\n\n☠️ Con solo dos personas en pie, el impostor ' + mentionLine(winnerMention) + ' controló la partida.\n🏆 *¡Gana el impostor!* +10.000 de aura para ' + mentionLine(winnerMention) + '.\n🔐 La palabra era *' + word + '*.\n\nLa sala *#' + game.code + '* sigue abierta con sus jugadores. Hay una palabra nueva; usen *%impostor iniciar* para otra partida o *%impostor finalizar* para cerrarla.', [eliminatedMention, winnerMention, ...game.roomPlayers])
    }
    startRound(game)
    await save()
    const orderMentions = game.order.map((jid) => getWaMentionJid(game, jid, participants))
    const eliminatedMention = getWaMentionJid(game, eliminated, participants)
    return announce(conn, m.chat, '🔎 ' + mentionLine(eliminatedMention) + ' fue expulsado… era del equipo civil.\n\nLa partida sigue. *Ronda ' + game.round + '*, nuevo orden:\n' + orderMentions.map((jid, i) => (i + 1) + '. ' + mentionLine(jid)).join('\n') + '\n\nSigan con *%impostor decir <pista>*.', [...orderMentions, eliminatedMention])
  }

  if (['estado', 'sala', 'status'].includes(action)) {
    if (!game) return m.reply('No hay una sala de impostor abierta en este grupo.')
    const categoryLine = game.phase === 'lobby'
      ? game.randomCategoryHint ? '\nCategoría: *random · opciones secretas para el impostor*' : '\nCategoría: *' + game.category + '*'
      : ''
    return announce(conn, m.chat, '🎭 *SALA #' + game.code + '*\nEstado: *' + (game.phase === 'lobby' ? 'esperando jugadores' : 'ronda ' + game.round) + '*' + categoryLine + '\n' + game.players.map(mention).join('\n'), game.players)
  }

  return m.reply('🎭 *EL IMPOSTOR*\n%impostor crear [categoría]\n%impostor entrar / salir\n%impostor iniciar\n%impostor rol código (en privado, sin #)\n%impostor decir <pista>\n%impostor votar @persona\n%impostor skip / quitar @persona / agregar @persona / finalizar\n%impostor estado\n%menuimpostor')
}

handler.help = ['impostor crear [categoría]', 'impostor entrar', 'impostor salir', 'impostor iniciar', 'impostor rol <código> [once] (privado, sin #)', 'impostor decir <pista>', 'impostor votar @persona', 'impostor cambiar categoria [categoría]', 'impostor skip', 'impostor quitar @persona', 'impostor agregar @persona', 'impostor finalizar', 'impostor estado', 'add impostor <palabra> + <categoría>', 'add impostorc <categoría>', 'list impostorc', 'del impostor <palabra>']
handler.tags = ['impostor']
handler.command = ['impostor', 'add', 'list', 'del', 'imgonce']
handler.before = async (m, { conn, participants = [], userGroup = {} }) => {
  if (m.isGroup || m.chat?.endsWith('@g.us') || m.__impostorRoleHandled) return
  const body = String(m.text || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim()
  const match = body.match(/^%+\s*impostor\s+(?:rol|role)\s+#?(\d{4})(?:\s+(once))?\s*$/i)
  if (!match) return
  m.__impostorRoleHandled = true
  return deliverRoleCard(m, { conn, code: match[1], once: Boolean(match[2]), participants, userGroup })
}
export default handler
