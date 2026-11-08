import fs from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const catalogFile = fileURLToPath(new URL('../data/peliserie.json', import.meta.url))
const pageSize = 50

const normalizeTitle = (value) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('es')

const readCatalog = async () => {
  const entries = JSON.parse(await fs.readFile(catalogFile, 'utf8'))
  if (!Array.isArray(entries)) throw new Error('El archivo de películas y series no contiene una lista válida.')
  return entries
}

const writeCatalog = async (entries) => {
  await fs.writeFile(catalogFile, `${JSON.stringify(entries, null, 2)}\n`, 'utf8')
}

const getAddedBy = (entry) => {
  const jid = String(entry.addedBy || '').trim()
  if (!jid) return 'Importada'
  return `@${jid.split('@')[0].split(':')[0]}`
}

const sendPage = async (conn, m, entries, page, usedPrefix) => {
  const totalPages = Math.max(1, Math.ceil(entries.length / pageSize))
  if (page > totalPages) {
    return conn.reply(m.chat, `Esa página no existe. Hay ${totalPages}; usa ${usedPrefix}list tv 1 para empezar.`, m)
  }
  const start = (page - 1) * pageSize
  const rows = entries.slice(start, start + pageSize)
    .map((entry, index) => `${start + index + 1}. *${entry.nombre}* · ${getAddedBy(entry)}`)
  return conn.reply(m.chat, `📺 *PELÍCULAS Y SERIES*\nPágina ${page}/${totalPages} · ${entries.length} títulos\n\n${rows.join('\n')}`, m)
}

const handler = async (m, { conn, command, text, usedPrefix, isOwner, isROwner }) => {
  const args = String(text || '').trim()
  const subcommand = /^tv(?:\s+|$)/i.exec(args)

  if (command === 'tv') {
    try {
      const entries = await readCatalog()
      if (!entries.length) return conn.reply(m.chat, 'Todavía no hay películas o series en la lista.', m)
      const entry = entries[Math.floor(Math.random() * entries.length)]
      return conn.reply(m.chat, `📺 Te recomiendo: *${entry.nombre}*`, m)
    } catch (error) {
      console.error('[TV] No se pudo leer la lista:', error?.stack || error)
      return conn.reply(m.chat, `No pude cargar la lista de películas y series.\n> ${error.message}`, m)
    }
  }

  if (!subcommand) return
  const rest = args.slice(subcommand[0].length).trim()

  try {
    const entries = await readCatalog()
    if (command === 'add') {
      const title = rest.trim()
      if (!title) return conn.reply(m.chat, `Uso: ${usedPrefix}add tv <nombre de película o serie>`, m)
      if (title.length > 160) return conn.reply(m.chat, 'El título puede tener hasta 160 caracteres.', m)
      if (entries.some((entry) => normalizeTitle(entry.nombre) === normalizeTitle(title))) {
        return conn.reply(m.chat, `*${title}* ya está en la lista.`, m)
      }
      entries.push({ nombre: title, addedBy: String(m.sender || '').trim() })
      await writeCatalog(entries)
      return conn.reply(m.chat, `✅ Agregué *${title}* a la lista.`, m)
    }

    if (command === 'del') {
      if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede eliminar películas o series.', m)
      if (!rest) return conn.reply(m.chat, `Uso: ${usedPrefix}del tv <número de lista o título>`, m)
      const index = /^\d+$/.test(rest)
        ? Number(rest) - 1
        : entries.findIndex((entry) => normalizeTitle(entry.nombre) === normalizeTitle(rest))
      if (!Number.isInteger(index) || index < 0 || index >= entries.length) {
        return conn.reply(m.chat, `No encontré ese título. Usa ${usedPrefix}list tv para ver los números.`, m)
      }
      const [removed] = entries.splice(index, 1)
      await writeCatalog(entries)
      return conn.reply(m.chat, `🗑️ Eliminé *${removed.nombre}* de la lista.`, m)
    }

    if (command === 'list') {
      const pageText = rest || '1'
      if (!/^\d+$/.test(pageText) || Number(pageText) < 1) {
        return conn.reply(m.chat, `Uso: ${usedPrefix}list tv [página]`, m)
      }
      return sendPage(conn, m, entries, Number(pageText), usedPrefix)
    }
  } catch (error) {
    console.error('[TV] No se pudo actualizar la lista:', error?.stack || error)
    return conn.reply(m.chat, `No pude procesar la lista de películas y series.\n> ${error.message}`, m)
  }
}

handler.help = ['tv', 'add tv <nombre>', 'del tv <número o título> (owner)', 'list tv [página]']
handler.tags = ['fun']
handler.command = ['tv', 'add', 'del', 'list']
handler.customPrefix = /^(?:%|&)/
handler.before = (m, { match }) => {
  const prefix = match?.[0]?.[0]
  if (!prefix || typeof m.text !== 'string') return false
  const [action = '', type = ''] = m.text.slice(match[0].length).trim().split(/\s+/, 2)
  const normalizedAction = action.toLowerCase()
  const normalizedType = type.toLowerCase()
  if (['add', 'del', 'list'].includes(normalizedAction)) return normalizedType !== 'tv'
  return false
}

export default handler
