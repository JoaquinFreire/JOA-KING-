import fs from 'fs/promises'
import path from 'path'
import { fileURLToPath } from 'url'

const sourceFile = fileURLToPath(new URL('../data/html-app-sources.json', import.meta.url))
const maxEntries = 40
const maxAgeMs = 30 * 24 * 60 * 60 * 1000
const sourcesByMessageId = new Map()
const sourcesByTitle = new Map()
let loadPromise
let writeQueue = Promise.resolve()

const normalizeTitle = (title) => String(title || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('es')
const escapeHtml = (value) => String(value || '').replace(/[&<>"']/g, (character) => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]))

export const decorateHtmlApp = (html, { botName = 'JOA-KING', appName = 'Mini app', description = '' } = {}) => {
  const title = `${botName} | ${appName}`
  const metaDescription = `${botName} | ${appName}${description ? ` — ${description}` : ''}`
  const titleTag = `<title>${escapeHtml(title)}</title>`
  const descriptionTag = `<meta name="description" content="${escapeHtml(metaDescription)}">`
  let result = String(html || '')
  let hasTitle = false
  let hasDescription = false

  result = result.replace(/<title\b[^>]*>[\s\S]*?<\/title\s*>/i, () => {
    hasTitle = true
    return titleTag
  })
  result = result.replace(/<meta\b(?=[^>]*\bname\s*=\s*["']description["'])[^>]*>/i, (tag) => {
    hasDescription = true
    return tag.replace(/\bcontent\s*=\s*(["'])[^"']*\1/i, `content="${escapeHtml(metaDescription)}"`)
      .replace(/\s*\/?>$/, (ending) => /\bcontent\s*=/.test(tag) ? ending : ` content="${escapeHtml(metaDescription)}"${ending}`)
  })

  const missingMetadata = `${hasTitle ? '' : titleTag}${hasDescription ? '' : descriptionTag}`
  if (missingMetadata) {
    const headOpen = /<head\b[^>]*>/i.exec(result)
    const htmlOpen = /<html\b[^>]*>/i.exec(result)
    const bodyOpen = /<body\b[^>]*>/i.exec(result)
    if (headOpen) {
      const insertionPoint = headOpen.index + headOpen[0].length
      result = `${result.slice(0, insertionPoint)}${missingMetadata}${result.slice(insertionPoint)}`
    } else if (htmlOpen) {
      const insertionPoint = htmlOpen.index + htmlOpen[0].length
      result = `${result.slice(0, insertionPoint)}<head>${missingMetadata}</head>${result.slice(insertionPoint)}`
    } else if (bodyOpen) {
      result = `${missingMetadata}${result}`
    } else {
      result = `${missingMetadata}${result}`
    }
  }
  return result
}

const loadSources = () => {
  if (!loadPromise) {
    loadPromise = fs.readFile(sourceFile, 'utf8').then((content) => {
      const parsed = JSON.parse(content)
      const now = Date.now()
      for (const item of Array.isArray(parsed) ? parsed : []) {
        if (item?.id && typeof item.html === 'string' && now - Number(item.updatedAt || 0) <= maxAgeMs) {
          sourcesByMessageId.set(String(item.id), item)
        }
      }
    }).catch((error) => {
      if (error.code !== 'ENOENT') console.warn('[HTML APP] No se pudo leer el índice de códigos:', error?.message || error)
    })
  }
  return loadPromise
}

export const registerHtmlAppSourceTitle = (title, html) => {
  const key = normalizeTitle(title)
  if (key && typeof html === 'string' && html.trim()) sourcesByTitle.set(key, html)
}

export const rememberHtmlAppSource = async (messageId, html, title = '') => {
  if (!messageId || typeof html !== 'string' || !html.trim()) return
  await loadSources()
  const entry = { id: String(messageId), html, title: String(title || ''), updatedAt: Date.now() }
  sourcesByMessageId.delete(entry.id)
  sourcesByMessageId.set(entry.id, entry)
  while (sourcesByMessageId.size > maxEntries) sourcesByMessageId.delete(sourcesByMessageId.keys().next().value)
  const serialized = JSON.stringify([...sourcesByMessageId.values()])
  writeQueue = writeQueue.then(async () => {
    await fs.mkdir(path.dirname(sourceFile), { recursive: true })
    await fs.writeFile(sourceFile, `${serialized}\n`, 'utf8')
  })
  try {
    await writeQueue
  } catch (error) {
    console.warn('[HTML APP] No se pudo guardar el índice de códigos:', error?.message || error)
  }
}

const titleInMessage = (message) => {
  const pending = [message]
  const visited = new Set()
  while (pending.length && visited.size < 500) {
    const value = pending.shift()
    if (!value || typeof value !== 'object' || visited.has(value)) continue
    visited.add(value)
    const title = value.messageContextInfo?.botMetadata?.messageDisclaimerText ||
      value.botMetadata?.messageDisclaimerText
    if (typeof title === 'string' && title.trim()) return title
    for (const nested of Object.values(value)) {
      if (nested && typeof nested === 'object') pending.push(nested)
    }
  }
  return ''
}

export const findHtmlAppSource = async (messageId, quotedMessage) => {
  await loadSources()
  const byId = sourcesByMessageId.get(String(messageId || ''))
  if (byId) return byId.html
  const title = normalizeTitle(titleInMessage(quotedMessage))
  return title ? sourcesByTitle.get(title) || '' : ''
}
