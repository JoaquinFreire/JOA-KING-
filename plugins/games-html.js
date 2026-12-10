import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { sendAIRichGame } from '../lib/airich-game.js'
import { registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'
import { createGameScoreSession, getGameScoreConfig, prepareGameScoreHtml } from '../lib/game-leaderboard.js'
import { GAME_HTML_CATALOG } from '../lib/games-html-catalog.js'

const games = [
  ...GAME_HTML_CATALOG.filter((game) => !['flappy', 'arkanoid'].includes(game.command)),
  { command: 'salvapantallas', title: 'Salvapantallas', file: fileURLToPath(new URL('../lib/salvapantallas.html', import.meta.url)) },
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
  const requestedCommand = String(command || '').toLowerCase()
  const game = games.find((item) => item.command === requestedCommand || item.aliases?.includes(requestedCommand))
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
handler.command = games.flatMap((game) => [game.command, ...(game.aliases || [])])

export default handler
