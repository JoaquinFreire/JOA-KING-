import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { sendAIRichGame } from '../lib/airich-game.js'
import { registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'

const html = readFileSync(fileURLToPath(new URL('../lib/arkanoid.html', import.meta.url)), 'utf8')
registerHtmlAppSourceTitle('🎮 Arkanoid', html)
const handler = async (m, { conn }) => {
  console.log(`[ARKANOID] Comando recibido chat=${m.chat}`)
  try {
    const sent = await sendAIRichGame(conn, m.chat, html, {
      title: '🎮 Arkanoid',
      label: '🎮 Toca aquí para abrir Arkanoid',
    })
    await rememberHtmlAppSource(sent?.key?.id, html, '🎮 Arkanoid')
    console.log(`[ARKANOID] Mini-app enviada chat=${m.chat}`)
  } catch (error) {
    const detail = [error?.name, error?.code, error?.message || String(error)].filter(Boolean).join(' | ').slice(0, 1200)
    console.error('[ARKANOID] Error de envío:', error)
    await conn.reply(m.chat, `Error en el comando Arkanoid:\n${detail}`, m)
  }
}

handler.help = ['arkanoid']
handler.tags = ['fun']
handler.command = ['arkanoid']

export default handler
