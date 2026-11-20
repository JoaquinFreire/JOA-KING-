import assert from 'node:assert/strict'
import {
  createGameScoreSession,
  getGameLeaderboardBadges,
  getGameLeaderboardRecord,
  prepareGameScoreHtml,
  submitGameScore,
} from '../lib/game-leaderboard.js'
const { default: topgamesHandler } = await import('../plugins/games-topgames.js')

const user = '5491111111111@s.whatsapp.net'
const otherUser = '5491222222222@s.whatsapp.net'
const chat = '120363000000000001@g.us'
global.db = {
  data: { users: {} },
  writes: 0,
  async write() {
    this.writes++
  },
}

const launch = (game, jid = user) => createGameScoreSession({ game, jid, chat })
const submit = (ticket, score, name, jid = user, chatId = chat) =>
  submitGameScore({ ticket, score, name, jid, chat: chatId })

const firstLaunch = await launch('flappy2')
assert.match(firstLaunch.ticket, /^[A-Za-z0-9_-]{20,}$/)
assert.equal(firstLaunch.record, null)
await assert.rejects(
  submit(firstLaunch.ticket, 100, 'Alice', otherUser),
  /solo puede usarse/
)
await assert.rejects(submit(firstLaunch.ticket, 100, 'Alice', user, 'otro-chat@g.us'), /persona.*chat/)
await assert.rejects(submit(firstLaunch.ticket, 100, 'Nombre demasiado largo'), /10 caracteres/)

const firstResult = await submit(firstLaunch.ticket, 100, 'Alice')
assert.equal(firstResult.accepted, true)
assert.equal(getGameLeaderboardRecord('flappy2').name, 'Alice')
assert.deepEqual(getGameLeaderboardBadges(user).map(({ game }) => game), ['flappy2'])
await assert.rejects(submit(firstLaunch.ticket, 100, 'Alice'), /ya fue utilizado/)
const inventedTicket = `${firstLaunch.ticket[0] === 'A' ? 'B' : 'A'}${firstLaunch.ticket.slice(1)}`
await assert.rejects(submit(inventedTicket, 500, 'Mallory'), /sesión de juego venció/)

const legacyLaunch = await launch('flappy2')
const legacySession = global.db.data.gameLeaderboard.sessions[legacyLaunch.ticket]
legacySession.status = 'pending'
legacySession.claim = { score: 125, name: 'Legacy' }
await global.db.write()
await assert.rejects(submit(legacyLaunch.ticket, 500, 'Alterado'), /reenvía el mismo código/)
assert.equal((await submit(legacyLaunch.ticket, 125, 'Legacy')).accepted, true, 'un reclamo pendiente anterior se puede guardar con su primer código')

const higherLaunch = await launch('flappy2', otherUser)
const staleLaunch = await launch('flappy2')
const higherResult = await submit(higherLaunch.ticket, 250, 'Bea', otherUser)
assert.equal(higherResult.accepted, true)
const staleResult = await submit(staleLaunch.ticket, 200, 'Charlie')
assert.equal(staleResult.accepted, false, 'el récord se vuelve a revisar al guardar')
assert.equal(getGameLeaderboardRecord('flappy2').name, 'Bea')
assert.deepEqual(getGameLeaderboardBadges(user), [], 'la medalla anterior se quita al perder el Top 1')

const golfLaunch = await launch('golfito')
const golfResult = await submit(golfLaunch.ticket, 8, 'Golf')
assert.equal(golfResult.accepted, true)
const worseGolfLaunch = await launch('golfito')
assert.equal((await submit(worseGolfLaunch.ticket, 9, 'Nope')).accepted, false)
const betterGolfLaunch = await launch('golfito')
const betterGolfResult = await submit(betterGolfLaunch.ticket, 7, 'Ace')
assert.equal(betterGolfResult.accepted, true, 'en Golfito, menos golpes es mejor')

const overlay = prepareGameScoreHtml('<html><body><span id="score">0</span></body></html>', {
  game: 'flappy2',
  ticket: 'ticket-example',
  record: { name: 'Alice', score: 100 },
  usedPrefix: '%',
})
assert.match(overlay, /C\.top\.name/)
assert.match(overlay, /topgames validar/)
assert.match(overlay, /ticket-example/)

const bomberman = prepareGameScoreHtml('<html><body><script>score+=e.pts;</script></body></html>', {
  game: 'bomberman',
  ticket: 'ticket-example',
  usedPrefix: '%',
})
assert.match(bomberman, /score\+=e\.pts;window\.JoaKingScore\?\.\(score\);/)

const tatetiPro = prepareGameScoreHtml('<html><body><script>wins[p]++;say(</script></body></html>', {
  game: 'tatetipro',
  ticket: 'ticket-example',
  usedPrefix: '%',
})
assert.match(tatetiPro, /window\.JoaKingScore\?\.\(wins\.h\)/)

const responses = []
const conn = {
  async reply(targetChat, text) {
    responses.push({ chat: targetChat, text })
    return text
  },
}
const topgamesMessage = { chat, sender: user }
await topgamesHandler(topgamesMessage, { conn, text: 'flappy2', usedPrefix: '%' })
assert.match(responses.at(-1).text, /Bea/)

const commandLaunch = await launch('flappy2')
await topgamesHandler(topgamesMessage, {
  conn,
  text: `validar ${commandLaunch.ticket} 300 + Top Gamer`,
  usedPrefix: '%',
})
assert.match(responses.at(-1).text, /¡Récord guardado!/)
assert.doesNotMatch(responses.at(-1).text, /confirmar/)
assert.equal(getGameLeaderboardRecord('flappy2').name, 'Top Gamer')

const raceLaunchA = await launch('flappy2')
const raceLaunchB = await launch('flappy2', otherUser)
await Promise.all([
  submit(raceLaunchA.ticket, 350, 'Race A'),
  submit(raceLaunchB.ticket, 400, 'Race B', otherUser),
])
assert.equal(getGameLeaderboardRecord('flappy2').score, 400, 'los reclamos concurrentes no deben perder el mayor récord')

assert.ok(global.db.writes >= 10, 'las sesiones y récords deben persistirse en la base de datos')
console.log('Todos los tests del leaderboard de juegos pasaron')
