import catalog from '../data/impostor-palabras.json' with { type: 'json' }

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
const mention = (jid) => '@' + String(jid).split('@')[0]
const getChatState = (chat) => global.db.data.chats[chat] || (global.db.data.chats[chat] = {})
const save = async () => global.db.write?.()
const announce = (conn, chat, text, mentions = []) => conn.sendMessage(chat, { text, mentions })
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

let handler = async (m, { conn, text = '', command = '', isAdmin = false, isROwner = false, isOwner = false, isPrimaryOwner = false }) => {
  const [actionRaw = '', ...rest] = text.trim().split(/\s+/)
  const action = normalize(actionRaw)
  if (!m.isGroup) return m.reply('Este juego se juega en un grupo. 👥')
  const argument = rest.join(' ').trim()
  const sender = conn.decodeJid?.(m.sender) || m.sender
  const chatState = getChatState(m.chat)
  let game = chatState.impostorGame
  const botOwner = isROwner || isOwner || isPrimaryOwner
  const canManage = (currentGame) => Boolean(currentGame && (sender === currentGame.creator || isAdmin || botOwner))

  if (['add', 'list', 'del'].includes(normalize(command))) {
    const topCommand = normalize(command)
    const canEditCatalog = isAdmin || botOwner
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
      custom[category] ||= []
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
    const aliases = { animal: 'animales', objeto: 'objetos', persona: 'profesiones', personas: 'profesiones', profesion: 'profesiones', profesión: 'profesiones', comida: 'comidas', vehiculo: 'vehiculos', lugar: 'lugares', lugares: 'lugares', país: 'lugares', pais: 'lugares', provincia: 'lugares', provincias: 'lugares', ciudad: 'lugares', ciudades: 'lugares' }
    const wantedCategory = aliases[requested] || requested
    const chosenCategory = resolveCategory(wantedCategory)
    const availableCategories = getCategoryNames().filter((name) => getCategoryWords(name).length)
    const category = chosenCategory && getCategoryWords(chosenCategory).length ? chosenCategory : pick(availableCategories)
    const activeCodes = new Set(Object.values(global.db.data.chats || {}).map((state) => state?.impostorGame?.code).filter(Boolean))
    let code
    do { code = String(Math.floor(1000 + Math.random() * 9000)) } while (activeCodes.has(code))
    game = { code, chat: m.chat, creator: sender, category, word: nextWord(category), players: [sender], roomPlayers: [sender], phase: 'lobby', round: 0, order: [], turn: 0, said: [], votes: {}, impostor: null, createdAt: Date.now() }
    chatState.impostorGame = game
    await save()
    return m.reply('╔═══ ⟡ 🎭 ⟡ ═══╗\n      *EL IMPOSTOR*\n╚═══ ⟡ 🎭 ⟡ ═══╝\n\nLa sala *#' + code + '* ha sido creada por ' + mention(sender) + '.\nCategoría: *' + category + '*\n\nYa estás dentro. Que entren los demás con *%impostor entrar*.\nJugadores: *1* · Se necesitan *3* para comenzar.', null, { mentions: [sender] })
  }

  if (['entrar', 'unirme', 'join'].includes(action)) {
    if (!game || game.phase !== 'lobby') return m.reply('No hay una sala esperando jugadores en este grupo. Crea una con %impostor crear.')
    if (game.players.includes(sender)) return m.reply('Ya estás en la sala. 👀')
    game.players.push(sender)
    game.roomPlayers ||= [...game.players.filter((player) => player !== sender), sender]
    if (!game.roomPlayers.includes(sender)) game.roomPlayers.push(sender)
    await save()
    return announce(conn, m.chat, '🕯️ ' + mention(sender) + ' entra en la sala *#' + game.code + '*.\n👥 Jugadores: *' + game.players.length + '*\n' + (game.players.length >= 3 ? 'El creador ya puede iniciar con *%impostor iniciar*.' : 'Faltan jugadores para iniciar.'), [sender])
  }

  if (['salir', 'leave'].includes(action)) {
    if (!game || game.phase !== 'lobby') return m.reply('No hay una sala abierta para salir.')
    game.roomPlayers ||= [...game.players]
    if (!game.roomPlayers.includes(sender)) return m.reply('No formas parte de esta sala.')
    game.roomPlayers = game.roomPlayers.filter((jid) => jid !== sender)
    game.players = game.players.filter((jid) => jid !== sender)
    await save()
    return m.reply('🚶 ' + mention(sender) + ' salió de la sala *#' + game.code + '*. La sala sigue abierta; quedan *' + game.players.length + '* jugadores.')
  }

  if (action === 'agregar') {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede agregar jugadores.')
    if (game.phase !== 'lobby') return m.reply('Solo puedes agregar a alguien cuando la partida terminó y la sala está esperando para volver a empezar.')
    const target = conn.decodeJid?.(m.mentionedJid?.[0] || m.quoted?.sender || '') || m.mentionedJid?.[0] || m.quoted?.sender
    if (!target) return m.reply('Menciona a quien quieras sumar: *%impostor agregar @persona*.')
    game.roomPlayers ||= [...game.players]
    if (game.roomPlayers.includes(target)) return m.reply('Esa persona ya está en la sala.')
    game.roomPlayers.push(target)
    game.players = [...game.roomPlayers]
    await save()
    return announce(conn, m.chat, '🕯️ ' + mention(target) + ' fue agregado a la sala *#' + game.code + '*. Ya son *' + game.players.length + '*.', [target])
  }

  if (action === 'quitar') {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede quitar jugadores.')
    const target = conn.decodeJid?.(m.mentionedJid?.[0] || m.quoted?.sender || '') || m.mentionedJid?.[0] || m.quoted?.sender
    if (!target) return m.reply('Menciona a quien quieras quitar: *%impostor quitar @persona*.')
    game.roomPlayers ||= [...game.players]
    if (!game.roomPlayers.includes(target)) return m.reply('Esa persona no forma parte de esta sala.')
    const wasAlive = game.players.includes(target)
    const wasImpostor = game.phase !== 'lobby' && game.impostor === target
    game.roomPlayers = game.roomPlayers.filter((jid) => jid !== target)
    game.players = game.players.filter((jid) => jid !== target)
    let message = '🚪 ' + mention(target) + ' fue quitado de la sala *#' + game.code + '*.'
    if (game.phase === 'voting') {
      resetLobby(game)
      message += '\nLa votación se reinició; la sala quedó lista para empezar una partida nueva.'
    } else if (game.phase === 'clues' && wasImpostor) {
      resetLobby(game)
      message += '\nEl impostor salió antes de la votación. La partida se reinició con una palabra nueva.'
    } else if (game.phase === 'clues' && wasAlive && game.players.length < 3) {
      resetLobby(game)
      message += '\nQuedaron menos de 3 jugadores. La sala volvió a esperar para iniciar otra partida.'
    } else if (game.phase === 'clues' && wasAlive) {
      const removedAt = game.order.indexOf(target)
      if (removedAt >= 0) {
        game.order.splice(removedAt, 1)
        if (removedAt < game.turn) game.turn -= 1
      }
      if (game.turn >= game.order.length) {
        game.phase = 'voting'
        game.votes = {}
        message += '\nYa terminaron las pistas. ¡Es hora de votar! Usen *%impostor votar @persona*.'
      } else {
        message += '\nLa ronda continúa. Ahora le toca a ' + mention(game.order[game.turn]) + '.'
      }
    }
    await save()
    return announce(conn, m.chat, message, [target, ...(game.phase === 'clues' ? [game.order[game.turn]] : [])])
  }

  if (action === 'skip') {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede cambiar la palabra.')
    resetLobby(game)
    await save()
    return m.reply('⏭️ Se descartó la palabra secreta. La sala *#' + game.code + '* está lista con una palabra nueva y los mismos jugadores. Vuelvan a consultar los roles al iniciar: *%impostor iniciar*.')
  }

  if (action === 'cambiar' && normalize(argument).startsWith('categoria')) {
    if (!game) return m.reply('No hay una sala abierta en este grupo.')
    if (game.phase !== 'lobby') return m.reply('La categoría solo se puede cambiar antes de iniciar una partida o entre partidas.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede cambiar la categoría.')
    const requestedCategory = argument.replace(/^categoria\b/i, '').trim()
    const availableCategories = getCategoryNames().filter((name) => getCategoryWords(name).length)
    const category = requestedCategory ? resolveCategory(requestedCategory) : pick(availableCategories)
    if (requestedCategory && !category) return m.reply(`No conozco la categoría *${requestedCategory}*. Mira las opciones con *%list impostorc*.`)
    game.category = category
    game.word = nextWord(category)
    await save()
    return m.reply(`🃏 El mazo fue cambiado. Nueva categoría: *${category}*. La sala *#${game.code}* conserva a sus jugadores y ya puede iniciar con *%impostor iniciar*.`)
  }

  if (action === 'finalizar') {
    if (!game) return m.reply('No hay una sala abierta para finalizar.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede finalizarla.')
    delete chatState.impostorGame
    await save()
    return announce(conn, m.chat, '🏁 La sala *#' + game.code + '* fue finalizada. ¡Gracias por jugar!', game.players || [])
  }

  if (['iniciar', 'start'].includes(action)) {
    if (!game || game.phase !== 'lobby') return m.reply('No hay una sala lista para iniciar en este grupo.')
    if (!canManage(game)) return m.reply('Solo quien creó la sala, un admin o el owner puede iniciar la partida.')
    if (game.players.length < 3) return m.reply('Todavía faltan jugadores: hacen falta al menos *3* y hay *' + game.players.length + '*.')
    game.roomPlayers ||= [...game.players]
    game.players = [...game.roomPlayers]
    game.impostor = pick(game.players)
    startRound(game)
    await save()
    await announce(conn, m.chat, '╔═══ ⟡ ⚔️ ⟡ ═══╗\n      *LA PARTIDA COMIENZA*\n╚═══ ⟡ ⚔️ ⟡ ═══╝\n\nLa sala *#' + game.code + '* está en juego. Revisen su rol en privado: *%impostor rol #' + game.code + '*\n\n📜 *Ronda ' + game.round + ' · Orden de palabra*\n' + game.order.map((jid, i) => (i + 1) + '. ' + mention(jid)).join('\n') + '\n\nCada persona envía su pista con *%impostor decir <palabra, frase o emoji>* cuando le toque.', game.order)
    for (const player of game.players) {
      const isImpostor = player === game.impostor
      const roleText = isImpostor
        ? '╔═══ ⟡ ☠️ ⟡ ═══╗\n       *SOS EL IMPOSTOR*\n╚═══ ⟡ ☠️ ⟡ ═══╝\n\nTu misión: mezclate con el grupo y no dejes que descubran tu identidad. La categoría secreta es *' + game.category + '*. No conocés la palabra.\n\nSala *#' + game.code + '* · Ronda ' + game.round + '.'
        : '╔═══ ⟡ 🛡️ ⟡ ═══╗\n       *SOS DEL EQUIPO CIVIL*\n╚═══ ⟡ 🛡️ ⟡ ═══╝\n\nTu palabra secreta es: *' + game.word + '*\nCategoría: *' + game.category + '*\n\nDa una pista sin revelar la palabra, escucha a los demás y descubran quién no la conoce. Sala *#' + game.code + '* · Ronda ' + game.round + '.'
      try { await conn.sendMessage(player, { text: roleText }) } catch (error) { console.error('[IMPOSTOR] No se pudo entregar un rol privado:', error?.message || error) }
    }
    return
  }

  if (['rol', 'role'].includes(action)) {
    const code = (argument.match(/#?(\d{4})/) || [])[1]
    const found = Object.values(global.db.data.chats || {}).map((state) => state?.impostorGame).find((item) => item?.code === code && item.phase !== 'lobby')
    if (!found || !found.players.includes(sender)) return m.reply('No encontramos una partida activa con ese código para vos.')
    const isImpostor = sender === found.impostor
    const roleText = isImpostor
      ? '☠️ *TU ROL: IMPOSTOR*\nLa categoría es *' + found.category + '*. Fingí conocer la palabra y sobreviví a la votación.\nSala *#' + found.code + '*.'
      : '🛡️ *TU ROL: CIVIL*\nLa palabra secreta es *' + found.word + '*. Da pistas sin regalarla y descubrí al impostor.\nSala *#' + found.code + '*.'
    try {
      await conn.sendMessage(sender, { text: roleText })
      return m.reply('📩 Tu destino fue enviado por privado. Que nadie mire tu pantalla…')
    } catch {
      return m.reply('No pude enviarte un mensaje privado. Escribime primero por privado y vuelve a pedir tu rol.')
    }
  }

  if (['decir', 'say'].includes(action)) {
    if (!game || game.phase !== 'clues') return m.reply('No hay una ronda de pistas activa.')
    if (!game.players.includes(sender)) return m.reply('No estás jugando esta partida.')
    if (!argument) return m.reply('Escribe una pista después de *%impostor decir*.')
    if (game.order[game.turn] !== sender) return m.reply('Todavía no te toca. Ahora le toca a ' + mention(game.order[game.turn]) + '.', null, { mentions: [game.order[game.turn]] })
    game.said.push(sender)
    game.turn += 1
    await save()
    if (game.turn < game.order.length) return announce(conn, m.chat, '🗣️ ' + mention(sender) + ': _' + argument + '_\nAhora sigue ' + mention(game.order[game.turn]) + '.', [sender, game.order[game.turn]])
    game.phase = 'voting'
    game.votes = {}
    await save()
    return announce(conn, m.chat, '🗣️ ' + mention(sender) + ': _' + argument + '_\n\n🗳️ Todos dejaron su pista. ¡Es hora de votar!\nUsen *%impostor votar @persona*. Cada jugador tiene un voto.', [...game.players, sender])
  }

  if (['votar', 'vote'].includes(action)) {
    if (!game || game.phase !== 'voting') return m.reply('Todavía no es momento de votar.')
    if (!game.players.includes(sender)) return m.reply('No estás jugando esta partida.')
    const target = m.mentionedJid?.[0] || (m.quoted && await m.quoted.sender) || null
    if (!target || !game.players.includes(target)) return m.reply('Menciona a alguien que siga en la partida: *%impostor votar @persona*.')
    if (target === sender) return m.reply('No puedes votarte a vos mismo.')
    if (game.votes[sender]) return m.reply('Tu voto ya está registrado. Cada jugador vota una sola vez.')
    game.votes[sender] = target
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
      return announce(conn, m.chat, '⚖️ *¡Empate!* Nadie queda fuera.\nLa tensión continúa… *Ronda ' + game.round + '*, nuevo orden:\n' + game.order.map((jid, i) => (i + 1) + '. ' + mention(jid)).join('\n') + '\n\nSigan con *%impostor decir <pista>*.', game.order)
    }
    const eliminated = expelled[0]
    game.players = game.players.filter((jid) => jid !== eliminated)
    if (eliminated === game.impostor) {
      resetLobby(game)
      await save()
      return announce(conn, m.chat, '🔎 La votación señaló a ' + mention(eliminated) + '…\n\n☠️ *¡Era el impostor!*\n🎉 ¡Felicitaciones, equipo civil! Desenmascararon al infiltrado y salvaron la partida.\n\nLa sala *#' + game.code + '* sigue abierta con sus jugadores. Hay una palabra nueva; usen *%impostor iniciar* para otra partida o *%impostor finalizar* para cerrarla.', [eliminated, ...game.roomPlayers])
    }
    if (game.players.length === 2 && game.players.includes(game.impostor)) {
      const winner = game.impostor
      const user = global.db.data.users[winner] || (global.db.data.users[winner] = {})
      user.coin = (Number(user.coin) || 0) + 10000
      resetLobby(game)
      await save()
      return announce(conn, m.chat, '🔎 ' + mention(eliminated) + ' fue expulsado… era del equipo civil.\n\n☠️ Con solo dos personas en pie, el impostor ' + mention(winner) + ' controló la partida.\n🏆 *¡Gana el impostor!* +10.000 de aura para ' + mention(winner) + '.\n\nLa sala *#' + game.code + '* sigue abierta con sus jugadores. Hay una palabra nueva; usen *%impostor iniciar* para otra partida o *%impostor finalizar* para cerrarla.', [eliminated, winner, ...game.roomPlayers])
    }
    startRound(game)
    await save()
    return announce(conn, m.chat, '🔎 ' + mention(eliminated) + ' fue expulsado… era del equipo civil.\n\nLa partida sigue. *Ronda ' + game.round + '*, nuevo orden:\n' + game.order.map((jid, i) => (i + 1) + '. ' + mention(jid)).join('\n') + '\n\nSigan con *%impostor decir <pista>*.', [...game.order, eliminated])
  }

  if (['estado', 'sala', 'status'].includes(action)) {
    if (!game) return m.reply('No hay una sala de impostor abierta en este grupo.')
    const categoryLine = game.phase === 'lobby' ? '\nCategoría: *' + game.category + '*' : ''
    return announce(conn, m.chat, '🎭 *SALA #' + game.code + '*\nEstado: *' + (game.phase === 'lobby' ? 'esperando jugadores' : 'ronda ' + game.round) + '*' + categoryLine + '\n' + game.players.map(mention).join('\n'), game.players)
  }

  return m.reply('🎭 *EL IMPOSTOR*\n%impostor crear [categoría]\n%impostor entrar / salir\n%impostor iniciar\n%impostor rol #código\n%impostor decir <pista>\n%impostor votar @persona\n%impostor skip / quitar @persona / agregar @persona / finalizar\n%impostor estado\n%menuimpostor')
}

handler.help = ['impostor crear [categoría]', 'impostor entrar', 'impostor salir', 'impostor iniciar', 'impostor rol #código', 'impostor decir <pista>', 'impostor votar @persona', 'impostor cambiar categoria [categoría]', 'impostor skip', 'impostor quitar @persona', 'impostor agregar @persona', 'impostor finalizar', 'impostor estado', 'add impostor <palabra> + <categoría>', 'add impostorc <categoría>', 'list impostorc', 'del impostor <palabra>']
handler.tags = ['fun']
handler.command = ['impostor', 'add', 'list', 'del']
handler.group = true
export default handler
