import fs from 'fs/promises'
import path from 'path'
import { sendAIRichGame } from '../lib/airich-game.js'
import { decorateHtmlApp, registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'
import { createGameScoreSession, prepareGameScoreHtml } from '../lib/game-leaderboard.js'

const registryPath = path.resolve('lib/custom-html-apps.json')
const readRegistry = async () => fs.readFile(registryPath, 'utf8').then(JSON.parse).catch((error) => {
  if (error.code === 'ENOENT') return { apps: [] }
  throw error
})
const registry = await readRegistry()
const apps = Array.isArray(registry.apps) ? registry.apps : []
for (const app of apps) {
  const appHtml = decorateHtmlApp(app.html, {
    botName: global.botname || 'JOA-KING',
    appName: app.name,
    description: app.description,
  })
  registerHtmlAppSourceTitle(app.description, appHtml)
  registerHtmlAppSourceTitle(`${global.botname || 'JOA-KING'} | ${app.name}`, appHtml)
}
const appCommands = apps.map((app) => app.name).filter((name) => /^[a-z][a-z0-9_-]{1,31}$/.test(name))

const handler = async (m, { conn, command, usedPrefix }) => {
  const currentRegistry = await readRegistry()
  const currentApps = Array.isArray(currentRegistry.apps) ? currentRegistry.apps : []
  const app = currentApps.find((item) => item.name === command)
  if (!app) return
  const botName = global.botname || 'JOA-KING'
  let html = decorateHtmlApp(app.html, { botName, appName: app.name, description: app.description })
  const title = `${botName} | ${app.name}`
  let scoreSession = { ticket: '', record: null }
  const isGame = ['game', 'games'].includes(String(app.section || '').toLowerCase())
  if (isGame) {
    scoreSession = await createGameScoreSession({
      game: app.name,
      jid: m.sender,
      chat: m.chat,
      allowGeneric: true,
    })
    html = prepareGameScoreHtml(html, {
      game: app.name,
      ticket: scoreSession.ticket,
      record: scoreSession.record,
      usedPrefix,
      allowGeneric: true,
    })
  }
  registerHtmlAppSourceTitle(app.description, html)
  registerHtmlAppSourceTitle(title, html)
  const sent = await sendAIRichGame(conn, m.chat, html, {
    title,
    label: `✦ Toca aquí para abrir ${app.name}`,
  })
  await rememberHtmlAppSource(sent?.key?.id, html, title)
}

handler.help = appCommands
handler.tags = [...new Set(apps.map((app) => app.section || 'fun'))]
handler.command = appCommands

export default handler
