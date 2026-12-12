import { getInteractiveResponse } from '@whiskeysockets/baileys'

const menusBySocket = new WeakMap()
const DEFAULT_MENU_TTL_MS = 10 * 60 * 1000
const MAX_PENDING_MENUS = 200
const MENU_ROW_PREFIX = 'joa_menu_section_'

const normalizeJid = (jid) => String(jid || '').replace(/:\d+(?=@)/, '').trim().toLowerCase()

const validateList = ({ body, buttonText, sections }) => {
  if (typeof body !== 'string' || !body.trim()) throw new TypeError('La lista necesita un texto principal.')
  if (typeof buttonText !== 'string' || !buttonText.trim()) throw new TypeError('La lista necesita el texto del boton.')
  if (body.length > 1024) throw new RangeError('El texto principal de la lista supera 1024 caracteres.')
  if (buttonText.length > 20) throw new RangeError('El texto del boton supera 20 caracteres.')
  if (!Array.isArray(sections) || !sections.length) throw new TypeError('La lista necesita al menos una seccion.')
  if (sections.length > 10) throw new RangeError('WhatsApp admite hasta 10 secciones por lista.')
  const rows = sections.flatMap((section) => section?.rows || [])
  if (!rows.length || rows.length > 10) throw new RangeError('WhatsApp admite entre 1 y 10 opciones por lista.')
  const ids = new Set()
  for (const row of rows) {
    const id = String(row?.id || row?.rowId || '')
    const title = String(row?.title || '').trim()
    if (!id || !title) throw new TypeError('Cada opcion necesita un id interno y un titulo.')
    if (title.length > 24) throw new RangeError(`El titulo de opcion supera 24 caracteres: ${title}`)
    if (String(row?.description || '').length > 72) throw new RangeError(`La descripcion supera 72 caracteres: ${title}`)
    if (ids.has(id)) throw new Error(`Id de opcion duplicado: ${id}`)
    ids.add(id)
  }
  for (const section of sections) {
    if (String(section?.title || '').length > 24) throw new RangeError('El titulo de seccion supera 24 caracteres.')
  }
}

const getSocketMenus = (conn) => {
  let menus = menusBySocket.get(conn)
  if (!menus) {
    menus = new Map()
    menusBySocket.set(conn, menus)
  }
  return menus
}

const rememberMenu = (conn, chat, messageId, owner, actions, sections, ttlMs) => {
  if (!messageId || !owner) return
  const menus = getSocketMenus(conn)
  const now = Date.now()
  for (const [key, value] of menus) if (value.expiresAt <= now) menus.delete(key)
  menus.set(`${chat}:${messageId}`, {
    owner: normalizeJid(owner),
    actions: new Map(Object.entries(actions || {})),
    fallbackRows: sections.flatMap((section) => section.rows || []).map((row, index) => ({
      number: String(index + 1),
      id: String(row.id || row.rowId),
    })),
    expiresAt: now + ttlMs,
  })
  while (menus.size > MAX_PENDING_MENUS) menus.delete(menus.keys().next().value)
}

const createFallbackText = ({ body, sections }) => {
  const rows = sections.flatMap((section) => (section.rows || []).map((row) => ({ ...row, section: section.title })))
  return `${body}\n\n${rows.map((row, index) => `${index + 1}. ${row.title}${row.description ? ` - ${row.description}` : ''}`).join('\n')}\n\nResponde a este mensaje con el numero de la opcion.`
}

/** Send a native-flow single-select menu, falling back to numbered text if unsupported. */
export async function sendInteractiveList(conn, chat, options, { owner, actions, quoted, ttlMs = DEFAULT_MENU_TTL_MS } = {}) {
  validateList(options)
  for (const row of options.sections.flatMap((section) => section.rows || [])) {
    const id = String(row.id || row.rowId)
    if (typeof actions?.[id] !== 'string' || !actions[id]) throw new TypeError(`La opcion ${id} no tiene una accion asociada.`)
  }
  let sent
  let nativeError
  try {
    sent = await conn.sendMessage(chat, {
      interactive: {
        body: options.body,
        ...(options.footer ? { footer: options.footer } : {}),
        nativeFlow: {
          buttons: [{
            type: 'single_select',
            title: options.buttonText,
            sections: options.sections,
          }],
        },
      },
    }, quoted ? { quoted } : {})
  } catch (error) {
    nativeError = error
    sent = await conn.sendMessage(chat, { text: createFallbackText(options) }, quoted ? { quoted } : {})
  }
  rememberMenu(conn, chat, sent?.key?.id, owner, actions, options.sections, ttlMs)
  if (nativeError) console.warn('[MENU] Lista nativa no disponible; se envio el selector de texto:', nativeError?.message || nativeError)
  return sent
}

/** Resolve native list replies or the numbered fallback, scoped to its author and chat. */
export function resolveInteractiveListSelection(conn, message) {
  if (!conn || !message) return { status: 'unrelated' }
  const response = getInteractiveResponse(message)
  const chat = message?.chat || message?.key?.remoteJid
  const context = message?.msg?.contextInfo || message?.message?.extendedTextMessage?.contextInfo || {}
  const quotedId = response?.quotedId || context.stanzaId
  const selectionId = ['list', 'native_flow'].includes(response?.type) ? String(response.id || '') : null
  const fallbackNumber = !response && /^\s*\d{1,2}\s*$/.test(String(message?.text || ''))
    ? String(message.text).trim()
    : null
  if (!selectionId && !fallbackNumber) return { status: 'unrelated' }

  const sender = normalizeJid(message?.sender || message?.key?.participant || message?.key?.remoteJid)
  const menus = getSocketMenus(conn)
  const key = `${chat}:${quotedId || ''}`
  const pending = menus.get(key)
  if (!pending) {
    if (selectionId?.startsWith(MENU_ROW_PREFIX)) return { status: 'expired' }
    return { status: 'unrelated' }
  }
  if (!pending || pending.expiresAt <= Date.now()) {
    menus.delete(key)
    return { status: 'expired' }
  }
  if (pending.owner !== sender) return { status: 'forbidden' }
  const resolvedId = selectionId || pending.fallbackRows.find((row) => row.number === fallbackNumber)?.id
  const action = pending.actions.get(resolvedId)
  if (typeof action !== 'string' || !action) return { status: 'invalid' }
  menus.delete(key)
  return { status: 'ok', action, response }
}
