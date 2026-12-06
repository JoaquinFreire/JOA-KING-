import { AkinatorClient, Answers, Languages, Themes } from 'akinator-client'
import { jidNormalizedUser } from '@whiskeysockets/baileys'
import { load } from 'cheerio'

const akinatorUrl = 'https://es.akinator.com/'
const games = new Map()
const GAME_IDLE_MS = 2 * 60 * 1000
const answerChoices = [Answers.Yes, Answers.No, Answers.IDontKnow, Answers.Probably, Answers.ProbablyNot]
const answerLabels = ['Sí', 'No', 'No sé', 'Probablemente sí', 'Probablemente no']
const normalize = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

const clearIdleTimer = (game) => {
  if (game.idleTimer) clearTimeout(game.idleTimer)
  game.idleTimer = null
}

const removeGame = (key, game) => {
  clearIdleTimer(game)
  if (games.get(key) === game) games.delete(key)
}

const scheduleIdleClose = (conn, key, game) => {
  clearIdleTimer(game)
  if (games.get(key) !== game || game.busy || game.finished) return

  const remainingMs = Math.max(1, GAME_IDLE_MS - (Date.now() - game.lastActivity))
  game.idleTimer = setTimeout(() => {
    game.idleTimer = null
    if (games.get(key) !== game || game.finished || game.busy) return

    const remaining = GAME_IDLE_MS - (Date.now() - game.lastActivity)
    if (remaining > 0) return scheduleIdleClose(conn, key, game)

    games.delete(key)
    conn.sendMessage(key, {
      text: 'La partida de Akinator se cerro por 2 minutos sin actividad. El cupo del grupo ya esta libre para iniciar otra.'
    }).catch(error => console.warn('[AKINATOR] No se pudo avisar el cierre por inactividad:', error?.message || error))
  }, remainingMs)
  game.idleTimer.unref?.()
}

// The current Spanish game puts the session in the HTML and no longer requires
// a signature. Keep the library's cookie jar and its answer/guess handling.
class SpanishAkinator extends AkinatorClient {
  questionNumber = 1

