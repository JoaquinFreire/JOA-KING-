import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { buildCallerBundle } from '../scripts/caller-share-bundle.js'
import { buildStickerAudioShareBundle } from '../scripts/sticker-audio-share-bundle.js'
import { buildAntiStickerShareBundle } from '../scripts/antisticker-share-bundle.js'
import { GAME_HTML_CATALOG } from '../lib/games-html-catalog.js'

const airichPluginFile = fileURLToPath(new URL('../sharecodes/airich-html.js', import.meta.url))
const fakeMsg2PluginFile = fileURLToPath(new URL('./tools-fakemsg2.js', import.meta.url))
const customAppsFile = fileURLToPath(new URL('../lib/custom-html-apps.json', import.meta.url))

const normalizeGameName = (value) => String(value || '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/[^a-z0-9]/g, '')

const getShareGames = async () => {
  let customApps = []
  try {
    const registry = JSON.parse(await readFile(customAppsFile, 'utf8'))
    customApps = (Array.isArray(registry.apps) ? registry.apps : [])
      .filter((app) => ['game', 'games'].includes(String(app.section || '').toLowerCase()) && typeof app.html === 'string')
      .map((app) => ({ command: app.name, title: app.description || app.name, html: app.html }))
  } catch {}
  return [...GAME_HTML_CATALOG, ...customApps]
}

const handler = async (m, { conn, text = '', usedPrefix }) => {
  const input = String(text || '').trim()
  const share = input.toLowerCase()

  if (share === 'antisticker') {
    try {
      const bundle = await buildAntiStickerShareBundle()
      return conn.sendMessage(m.chat, {
        document: bundle,
        fileName: 'antisticker.js',
        mimetype: 'application/javascript',
        caption: `Plugin Anti-Sticker para grupos. Usa *${usedPrefix}on antisticker* para borrar stickers con y sin audio, o agrega *audio* o *simple* para elegir el tipo. Los comandos *off* permiten desactivar el modo. Requiere que el bot sea administrador y que estén instalados Baileys y protobufjs. Copia el archivo a plugins y reinicia el bot.`
      }, { quoted: m })
    } catch (error) {
      console.error('[SHARECODE] No se pudo crear antisticker.js:', error)
      return conn.reply(m.chat, `No pude crear el plugin Anti-Sticker: ${error?.message || String(error)}`, m)
    }
  }

  if (share === 'stickeraudio') {
    try {
      const bundle = await buildStickerAudioShareBundle()
      return conn.sendMessage(m.chat, {
        document: bundle,
        fileName: 'stickeraudio.js',
        mimetype: 'application/javascript',
        caption: 'Plugin autocontenido para generar stickers con audio. Requiere Node.js 20+, FFmpeg/FFprobe en PATH y @whiskeysockets/baileys. Copiá el archivo a la carpeta de plugins y reiniciá el bot.'
      }, { quoted: m })
    } catch (error) {
      console.error('[SHARECODE] No se pudo crear stickeraudio.js:', error)
      return conn.reply(m.chat, `No pude crear el archivo del sticker con audio: ${error?.message || String(error)}`, m)
    }
  }

  if (share === 'fakemsg2') {
    try {
      const source = await readFile(fakeMsg2PluginFile)
      return conn.sendMessage(m.chat, {
        document: source,
        fileName: 'fakemsg2.js',
        mimetype: 'application/javascript',
        caption: `Plugin fakemsg2 para editar un mensaje citado en un grupo. Responde al mensaje y escribe *${usedPrefix}fakemsg2 <texto nuevo>*. Requiere Baileys y el sistema de roles del bot. Copia fakemsg2.js a plugins y reinicia el bot.`
      }, { quoted: m })
    } catch (error) {
      console.error('[SHARECODE] No se pudo crear fakemsg2.js:', error)
      return conn.reply(m.chat, `No pude preparar el plugin fakemsg2: ${error?.message || String(error)}`, m)
    }
  }

  if (share === 'airich' || share === 'airch' || share === 'air-rich') {
    try {
      const source = await readFile(airichPluginFile)
      return conn.sendMessage(m.chat, {
        document: source,
        fileName: 'airich-html.js',
        mimetype: 'application/javascript',
        caption: 'Plugin para abrir HTML como mini-app a pantalla completa en WhatsApp. Instalación: copia airich-html.js a la carpeta plugins del bot y reinícialo. Uso: envía un archivo .html y respóndelo con %airichhtml. En JOA-KING también puedes responder el archivo con %ejecutar2.'
      }, { quoted: m })
    } catch (error) {
      console.error('[SHARECODE] No se pudo crear airich-html.js:', error)
      return conn.reply(m.chat, `No pude crear el plugin AIRich: ${error?.message || String(error)}`, m)
    }
  }

  const gameRequest = /^game(?:\s*\+\s*(.+))?$/i.exec(input)
  if (gameRequest) {
    const games = await getShareGames()
    const selection = String(gameRequest[1] || '').trim()
    if (!selection) {
      const names = games.map((game) => `• ${game.title} (${game.command})`).join('\n')
      return conn.reply(m.chat, `Uso: *${usedPrefix}sharecode game + <juego>*\nEjemplo: *${usedPrefix}sharecode game + mario*\n\nJuegos HTML disponibles:\n${names}`, m)
    }
    const query = normalizeGameName(selection)
    const game = games.find((item) => normalizeGameName(item.command) === query || normalizeGameName(item.title) === query)
    if (!game) return conn.reply(m.chat, `No encontré *${selection}*. Usa *${usedPrefix}sharecode game* para ver los juegos disponibles.`, m)

    try {
      const source = game.html ?? await readFile(game.file, 'utf8')
      const html = source.replace(/\bJOA-KING\b/g, global.botname || 'JOA-KING')
      const document = Buffer.from(html, 'utf8')
      return conn.sendMessage(m.chat, {
        document,
        fileName: `${game.command}.html`,
        mimetype: 'text/html',
        caption: `🎮 *${game.title}* en HTML completo. Para abrirlo a pantalla completa, instala el plugin airich-html.js con *${usedPrefix}sharecode airich* y respóndele a este archivo con *${usedPrefix}airichhtml*. En JOA-KING puedes usar *${usedPrefix}ejecutar2*.`
      }, { quoted: m })
    } catch (error) {
      console.error(`[SHARECODE] No se pudo preparar ${game.title}.html:`, error)
      return conn.reply(m.chat, `No pude preparar el HTML de ${game.title}: ${error?.message || String(error)}`, m)
    }
  }

  if (share !== 'caller') {
    return conn.reply(m.chat, `Uso: ${usedPrefix}sharecode antisticker | ${usedPrefix}sharecode caller | ${usedPrefix}sharecode stickeraudio | ${usedPrefix}sharecode fakemsg2 | ${usedPrefix}sharecode airich | ${usedPrefix}sharecode game [+ juego]`, m)
  }

  try {
    const bundle = await buildCallerBundle()
    return conn.sendMessage(m.chat, {
      document: bundle,
      fileName: 'caller-completo.js',
      mimetype: 'application/javascript',
      caption: 'Caller completo: llamadas directas y grupales, audio y música. Requiere Node.js 20+, ffmpeg y los paquetes indicados al inicio del archivo.'
    }, { quoted: m })
  } catch (error) {
    console.error('[SHARECODE] No se pudo crear caller-completo.js:', error)
    return conn.reply(m.chat, `No pude crear el archivo Caller: ${error?.message || String(error)}`, m)
  }
}

handler.help = ['sharecode antisticker', 'sharecode caller', 'sharecode stickeraudio', 'sharecode fakemsg2', 'sharecode airich', 'sharecode game [+ juego]']
handler.tags = ['owner']
handler.command = ['sharecode']
handler.rowner = true

export default handler
