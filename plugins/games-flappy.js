import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { sendAIRichGame } from '../lib/airich-game.js'
import { registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'

const html = readFileSync(fileURLToPath(new URL('../lib/flappy.html', import.meta.url)), 'utf8')
registerHtmlAppSourceTitle('🐤 Flappy Bird', html)
const handler = async (m, { conn }) => {
  console.log(`[FLAPPY] Comando recibido chat=${m.chat}`)
  try {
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
handler.tags = ['fun']
handler.command = ['flappy']

export default handler
