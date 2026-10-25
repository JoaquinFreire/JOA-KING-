import fs from 'fs/promises'
import path from 'path'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { sendHtmlApp } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'
import { decorateHtmlApp, registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'

const registryPath = path.resolve('lib/custom-html-apps.json')
const registry = await fs.readFile(registryPath, 'utf8').then(JSON.parse).catch((error) => {
  if (error.code === 'ENOENT') return { apps: [] }
  throw error
})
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

const handler = async (m, { conn, command }) => {
  const app = apps.find((item) => item.name === command)
  if (!app) return
  const botName = global.botname || 'JOA-KING'
  const html = decorateHtmlApp(app.html, { botName, appName: app.name, description: app.description })
  const report = checkHtmlApp(html, { maxBytes: 256 * 1024 })
  const networkProblems = report.problems.filter((problem) =>
    problem.startsWith('a call over the HTTP stack') || problem.includes('remote subresource')
  )
  const origins = [...new Set(
    [...html.matchAll(/https:\/\/[a-z\d.-]+(?::\d+)?/gi)].map(([url]) => new URL(url).origin)
  )]
  const insecureRemoteResource = /\b(?:src|href)\s*=\s*["']?http:\/\//i.test(html)
  const canUseNetwork = networkProblems.length > 0 && origins.length > 0 && !insecureRemoteResource
  const problems = report.problems.filter((problem) => !canUseNetwork || !networkProblems.includes(problem))
  if (problems.length) {
    return conn.reply(m.chat, `No se pudo iniciar ${app.name}:\n${problems.slice(0, 4).join('\n')}`, m)
  }

  const title = `${botName} | ${app.name}`
  const sent = await sendHtmlApp(conn, m.chat, html, {
    title,
    label: app.description || `${app.name}: mini app interactiva`,
    autoHeight: { min: 720, max: 900, settleMs: 180, maxReports: 24 },
    scrollButtons: { target: 'body' },
    ...(canUseNetwork ? {
      url: origins[0],
      trustedSources: origins.map((origin) => new URL(origin).hostname),
      guard: false,
    } : { guard: true }),
  })
  await rememberHtmlAppSource(sent?.key?.id, html, title)
}

handler.help = appCommands
handler.tags = [...new Set(apps.map((app) => app.section || 'fun'))]
handler.command = appCommands

export default handler
