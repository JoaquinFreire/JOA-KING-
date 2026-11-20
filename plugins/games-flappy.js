import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'url'
import { sendAIRichGame } from '../lib/airich-game.js'
import { registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'
import { createGameScoreSession, prepareGameScoreHtml } from '../lib/game-leaderboard.js'

const htmlFile = fileURLToPath(new URL('../lib/flappy.html', import.meta.url))
const handler = async (m, { conn, usedPrefix }) => {
  console.log(`[FLAPPY] Comando recibido chat=${m.chat}`)
  try {
    const scoreSession = await createGameScoreSession({ game: 'flappy', jid: m.sender, chat: m.chat })
    const html = prepareGameScoreHtml(await readFile(htmlFile, 'utf8'), {
      game: 'flappy',
      ticket: scoreSession.ticket,
      record: scoreSession.record,
      usedPrefix,
    })
    registerHtmlAppSourceTitle('🐤 Flappy Bird', html)
    const sent = await sendAIRichGame(conn, m.chat, html, {
      title: '🐤 Flappy Bird',
      label: '🐤 Toca aquí para abrir Flappy Bird',
    })
    await rememberHtmlAppSource(sent?.key?.id, html, '🐤 Flappy Bird')
    console.log(`[FLAPPY] Mini-app enviada chat=${m.chat}`)
  } catch (error) {
    const detail = [error?.name, error?.code, error?.message || String(error)].filter(Boolean).join(' | ').slice(0, 1200)
    console.error('[FLAPPY] Error de envío:', error)
    await conn.reply(m.chat, `Error en el comando Flappy:\n${detail}`, m)
  }
}

handler.help = ['flappy']
handler.tags = ['games']
handler.command = ['flappy']

export default handler
