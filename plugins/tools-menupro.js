import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { checkHtmlApp } from '@yudzxml/baileys/lib/Utils/html-app.js'
import { sendAIRichGame } from '../lib/airich-game.js'
import mainMenu from './main-menu.js'

const template = readFileSync(fileURLToPath(new URL('../lib/menupro.html', import.meta.url)), 'utf8')

const escapeForScript = (value) => JSON.stringify(value).replace(/</g, '\\u003c')
const diagnosticHtml = '<meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;min-height:100vh;min-height:100dvh;background:#100b18;color:#fff;font:700 24px system-ui}body{display:grid;place-items:center}.probe{text-align:center;padding:32px}.probe small{display:block;margin-top:12px;color:#f4a8d8;font:12px ui-monospace,monospace}</style><div class="probe">AIRICH OK<small>HTML CARGADO EN LA HOJA</small></div>'

const readMenuDescriptions = async ({ conn, m, usedPrefix }) => {
  const messages = []
  const captureConn = {
    user: conn.user,
    sendMessage: async (_chat, payload) => messages.push(String(payload?.text || '')),
    reply: async (_chat, value) => messages.push(String(value || '')),
  }
  try {
    await mainMenu({ ...m, mentionedJid: [] }, { conn: captureConn, args: [], usedPrefix })
  } catch (error) {
    console.warn('[MENUPRO] No pude leer descripciones del menú:', error?.message || error)
  }
  const descriptions = new Map()
  const lines = messages.join('\n').split(/\r?\n/)
  for (let index = 0; index < lines.length; index += 1) {
    const commandMatch = /\*([^*]+)\*|`([^`]+)`/.exec(lines[index])
    const commandLine = commandMatch?.[1] || commandMatch?.[2] || ''
    const aliases = commandLine.match(/[%!.#][a-z][a-z0-9_-]*/gi) || []
    const description = /^\s*>\s*(.+)$/.exec(lines[index + 1] || '')?.[1]?.replace(/`([^`]+)`/g, '$1').trim()
    if (!description) continue
    for (const alias of aliases) descriptions.set(alias.replace(/^[%!.#]/, '').toLowerCase(), description)
  }
  return descriptions
}

const makeEmbeddedFragment = (documentHtml) => {
  const viewport = /<meta\s+name=["']viewport["'][^>]*>/i.exec(documentHtml)?.[0]
  const colorScheme = /<meta\s+name=["']color-scheme["'][^>]*>/i.exec(documentHtml)?.[0]
  const styles = [...documentHtml.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)].map(([style]) => style)
  const body = /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(documentHtml)?.[1]
  if (!viewport || !styles.length || !body) throw new Error('El archivo del menú no tiene una estructura HTML completa.')
  return [viewport, colorScheme, ...styles, body.trim()].filter(Boolean).join('\n')
}

const getMenuItems = (descriptions = new Map(), usedPrefix = '%') => {
  const itemsByCommand = new Map()
  const categoryAliases = {
    main: 'tools',
    group: 'groups',
    tool: 'tools',
    utilities: 'tools',
    game: 'games',
    games: 'games',
    profile: 'profiles',
    download: 'downloads',
  }

  for (const plugin of Object.values(global.plugins || {})) {
    if (!Array.isArray(plugin?.help) || !Array.isArray(plugin?.tags)) continue
    const categories = [...new Set(plugin.tags
      .map((tag) => String(tag || '').trim().toLowerCase())
      .filter(Boolean)
      .map((tag) => categoryAliases[tag] || tag))]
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
        // Cada comando aparece en una sola sección aunque el plugin declare
        // varias etiquetas equivalentes o comparta comandos con otro plugin.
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

const handler = async (m, { conn, usedPrefix = '%', args = [] }) => {
  const diagnostic = args.some((arg) => String(arg).toLowerCase() === 'prueba')
  const descriptions = diagnostic ? new Map() : await readMenuDescriptions({ conn, m, usedPrefix })
  // Rebuild on each request: global.plugins can still be filling during startup
  // or change after a plugin reload, and caching an empty menu made it stay blank.
  const items = diagnostic ? [] : getMenuItems(descriptions, usedPrefix)
  if (!diagnostic && !items.length) {
    return conn.reply(m.chat, `No encontré comandos cargados para el menú. Probá ${usedPrefix}menu para ver el listado de texto.`, m)
  }
  const menu = {
    bot: global.botname || 'JOA-KING',
    prefix: String(usedPrefix || '%'),
    items,
  }
  const html = diagnostic
    ? diagnosticHtml
    : makeEmbeddedFragment(template.replace('__MENUPRO_DATA__', escapeForScript(menu)))
  const report = checkHtmlApp(html, { maxBytes: 256 * 1024 })
  if (!report.ok) {
    const problems = report.problems.slice(0, 4).map((problem) => `• ${problem}`).join('\n')
    return conn.reply(m.chat, `No se pudo abrir el menú interactivo:\n${problems}`, m)
  }

  try {
    const messageName = diagnostic ? `PRUEBA AIRICH · ${menu.bot}` : `✦ ${menu.bot} · Menú`
    const label = diagnostic ? `AIRICH OK · ${menu.bot}` : '🎮 Toca aquí para abrir el menú'
    console.info(`[MENUPRO] Enviando con el mismo formato de apertura que los juegos, modo=${diagnostic ? 'prueba' : 'menu'}`)
    await sendAIRichGame(conn, m.chat, html, { title: messageName, label })
  } catch (error) {
    const detail = [error?.name, error?.code, error?.message || String(error)].filter(Boolean).join(' | ').slice(0, 1000)
    console.error('[MENUPRO] Error al enviar:', error)
    return conn.reply(m.chat, `No pude abrir el menú interactivo:\n${detail}`, m)
  }
}

handler.help = ['menupro', 'menup']
handler.tags = ['main']
handler.command = ['menupro', 'menup']

export default handler
