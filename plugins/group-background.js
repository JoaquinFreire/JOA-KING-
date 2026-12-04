import sharp from 'sharp'
import {
  CHAT_THEME_PRESETS,
  ThemeError,
  isWallpaperMessage,
  normalizeWallpaper,
  parseTheme,
  readImage,
  setThemeGroup,
} from '../lib/group-theme-helper.js'

const COLOR_NAMES = Object.freeze({
  rosa: 'ff69b4', azul: '1e90ff', morado: '9b59b6', negro: '121212',
  verde: '2ecc71', rojo: 'e74c3c', amarillo: 'f1c40f', naranja: 'e67e22', blanco: 'f5f6fa',
})
const THEME_LIMIT = 3
const OWNER_THEME_LIMIT = 5
const MAX_SAVED_WALLPAPER_BYTES = 2 * 1024 * 1024
const COLOR_SCHEMES = Object.freeze({
  'ff69b4': 'pink', '1e90ff': 'royal-blue', '9b59b6': 'tyrian-purple',
  '121212': 'dune-mono', '2ecc71': 'emerald', 'e74c3c': 'red',
  'f1c40f': 'warm-yellow', 'e67e22': 'sunrise-orange', 'f5f6fa': 'cream',
})

// These Spanish aliases map the named solid colors to available bubble schemes when used with an image.
function getSavedThemes(chat) {
  if (!Array.isArray(chat.groupThemes)) chat.groupThemes = []
  chat.groupThemes = chat.groupThemes.filter((item) => item && typeof item.name === 'string' && item.value)
  return chat.groupThemes
}

function normalizeName(value) {
  return String(value || '').trim().toLocaleLowerCase('es')
}

function toThemeContent(parsed, wallpaper) {
  if (parsed.mode === 'reset') return { reset: true }
  const content = {}
  if (parsed.mode === 'color') {
    if (wallpaper) {
      const scheme = COLOR_SCHEMES[parsed.hex.toLowerCase()]
      if (!scheme) throw new ThemeError('INPUT', 'Ese hex se puede usar como fondo sólido. Para combinar imagen y estilo de texto, usa uno de los colores de la lista o un preset.')
      content.theme = scheme
      content.wallpaper = wallpaper
    } else content.color = parsed.hex
  }
  else if (parsed.mode === 'preset') {
    content.theme = parsed.scheme
    if (wallpaper) content.wallpaper = wallpaper
  }
  else if (parsed.mode === 'wallpaper') content.wallpaper = wallpaper || parsed.url
  else if (parsed.mode === 'bubble') {
    if (wallpaper) content.wallpaper = wallpaper
    content.bubble = parsed.bubble
  }
  else throw new ThemeError('INPUT', 'Usá un color, preset, bubble, imagen/GIF/video o *reset*.')
  if (parsed.bubble && parsed.mode !== 'bubble') content.bubble = parsed.bubble
  return content
}

async function parseRequestedTheme(m, text) {
  const image = isWallpaperMessage(m.quoted) || isWallpaperMessage(m)
  const parsed = parseTheme(text, image)
  if (parsed.mode === 'list' || parsed.mode === 'help') return { parsed, value: null, wallpaper: null }
  let wallpaper
  if (parsed.mode === 'wallpaper' || (image && ['bubble', 'preset', 'color'].includes(parsed.mode))) {
    const source = isWallpaperMessage(m.quoted) ? m.quoted : isWallpaperMessage(m) ? m : null
    if (source) {
      const raw = await readImage(source)
      wallpaper = await normalizeWallpaper(raw)
    } else if (parsed.mode === 'wallpaper' && parsed.url) {
      wallpaper = parsed.url
    }
  }
  return { parsed, value: toThemeContent(parsed, wallpaper), wallpaper }
}

function parseSaveInput(rest) {
  const separator = rest.indexOf('+')
  if (separator < 0) return { name: rest.trim(), valueText: '' }
  return { name: rest.slice(0, separator).trim(), valueText: rest.slice(separator + 1).trim() }
}

