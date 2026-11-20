import { AkinatorClient, Answers, Languages, Themes } from 'akinator-client'

const games = new Map()
const answerChoices = [Answers.Yes, Answers.No, Answers.IDontKnow, Answers.Probably, Answers.ProbablyNot]
const answerLabels = ['Sí', 'No', 'No sé', 'Probablemente sí', 'Probablemente no']
const normalize = (value = '') => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
const makeClient = () => new AkinatorClient({
  language: Languages.Spanish,
  theme: Themes.Character,
  childMode: true,
  retries: 2,
  ...(process.env.AKINATOR_SCRAPER_API_KEY ? { scraperApiKey: process.env.AKINATOR_SCRAPER_API_KEY } : {}),
})
const renderQuestion = (result) => `🧞 *AKINATOR* · Pregunta ${Number(result.step || 0) + 1}\n\n❓ ${result.question}\n\n${answerLabels.map((label, index) => `*${index + 1}.* ${label}`).join('\n')}\n\nResponde con *%akinator 1-5*. También puedes usar *volver* o *cancelar*.`

const handler = async (m, { conn, text = '', usedPrefix = '%' }) => {
  const key = m.chat
  const input = normalize(text)
  let game = games.get(key)
  if (game && Date.now() - game.lastActivity > 15 * 60 * 1000) {
    games.delete(key)
    game = null
  }

  if (['cancelar', 'fin', 'stop'].includes(input)) {
    games.delete(key)
    return conn.reply(m.chat, '🧞 La partida de Akinator terminó. Cuando quieras, escribe *%akinator* para empezar otra.', m)
  }

  if (!game || !input || ['iniciar', 'start', 'nuevo'].includes(input)) {
    try {
      const client = makeClient()
      const result = await client.start()
      games.set(key, { client, lastActivity: Date.now() })
      return conn.reply(m.chat, `${renderQuestion(result)}\n\nPiensa en un personaje y contesta con sinceridad.`, m)
    } catch (error) {
      console.error('[AKINATOR] No se pudo iniciar:', error?.stack || error)
      return conn.reply(m.chat, 'No pude conectar con Akinator ahora. Inténtalo de nuevo en un rato.', m)
    }
  }

  if (!game) return conn.reply(m.chat, `No hay una partida activa. Escribe *${usedPrefix}akinator* para empezar.`, m)
  if (['volver', 'atras', 'back'].includes(input)) {
    try {
      const result = await game.client.back()
      game.lastActivity = Date.now()
      return conn.reply(m.chat, renderQuestion(result), m)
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
      return conn.reply(m.chat, renderQuestion(result), m)
    } catch (error) {
      console.warn('[AKINATOR] El servidor no permitió continuar tras un fallo:', error?.message || error)
      games.delete(key)
      return conn.reply(m.chat, 'Akinator no dejó continuar con otro intento en esta partida. Escribe *%akinator* para iniciar una nueva.', m)
    }
  }

  const answerIndex = /^(?:1|2|3|4|5)$/.test(input) ? Number(input) - 1 : ({ si: 0, no: 1, nose: 2, probablemente: 3, 'probablemente si': 3, 'probablemente no': 4 })[input]
  if (answerIndex === undefined) return conn.reply(m.chat, 'Responde con *1* sí, *2* no, *3* no sé, *4* probablemente sí o *5* probablemente no.', m)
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
    return conn.reply(m.chat, renderQuestion(result), m)
  } catch (error) {
    console.error('[AKINATOR] Falló una respuesta:', error?.stack || error)
    games.delete(key)
    return conn.reply(m.chat, 'Se cortó la conexión con Akinator y la partida se reinició. Escribe *%akinator* para volver a jugar.', m)
  }
}

handler.help = ['akinator', 'akinator <1-5|sí|no|no sé>', 'akinator volver', 'akinator cancelar']
handler.tags = ['games']
handler.command = ['akinator']
export default handler
