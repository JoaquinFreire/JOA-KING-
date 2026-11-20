import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { sendAIRichGame } from '../lib/airich-game.js'
import { registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'
import { createGameScoreSession, getGameScoreConfig, prepareGameScoreHtml } from '../lib/game-leaderboard.js'

const gameDefinitions = [
  ['ajedrez', 'ajedrez.txt', 'Ajedrez'],
  ['arkanoid2', 'arkanoid2.txt', 'Arkanoid 2'],
  ['astajump', 'asta jump.txt', 'Asta Jump'],
  ['bomberman', 'BOMBERMAN.txt', 'Bomberman'],
  ['colorrush', 'colorrush.txt', 'Color Rush'],
  ['dinorunner', 'dinno runner.txt', 'Dino Runner'],
  ['flappy2', 'flappy2.txt', 'Flappy 2'],
  ['golfito', 'golfito.txt', 'Golfito'],
  ['kartrush', 'kart rush.txt', 'Kart Rush'],
  ['mario', 'Mario.txt', 'Mario'],
  ['memoria', 'memoria.html', 'Memoria'],
  ['memorama', 'memorama.txt', 'Memorama'],
  ['neondodge', 'neon dodge.txt', 'Neon Dodge'],
  ['poupenales', 'pou penales.txt', 'Pou Penales'],
  ['snake', 'snake.txt', 'Snake'],
  ['tateti', 'tateti.txt', 'Tateti'],
  ['tatetipro', 'tatetipro.txt', 'Tateti Pro'],
  ['torresalien', 'Torres alien.txt', 'Torres Alien'],
  ['viborita', 'víborita.txt', 'Viborita'],
].map(([command, file, title]) => ({
  command,
  title,
  file: fileURLToPath(new URL(`../lib/games-html/${file}`, import.meta.url)),
}))

const screensaverFile = fileURLToPath(new URL('../lib/salvapantallas.html', import.meta.url))
const games = [
  ...gameDefinitions,
  { command: 'salvapantallas', title: 'Salvapantallas', file: screensaverFile },
]
const getBotHtml = (html) => {
  const botName = global.botname || 'JOA-KING'
  return html
    .replace(/IDK\s*BOT/gi, () => botName)
    .replace(/IDK BOMBERMAN/gi, () => `${botName} BOMBERMAN`)
    .replace(/(["'])IDK\1/gi, (_, quote) => `${quote}${botName}${quote}`)
    .replace(/Powered by Fernando/gi, () => botName)
    .replace(/\bJOA-KING\b/g, () => botName)
}

const handler = async (m, { conn, command, usedPrefix }) => {
  const game = games.find((item) => item.command === String(command || '').toLowerCase())
  if (!game) return

  const title = `🎮 ${global.botname || 'JOA-KING'} · ${game.title}`
  try {
    let html = getBotHtml(await readFile(game.file, 'utf8'))
    let scoreSession = { ticket: '', record: null }
    if (getGameScoreConfig(game.command)) {
      scoreSession = await createGameScoreSession({
        game: game.command,
        jid: m.sender,
        chat: m.chat,
      })
    }
    html = prepareGameScoreHtml(html, {
      game: game.command,
      ticket: scoreSession.ticket,
      record: scoreSession.record,
      usedPrefix,
    })
    registerHtmlAppSourceTitle(title, html)
    const sent = await sendAIRichGame(conn, m.chat, html, {
      title,
      label: `🎮 Toca aquí para jugar ${game.title}`,
    })
    await rememberHtmlAppSource(sent?.key?.id, html, title)
  } catch (error) {
    const detail = [error?.name, error?.code, error?.message || String(error)].filter(Boolean).join(' | ').slice(0, 1200)
    console.error(`[GAMES] No se pudo enviar ${game.command}:`, error?.stack || error)
    await conn.reply(m.chat, `No pude abrir ${game.title}:\n${detail}`, m)
  }
}

handler.help = games.map((game) => game.command)
handler.tags = ['games']
handler.command = games.map((game) => game.command)

export default handler