function helpText(prefix) {
  return `✐ *Tema del grupo*\n\n› Imagen/GIF/video como fondo: responde al medio con *${prefix}edit theme*.\n› Imagen + estilo de texto: responde a la imagen con *${prefix}edit theme tema royal-blue* o *${prefix}edit theme rosa*.\n› Sin imagen, un color deja el fondo sólido: *${prefix}edit theme rosa* o *${prefix}edit theme #ff69b4*.\n› Un estilo de texto sin imagen: *${prefix}edit theme tema royal-blue*.\n› Burbujas: *${prefix}edit theme bubble pink-tonal*; con imagen, responde a ella.\n› Restablecer: *${prefix}edit theme reset*.\n\n› Guardar para este grupo (máximo ${THEME_LIMIT}):\n*${prefix}add theme noche + tema default-mono*\n*${prefix}add theme playa* + responde a una imagen para guardarla.\n› Editar un guardado: *${prefix}edit theme noche + tema royal-blue*; si dejas vacío lo que va después de +, responde a una imagen para ponerla como fondo.\n› Aplicar / listar / eliminar: *${prefix}edit theme usar noche* · *${prefix}list theme* · *${prefix}del theme noche*\n\n› Temas globales de owners (máximo ${OWNER_THEME_LIMIT}): *${prefix}add themeo noche + tema royal-blue*, *${prefix}edit themeo usar noche*, *${prefix}del themeo noche*, *${prefix}list themeo*. Al guardar una imagen, respóndela al comando.`
}

function catalogText(chat, prefix = '%') {
  const colorNames = [...new Set([...Object.keys(COLOR_NAMES)])]
  const textColors = ['rosa → pink', 'azul → royal-blue', 'morado → tyrian-purple', 'negro → dune-mono', 'verde → emerald', 'rojo → red', 'amarillo → warm-yellow', 'naranja → sunrise-orange', 'blanco → cream']
  const presets = Object.keys(CHAT_THEME_PRESETS)
  const saved = getSavedThemes(chat)
  const savedLine = saved.length ? `\n\n✿ *Guardados:*\n${saved.map((item, index) => `${index + 1}. ${item.name}`).join('\n')}` : ''
  return `✐ *Colores sólidos:* ${colorNames.join(', ')}\n*Colores para texto al responder a una imagen:* ${textColors.join(', ')}\n(Usa el color, por ejemplo *${prefix}edit theme rosa*, o escribe *tema <preset>*.)\n\n✿ *Estilos de texto/burbujas:* ${presets.join(', ')}${savedLine}`
}

function getOwnerThemes() {
  if (!Array.isArray(global.db.data.ownerThemes)) global.db.data.ownerThemes = []
  global.db.data.ownerThemes = global.db.data.ownerThemes.filter((item) => item && typeof item.name === 'string' && item.value)
  return global.db.data.ownerThemes
}

async function storeThemeValue(value, wallpaper) {
  if (!wallpaper) return value
  if (typeof wallpaper === 'string') return value
  const optimized = await sharp(wallpaper, { limitInputPixels: 40000000 }).resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82, mozjpeg: true }).toBuffer()
  if (optimized.length > MAX_SAVED_WALLPAPER_BYTES) throw new ThemeError('IMAGE', 'La imagen optimizada supera 2 MB y no se puede guardar.')
  return { ...value, wallpaper: undefined, wallpaperBase64: optimized.toString('base64') }
}

function loadThemeValue(item) {
  const value = { ...item.value }
  if (value.wallpaperBase64) {
    value.wallpaper = Buffer.from(value.wallpaperBase64, 'base64')
    delete value.wallpaperBase64
  }
  return value
}

function parseEditSaved(rest) {
  const separator = rest.indexOf('+')
  if (separator < 0) return null
  return { name: rest.slice(0, separator).trim(), valueText: rest.slice(separator + 1).trim() }
}