  async start() {
    this._url = new URL(akinatorUrl).origin
    await this._get(akinatorUrl)
    const { statusCode, body } = await this._post(new URL('game', akinatorUrl).href, {
      sid: this.theme,
      cm: this.childMode,
    })
    if (statusCode !== 200) throw new Error(`HTTP ${statusCode} al iniciar la partida`)

    const $ = load(body)
    const session = $('input[name="session"][value]').first().val() ||
      body.match(/localStorage\.setItem\(\s*['"]session['"]\s*,\s*['"]([^'"]+)['"]/i)?.[1]
    const question = $('#question-label').text().trim()
    if (!session || !question) throw new Error('Akinator no devolvió una sesión y una pregunta válidas.')

    this._session = session
    this._signature = $('input[name="signature"][value]').first().val() || ''
    this._identifiant = body.match(/localStorage\.setItem\(\s*['"]identifiant['"]\s*,\s*['"]([^'"]+)['"]/i)?.[1] || ''
    const step = body.match(/localStorage\.setItem\(\s*['"]step['"]\s*,\s*['"]?(\d+)/i)?.[1]
    this._step = step == null ? (this._signature ? 0 : 1) : Number(step)
    this._question = question
    this._started = true
    return { question }
  }

  async _post(url, data, options) {
    if (this._started && !this._signature) {
      const { signature, ...payload } = data
      if (new URL(url).pathname === '/answer') payload.num_question = this.questionNumber
      return super._post(url, payload, options)
    }
    return super._post(url, data, options)
  }

  async answer(answer) {
    const result = await super.answer(answer)
    if (result.won) this._stepLastProposition = String(this.questionNumber)
    else if (!result.ko) this.questionNumber++
    return result
  }

  async back() {
    if (this.questionNumber <= 1) throw new Error('Ya estás en la primera pregunta.')
    const result = await super.back()
    this.questionNumber--
    return result
  }

  async continue() {
    const result = await super.continue()
    if (!result.won && !result.ko) this.questionNumber++
    return result
  }
}

const makeClient = (options) => new SpanishAkinator({
  language: Languages.Spanish, theme: Themes.Character, childMode: true, retries: 0, ...options,
})

const startGame = async () => {
  const client = makeClient()
  try {
    return { client, result: await client.start() }
  } catch (error) {
    const scraperApiKey = process.env.AKINATOR_SCRAPER_API_KEY?.trim()
    if (!scraperApiKey) throw error
    const alternateClient = makeClient({ scraperApiKey })
    return { client: alternateClient, result: await alternateClient.start() }
  }
}

const renderQuestion = (result, client, prefix) => `🧞 *AKINATOR* · Pregunta ${client.questionNumber}\n\n❓ ${result.question}\n\n${answerLabels.map((label, index) => `*${index + 1}.* ${label}`).join('\n')}\n\nResponde con *${prefix}akinator 1-5*. También puedes usar *volver* o *cancelar*.`

const renderGuess = (client, prefix, title) => {
  const guess = client.winResult
  return `🧞 *${title}*\n\nMi respuesta es: *${guess?.name || 'un personaje misterioso'}*\n${guess?.description || ''}\n\n¿Acerté? Usá *${prefix}akinator sí* o *${prefix}akinator no*.`
}

const playTurn = async (game, input, starting, prefix) => {
  const finish = (text) => {
    game.finished = true
    return text
  }
  if (!game.client) {
    try {
      const { client, result } = await startGame()
      game.client = client
      return `${renderQuestion(result, client, prefix)}\n\nPensá en un personaje. La partida se libera tras 2 minutos sin jugar.`
    } catch (error) {
      console.error('[AKINATOR] No se pudo iniciar:', error?.cause?.code || error?.code || error?.message)
      return finish(`No pude abrir la partida en el chat. Podés jugar en español acá\n${akinatorUrl}`)
    }
  }

  const { client } = game
  if (starting) {
    return client.won
      ? renderGuess(client, prefix, '¡CREO QUE LO TENGO!')
      : renderQuestion(client, client, prefix)
  }

  if (client.won) {
    if (/^(?:si|1)$/.test(input)) {
      const guess = client.winResult
      try { await client.submitWin() } catch (error) { console.warn('[AKINATOR] No se pudo confirmar el acierto:', error?.message || error) }
      return finish(`🎉 *¡Akinator acertó!*\n\n🧞 ${guess?.name || 'El personaje'}\n${guess?.description || ''}\n\nEscribí *${prefix}akinator* para otra partida.`)
    }
    if (!/^(?:no|2)$/.test(input)) return renderGuess(client, prefix, '¡CREO QUE LO TENGO!')
    try {
      const result = await client.continue()
      if (result.ko) return finish('🤯 *Akinator se rindió.* ¡Ganaste esta ronda!')
      if (result.won) return renderGuess(client, prefix, '¡OTRA POSIBILIDAD!')
      return renderQuestion(result, client, prefix)
    } catch (error) {
      console.warn('[AKINATOR] El servidor no permitió continuar tras un fallo:', error?.message || error)
      return finish(`Akinator no dejó continuar con otro intento. Escribí *${prefix}akinator* para iniciar una nueva partida.`)
    }
  }

  if (['volver', 'atras', 'back'].includes(input)) {
    try {
      const result = await client.back()
      return renderQuestion(result, client, prefix)
    } catch {
      return 'No pude volver a la pregunta anterior. Contestá con *1-5* o usá *cancelar*.'
    }
  }

  const answerIndex = /^(?:1|2|3|4|5)$/.test(input) ? Number(input) - 1 : ({ si: 0, no: 1, nose: 2, 'no se': 2, probablemente: 3, 'probablemente si': 3, 'probablemente no': 4 })[input]
  if (!Number.isInteger(answerIndex)) return 'Respondé con *1* sí, *2* no, *3* no sé, *4* probablemente sí o *5* probablemente no.'
  try {
    const result = await client.answer(answerChoices[answerIndex])
    if (result.ko) return finish(`🤯 *Akinator se rindió.* Escribí *${prefix}akinator* para jugar otra partida.`)
    if (result.won) return renderGuess(client, prefix, '¡CREO QUE LO TENGO!')
    return renderQuestion(result, client, prefix)
  } catch (error) {
    console.error('[AKINATOR] Falló una respuesta:', error?.stack || error)
    return finish(`Se cortó la conexión con Akinator. Escribí *${prefix}akinator* para volver a jugar.`)
  }
}

const handler = async (m, { conn, text = '', usedPrefix = '%' }) => {
  const key = m.chat
  const input = normalize(text)
  const playerIds = [m.sender, m.key?.participant, m.key?.participantAlt, m.key?.senderPn]
    .filter(Boolean)
    .map(jidNormalizedUser)
    .filter(id => /@(?:lid|s\.whatsapp\.net)$/.test(id))
  if (!playerIds.length) return

  let game = games.get(key)
  if (game && !game.busy && Date.now() - game.lastActivity >= GAME_IDLE_MS) {
    removeGame(key, game)
    game = null
  }
  if (game && !playerIds.some(id => game.playerIds.has(id))) return
  if (input === 'web') return conn.reply(key, `🧞 Jugá Akinator en español\n${akinatorUrl}`, m)

  if (['cancelar', 'fin', 'stop'].includes(input)) {
    if (game) removeGame(key, game)
    return conn.reply(key, `🧞 La partida terminó. Escribí *${usedPrefix}akinator* para empezar otra.`, m)
  }

  const starting = !input || ['iniciar', 'start', 'nuevo'].includes(input)
  if (!game) {
    if (!starting) return conn.reply(key, `No hay una partida activa. Escribí *${usedPrefix}akinator* para empezar.`, m)
    game = { playerIds: new Set(playerIds) }
    games.set(key, game)
  }
  if (game.busy) {
    clearIdleTimer(game)
    game.lastActivity = Date.now()
    return
  }
  for (const id of playerIds) game.playerIds.add(id)

  clearIdleTimer(game)
  game.busy = true
  game.lastActivity = Date.now()
  try {
    const message = await playTurn(game, input, starting, usedPrefix)
    if (games.get(key) !== game) return
    if (game.finished) removeGame(key, game)
    return await conn.reply(key, message, m)
  } finally {
    game.busy = false
    if (games.get(key) === game && !game.finished) {
      game.lastActivity = Date.now()
      scheduleIdleClose(conn, key, game)
    }
  }
}

handler.help = ['akinator', 'akinator <1-5|sí|no|no sé>', 'akinator volver', 'akinator cancelar', 'akinator web']
handler.tags = ['games']
handler.command = ['akinator']
export default handler
