import { AkinatorClient, Answers, Languages, Themes } from 'akinator-client'
import { load } from 'cheerio'

const akinatorUrl = 'https://es.akinator.com/'
const games = new Map()
const answerChoices = [Answers.Yes, Answers.No, Answers.IDontKnow, Answers.Probably, Answers.ProbablyNot]
const answerLabels = ['Sí', 'No', 'No sé', 'Probablemente sí', 'Probablemente no']
const normalize = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()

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

const handler = async (m, { conn, text = '', usedPrefix = '%' }) => {
  const key = m.chat
  const input = normalize(text)
  let game = games.get(key)
  if (game && Date.now() - game.lastActivity > 15 * 60 * 1000) {
    games.delete(key)
    game = null
  }

  if (input === 'web') return conn.reply(m.chat, `🧞 Jugá Akinator en español\n${akinatorUrl}`, m)

  if (['cancelar', 'fin', 'stop'].includes(input)) {
    games.delete(key)
    return conn.reply(m.chat, '🧞 La partida de Akinator terminó. Cuando quieras, escribe *%akinator* para empezar otra.', m)
  }

  if (!input || ['iniciar', 'start', 'nuevo'].includes(input)) {
    try {
      const { client, result } = await startGame()
      games.set(key, { client, lastActivity: Date.now() })
      return conn.reply(m.chat, `${renderQuestion(result, client, usedPrefix)}\n\nPiensa en un personaje y contesta con sinceridad.`, m)
    } catch (error) {
      console.error('[AKINATOR] No se pudo iniciar:', error?.cause?.code || error?.code || error?.message)
      return conn.reply(m.chat, `No pude abrir la partida en el chat. Podés jugar en español acá\n${akinatorUrl}`, m)
    }
  }

  if (!game) return conn.reply(m.chat, `No hay una partida activa. Escribe *${usedPrefix}akinator* para empezar.`, m)
  if (['volver', 'atras', 'back'].includes(input)) {
    try {
      const result = await game.client.back()
      game.lastActivity = Date.now()
      return conn.reply(m.chat, renderQuestion(result, game.client, usedPrefix), m)
    } catch {
      return conn.reply(m.chat, 'No puedo volver desde la primera pregunta. Contesta *1-5* o usa *cancelar*.', m)
    }
  }

  const guessAnswer = /^(?:si|1)$/.test(input)
  const rejectAnswer = /^(?:no|2)$/.test(input)
  if (game.client.won && !guessAnswer && !rejectAnswer) {
    return conn.reply(m.chat, 'Akinator ya propuso un personaje. Responde *sí* si acertó o *no* si falló.', m)
  }
  if (game.client.won && (guessAnswer || rejectAnswer)) {
    if (guessAnswer) {
      const guess = game.client.winResult
      try { await game.client.submitWin() } catch (error) { console.warn('[AKINATOR] No se pudo confirmar el acierto:', error?.message || error) }
      games.delete(key)
      return conn.reply(m.chat, `🎉 *¡Akinator acertó!*\n\n🧞 ${guess?.name || 'El personaje'}\n${guess?.description || ''}\n\nEscribe *${usedPrefix}akinator* para otra partida.`, m)
    }
    try {
      const result = await game.client.continue()
      game.lastActivity = Date.now()
      if (result.ko) {
        games.delete(key)
        return conn.reply(m.chat, '🤯 *Akinator se rindió.* ¡Ganaste esta ronda!', m)
      }
      if (result.won) {
        const guess = game.client.winResult
        return conn.reply(m.chat, `🧞 *¡OTRA POSIBILIDAD!*\n\nMi respuesta es: *${guess?.name || 'un personaje misterioso'}*\n${guess?.description || ''}\n\n¿Acerté? Responde *sí* o *no*.`, m)
      }
      return conn.reply(m.chat, renderQuestion(result, game.client, usedPrefix), m)
    } catch (error) {
      console.warn('[AKINATOR] El servidor no permitió continuar tras un fallo:', error?.message || error)
      games.delete(key)
      return conn.reply(m.chat, 'Akinator no dejó continuar con otro intento en esta partida. Escribe *%akinator* para iniciar una nueva.', m)
    }
  }

  const answerIndex = /^(?:1|2|3|4|5)$/.test(input) ? Number(input) - 1 : ({ si: 0, no: 1, nose: 2, 'no se': 2, probablemente: 3, 'probablemente si': 3, 'probablemente no': 4 })[input]
  if (!Number.isInteger(answerIndex)) return conn.reply(m.chat, 'Responde con *1* sí, *2* no, *3* no sé, *4* probablemente sí o *5* probablemente no.', m)
  try {
    const result = await game.client.answer(answerChoices[answerIndex])
    game.lastActivity = Date.now()
    if (result.ko) {
      games.delete(key)
      return conn.reply(m.chat, '🤯 *Akinator se rindió.* ¡Pensaste en algo que no pudo descubrir! Escribe *%akinator* para revancha.', m)
    }
    if (result.won) {
      const guess = game.client.winResult
      return conn.reply(m.chat, `🧞 *¡CREO QUE LO TENGO!*\n\nMi respuesta es: *${guess?.name || 'un personaje misterioso'}*\n${guess?.description || ''}\n\n¿Acerté? Responde *sí* o *no*.`, m)
    }
    return conn.reply(m.chat, renderQuestion(result, game.client, usedPrefix), m)
  } catch (error) {
    console.error('[AKINATOR] Falló una respuesta:', error?.stack || error)
    games.delete(key)
    return conn.reply(m.chat, 'Se cortó la conexión con Akinator y la partida se reinició. Escribe *%akinator* para volver a jugar.', m)
  }
}

handler.help = ['akinator', 'akinator <1-5|sí|no|no sé>', 'akinator volver', 'akinator cancelar', 'akinator web']
handler.tags = ['games']
handler.command = ['akinator']
export default handler