const handler = async (m, { conn, command, text = '', usedPrefix = '%', chat, isAdmin, isOwner, isROwner, isBotAdmin }) => {
  const input = String(text || '').trim()
  let action = command
  let scope = 'group'
  let rest = input

  if (command === 'theme' || command === 'themeo') {
    action = 'apply'
    scope = command === 'themeo' ? 'owner' : 'group'
  } else {
    const match = /^(themeo|theme)(?:\s+|$)/i.exec(input)
    if (!match) return
    scope = match[1].toLowerCase() === 'themeo' ? 'owner' : 'group'
    rest = input.slice(match[0].length).trim()
  }

  if (!m.isGroup || !m.chat?.endsWith('@g.us')) return conn.reply(m.chat, 'Los temas solo se pueden cambiar dentro de grupos.', m)
  const botOwner = Boolean(isOwner || isROwner)
  if (scope === 'owner' && !botOwner) return conn.reply(m.chat, 'Los temas globales solo los pueden administrar y aplicar los owners del bot.', m)
  if (scope === 'group' && ['apply', 'edit', 'add', 'del'].includes(action) && !isAdmin && !botOwner) {
    return conn.reply(m.chat, 'Solo los administradores del grupo pueden cambiar o guardar temas.', m)
  }
  if (['apply', 'edit'].includes(action) && isBotAdmin === false) {
    return conn.reply(m.chat, 'El bot necesita ser administrador para cambiar el tema del grupo.', m)
  }

  const groupChat = chat || (global.db.data.chats[m.chat] ||= {})
  const saved = scope === 'owner' ? getOwnerThemes() : getSavedThemes(groupChat)
  const limit = scope === 'owner' ? OWNER_THEME_LIMIT : THEME_LIMIT
  const scopeLabel = scope === 'owner' ? 'themeo' : 'theme'

  if (action === 'list') {
    if (rest) return conn.reply(m.chat, helpText(usedPrefix), m)
    if (scope === 'owner') {
      const names = saved.length ? saved.map((item, index) => `${index + 1}. ${item.name}`).join('\n') : 'Todavía no hay temas globales guardados.'
      return conn.reply(m.chat, `✐ *Temas globales de owners* (máximo ${OWNER_THEME_LIMIT}):\n${names}\n\n${catalogText({ groupThemes: [] }, usedPrefix)}`, m)
    }
    return conn.reply(m.chat, catalogText(groupChat, usedPrefix), m)
  }
  if (action === 'help' || (!rest && !isWallpaperMessage(m.quoted) && !isWallpaperMessage(m))) return conn.reply(m.chat, helpText(usedPrefix), m)

  if (action === 'del') {
    const name = rest.trim()
    const index = saved.findIndex((item) => normalizeName(item.name) === normalizeName(name))
    if (index < 0) return conn.reply(m.chat, `No hay un tema ${scope === 'owner' ? 'global ' : ''}guardado llamado *${name}*. Usa *${usedPrefix}list ${scopeLabel}*.`, m)
    const [removed] = saved.splice(index, 1)
    await global.db.write()
    return conn.reply(m.chat, `Tema ${scope === 'owner' ? 'global ' : ''}*${removed.name}* eliminado.`, m)
  }

  if (action === 'add') {
    const { name, valueText } = parseSaveInput(rest)
    if (!name || name.length > 32 || /[\r\n]/.test(name)) return conn.reply(m.chat, `Uso: *${usedPrefix}add ${scopeLabel} <nombre> + <color/preset>* o responde a una imagen/GIF/video.`, m)
    if (saved.some((item) => normalizeName(item.name) === normalizeName(name))) return conn.reply(m.chat, `Ya existe un tema ${scope === 'owner' ? 'global ' : ''}llamado *${name}*.`, m)
    if (saved.length >= limit) return conn.reply(m.chat, `Ya hay ${limit} temas ${scope === 'owner' ? 'globales' : 'guardados en este grupo'}. Elimina uno con *${usedPrefix}del ${scopeLabel} <nombre>* antes de agregar otro.`, m)
    try {
      const { value, wallpaper } = await parseRequestedTheme(m, valueText)
      if (!valueText && !wallpaper) throw new ThemeError('INPUT', 'Indica color/preset después de + o responde a una imagen/GIF/video.')
      saved.push({ name, value: await storeThemeValue(value, wallpaper), createdAt: Date.now() })
      await global.db.write()
      return conn.reply(m.chat, `Tema ${scope === 'owner' ? 'global ' : ''}*${name}* guardado. Usa *${usedPrefix}edit ${scopeLabel} usar ${name}* para aplicarlo.`, m)
    } catch (error) {
      return conn.reply(m.chat, error?.message || 'No pude guardar ese tema.', m)
    }
  }

  if (action === 'edit' && /^usar\s+/i.test(rest)) {
    const name = rest.replace(/^usar\s+/i, '').trim()
    const item = saved.find((entry) => normalizeName(entry.name) === normalizeName(name))
    if (!item) return conn.reply(m.chat, `No hay un tema ${scope === 'owner' ? 'global ' : ''}guardado llamado *${name}*. Usa *${usedPrefix}list ${scopeLabel}*.`, m)
    try {
      await m.react?.('⏳')
      await setThemeGroup(conn, m.chat, loadThemeValue(item))
      await m.react?.('✅')
      return conn.reply(m.chat, `Tema ${scope === 'owner' ? 'global ' : ''}*${item.name}* aplicado.`, m)
    } catch (error) {
      await m.react?.('❌')
      return conn.reply(m.chat, `No se pudo aplicar el tema: ${error?.message || error}`, m)
    }
  }

  if (action === 'edit') {
    const edit = parseEditSaved(rest)
    if (edit) {
      const item = saved.find((entry) => normalizeName(entry.name) === normalizeName(edit.name))
      if (!item) return conn.reply(m.chat, `No hay un tema ${scope === 'owner' ? 'global ' : ''}guardado llamado *${edit.name}*.`, m)
      try {
        const { value, wallpaper } = await parseRequestedTheme(m, edit.valueText)
        if (!edit.valueText && !wallpaper) return conn.reply(m.chat, 'Después de + indica un color/preset, o responde a una imagen/GIF/video para usarlo como fondo.', m)
        item.value = await storeThemeValue(value, wallpaper)
        item.updatedAt = Date.now()
        await global.db.write()
        return conn.reply(m.chat, `Tema ${scope === 'owner' ? 'global ' : ''}*${item.name}* actualizado.`, m)
      } catch (error) {
        return conn.reply(m.chat, error?.message || 'No pude editar ese tema.', m)
      }
    }
  }

  if (action !== 'apply' && action !== 'edit') return
  try {
    const { parsed, value } = await parseRequestedTheme(m, rest)
    if (parsed.mode === 'list') return conn.reply(m.chat, catalogText(groupChat, usedPrefix), m)
    if (parsed.mode === 'help') return conn.reply(m.chat, helpText(usedPrefix), m)
    await m.react?.('⏳')
    await setThemeGroup(conn, m.chat, value)
    await m.react?.('✅')
    return conn.reply(m.chat, `${parsed.label || 'Tema del grupo'} aplicado.`, m)
  } catch (error) {
    await m.react?.('❌')
    return conn.reply(m.chat, `No se pudo cambiar el tema: ${error?.message || error}`, m)
  }
}

handler.help = ['edit theme [color/preset/reset] (responde a imagen para combinar fondo y estilo)', 'add theme <nombre> + <tema>', 'edit theme <nombre> + <tema>', 'edit theme usar <nombre>', 'del theme <nombre>', 'list theme', 'add themeo <nombre> + <tema> (owner)', 'edit themeo usar <nombre> (owner)', 'del themeo <nombre> (owner)', 'list themeo (owner)']
handler.tags = ['group']
handler.command = ['theme', 'themeo', 'edit', 'add', 'del', 'list']

export default handler
