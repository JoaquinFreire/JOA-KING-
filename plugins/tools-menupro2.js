import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { htmlSection } from '@yudzxml/baileys/lib/MessageBuilder/extras.js'
import { AIRich } from '@yudzxml/baileys/lib/MessageBuilder/index.js'
import mainMenu from './main-menu.js'
import { withNewsletterForwardOptions } from '../lib/newsletter-forward.js'

const template = readFileSync(fileURLToPath(new URL('../lib/menupro2.html', import.meta.url)), 'utf8')

const escapeForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')

const readMenuDescriptions = async ({ conn, m, usedPrefix }) => {
  const messages = []
  const captureConn = {
    user: conn.user,
    sendMessage: async (chat, payload) => messages.push(String(payload?.text || '')),
    reply: async (chat, value) => messages.push(String(value || '')),
  }
  try {
    await mainMenu({ ...m, mentionedJid: [] }, {
      conn: captureConn,
      args: [],
      usedPrefix,
    })
  } catch (error) {
    console.warn('[MENUPRO] No pude leer las descripciones del menú clásico:', error?.message || error)
  }

  const descriptions = new Map()
  const text = messages.join('\n')
  const lines = text.split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const commandLine = /\*([^*]+)\*/.exec(lines[index])?.[1] || ''
    const aliases = commandLine.match(/[%!.#][a-z][a-z0-9_-]*/gi) || []
    const description = /^\s*>\s*(.+)$/.exec(lines[index + 1] || '')?.[1]?.trim()
    if (!aliases.length || !description) continue
    for (const alias of aliases) descriptions.set(alias.replace(/^[%!.#]/, '').toLowerCase(), description)
  }
  return descriptions
}

const getMenuItems = (descriptions = new Map(), usedPrefix = '%') => {
  const itemsByCommand = new Map()
  const categoryAliases = {
    group: 'groups', tool: 'tools', utilities: 'tools', game: 'games', games: 'games',
    profile: 'profiles', download: 'downloads',
  }

  for (const plugin of Object.values(global.plugins || {})) {
    if (!Array.isArray(plugin?.help) || !Array.isArray(plugin?.tags)) continue
    const categories = [...new Set(plugin.tags.map((tag) => String(tag || '').trim().toLowerCase()).filter(Boolean).map((tag) => categoryAliases[tag] || tag))]
    if (!categories.length) continue

    for (const help of plugin.help) {
      const label = String(help || '').replace(/\s+/g, ' ').trim()
      if (!label) continue
      const firstAlias = label.split(/[\u2022\u00b7]/, 1)[0].trim()
      const command = firstAlias.replace(/^[#%!.]+/, '').split(/\s+/, 1)[0]
      if (!command) continue
      const commandPosition = firstAlias.toLowerCase().indexOf(command.toLowerCase())
      const inlineUsage = commandPosition >= 0 ? firstAlias.slice(commandPosition + command.length).trim() : ''
      const usage = inlineUsage || (/\+\s*(.+)$/.exec(label)?.[1] || '').trim()
      const key = `${command.toLowerCase()}|${usage.toLowerCase()}`
      const aliases = label.split(/[\u2022\u00b7]/).slice(1).map((alias) => alias.split('+')[0].trim()).filter(Boolean)
      const description = descriptions.get(command.toLowerCase()) || String(plugin.description || plugin.desc || '').trim()
      const item = {
        label,
        command,
        usage,
        aliases,
        description: description || `Revisa la ficha de ${usedPrefix}help ${command} para ver la forma de uso.`,
        categories: [categories[0]],
      }
      if (!itemsByCommand.has(key)) itemsByCommand.set(key, item)
      else {
        const existing = itemsByCommand.get(key)
        existing.aliases = [...new Set([...existing.aliases, command, ...aliases])].filter((alias) => alias.toLowerCase() !== existing.command.toLowerCase())
      }
    }
  }

  return [...itemsByCommand.values()].sort((left, right) => left.categories[0].localeCompare(right.categories[0], 'es') || left.command.localeCompare(right.command, 'es'))
}

const handler = async (m, { conn, usedPrefix = '%' }) => {
  const descriptions = await readMenuDescriptions({ conn, m, usedPrefix })
  const menu = {
    bot: global.botname || 'JOA-KING',
    prefix: String(usedPrefix || '%'),
    items: getMenuItems(descriptions, usedPrefix),
  }
  const html = template.replace('__MENUPRO_DATA__', escapeForScript(menu))
  const report = checkHtmlApp(html, { maxBytes: 256 * 1024 })
  if (!report.ok) {
    const problems = report.problems.slice(0, 4).map((problem) => `• ${problem}`).join('\n')
    return conn.reply(m.chat, `No se pudo abrir el menú interactivo:\n${problems}`, m)
  }

  try {
    const rich = new AIRich(conn)
      .setTitle(`${menu.bot} · MENÚ PRO`)
    const newsletterContext = withNewsletterForwardOptions({}).contextInfo
    if (newsletterContext) rich.setContextInfo(newsletterContext)
    rich._addContent(htmlSection(html, { height: 900, trustedSources: [] }))
    await rich.send(m.chat, { bypassDownload: false })
  } catch (error) {
    const detail = [error?.name, error?.code, error?.message || String(error)].filter(Boolean).join(' | ').slice(0, 1000)
    console.error('[MENUPRO] Error al enviar:', error)
    return conn.reply(m.chat, `No pude abrir el menú interactivo:\n${detail}`, m)
  }
}

handler.help = ['menupro2']
handler.tags = ['main']
handler.command = ['menupro2']

export default handler
