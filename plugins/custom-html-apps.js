import fs from 'fs/promises'
import path from 'path'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { sendHtmlApp } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'
import { registerHtmlAppSourceTitle, rememberHtmlAppSource } from '../lib/html-app-source.js'

const registryPath = path.resolve('lib/custom-html-apps.json')
const registry = await fs.readFile(registryPath, 'utf8').then(JSON.parse).catch((error) => {
  if (error.code === 'ENOENT') return { apps: [] }
  throw error
})
const apps = Array.isArray(registry.apps) ? registry.apps : []
for (const app of apps) registerHtmlAppSourceTitle(app.description, app.html)
const appCommands = apps.map((app) => app.name).filter((name) => /^[a-z][a-z0-9_-]{1,31}$/.test(name))

const handler = async (m, { conn, command }) => {
  const app = apps.find((item) => item.name === command)
  if (!app) return
  const report = checkHtmlApp(app.html, { maxBytes: 256 * 1024 })
  const networkProblems = report.problems.filter((problem) =>
    problem.startsWith('a call over the HTTP stack') || problem.includes('remote subresource')
  )
  const origins = [...new Set(
    [...app.html.matchAll(/https:\/\/[a-z\d.-]+(?::\d+)?/gi)].map(([url]) => new URL(url).origin)
  )]
  const insecureRemoteResource = /\b(?:src|href)\s*=\s*["']?http:\/\//i.test(app.html)
  const canUseNetwork = networkProblems.length > 0 && origins.length > 0 && !insecureRemoteResource
  const problems = report.problems.filter((problem) => !canUseNetwork || !networkProblems.includes(problem))
  if (problems.length) {
    return conn.reply(m.chat, `No se pudo iniciar ${app.name}:\n${problems.slice(0, 4).join('\n')}`, m)
  }

  const sent = await sendHtmlApp(conn, m.chat, app.html, {
    title: app.description || app.name,
    label: `${app.name}: mini app interactiva`,
    autoHeight: { min: 720, max: 900, settleMs: 180, maxReports: 24 },
    scrollButtons: { target: 'body' },
    ...(canUseNetwork ? {
      url: origins[0],
      trustedSources: origins.map((origin) => new URL(origin).hostname),
      guard: false,
    } : { guard: true }),
  })
  await rememberHtmlAppSource(sent?.key?.id, app.html, app.description)
}

handler.help = appCommands
handler.tags = [...new Set(apps.map((app) => app.section || 'fun'))]
handler.command = appCommands

export default handler
