import axios from 'axios'
import sharp from 'sharp'
import { isIPv4 } from 'node:net'

const API_BASE_URL = 'https://api.clashroyale.com/v1'
const CARD_ASSET_HOST = 'api-assets.clashroyale.com'
const REQUEST_TIMEOUT_MS = 15000
const CARD_WIDTH = 180
const CARD_HEIGHT = 238
const CARD_GAP = 12
const CARD_MARGIN = 16

const escapeXml = (value) => String(value || '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&apos;')

const formatNumber = (value) => Number(value || 0).toLocaleString('es-AR')

const normalizePlayerTag = (value) => String(value || '')
  .trim()
  .replace(/\s+/g, '')
  .replace(/^#/, '')
  .toUpperCase()

const getPlayer = async (playerTag, token) => {
  const response = await axios.get(`${API_BASE_URL}/players/${encodeURIComponent(`#${playerTag}`)}`, {
    headers: { Authorization: `Bearer ${token}` },
    family: 4,
    maxRedirects: 0,
    timeout: REQUEST_TIMEOUT_MS,
    maxContentLength: 2 * 1024 * 1024,
  })
  return response.data
}

const getCardImage = async (url) => {
  const parsedUrl = new URL(url)
  if (parsedUrl.protocol !== 'https:' || parsedUrl.hostname !== CARD_ASSET_HOST) {
    throw new Error('La API devolvió una URL de imagen de carta no válida.')
  }
  const response = await axios.get(parsedUrl.href, {
    responseType: 'arraybuffer',
    timeout: REQUEST_TIMEOUT_MS,
    maxContentLength: 5 * 1024 * 1024,
  })
  return Buffer.from(response.data)
}

const makeDeckImage = async (cards) => {
  const width = CARD_MARGIN * 2 + CARD_WIDTH * 4 + CARD_GAP * 3
  const height = CARD_MARGIN * 2 + CARD_HEIGHT * 2 + CARD_GAP
  const tiles = cards.map((card, index) => {
    const column = index % 4
    const row = Math.floor(index / 4)
    const x = CARD_MARGIN + column * (CARD_WIDTH + CARD_GAP)
    const y = CARD_MARGIN + row * (CARD_HEIGHT + CARD_GAP)
    const title = escapeXml(String(card.name || '').slice(0, 32))
    const level = escapeXml(`Nv. ${card.level ?? '?'}`)
    return { card, x, y, title, level }
  })
  const background = Buffer.from(
    `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg"><rect width="100%" height="100%" fill="#111827"/>${tiles.map(({ x, y, title, level }) =>
      `<rect x="${x}" y="${y}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="14" fill="#263449"/><text x="${x + CARD_WIDTH / 2}" y="${y + 211}" text-anchor="middle" fill="#fff" font-family="Arial,sans-serif" font-size="17" font-weight="700">${title}</text><text x="${x + CARD_WIDTH / 2}" y="${y + 232}" text-anchor="middle" fill="#cbd5e1" font-family="Arial,sans-serif" font-size="14">${level}</text>`
    ).join('')}</svg>`
  )

  const overlays = (await Promise.all(tiles.map(async ({ card, x, y }) => {
    const imageUrl = card.iconUrls?.medium || card.iconUrls?.evolution || card.iconUrls?.small
    if (!imageUrl) return null
    try {
      const image = await getCardImage(imageUrl)
      const resized = await sharp(image)
        .resize(CARD_WIDTH - 12, 190, { fit: 'contain', withoutEnlargement: true })
        .png()
        .toBuffer()
      return { input: resized, left: x + 6, top: y + 4 }
    } catch (error) {
      console.warn(`[CLASHR] No se pudo cargar la imagen de ${card.name}: ${error.message}`)
      return null
    }
  }))).filter(Boolean)

  return sharp(background).composite(overlays).png().toBuffer()
}

const formatApiError = (error, showServerIp) => {
  const status = error.response?.status
  if (status === 400 || status === 404) return 'No encontré ese jugador. Revisá su etiqueta, por ejemplo: %clashr #2PPYL0.'
  if (status === 401) return 'El token de Clash Royale no es válido o venció. Configura uno nuevo en CLASH_ROYALE_API_TOKEN.'
  if (status === 403) {
    const { reason, message } = error.response?.data ?? {}
    if (/invalid.?ip/i.test(String(reason)) || /request origin|ip address.*not (?:allowed|authorized|permitted)|not (?:allowed|authorized|permitted).*\bip\b/i.test(String(message))) {
      const detail = String(message)
      const reportedIps = [...new Set((detail.match(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g) || []).filter(isIPv4))]
      const ip = detail.match(/request origin\s*\(((?:\d{1,3}\.){3}\d{1,3})\)/i)?.[1] ||
        (reportedIps.length === 1 ? reportedIps[0] : '')
      const serverIp = isIPv4(ip || '') ? ip : ''
      if (serverIp) console.warn(`[CLASHR] IPv4 de salida que vio Supercell: ${serverIp}`)
      const allowedIp = showServerIp && serverIp
        ? `En *Allowed IP Addresses* poné *${serverIp}*, la IPv4 que vio Supercell.`
        : 'En *Allowed IP Addresses* poné la IPv4 pública de salida del servidor.'
      return `Supercell rechazó la IPv4 de salida del servidor. ${allowedIp} Creá una clave en developer.clashroyale.com, reemplazá CLASH_ROYALE_API_TOKEN en el .env y reiniciá el bot.`
    }
    if (/invalid.?authorization|invalid.?token|expired|revoked/i.test(`${reason} ${message}`)) {
      return 'Supercell rechazó la clave. Generá una clave de desarrollador y ponela en CLASH_ROYALE_API_TOKEN en el .env de Cafirexos.'
    }
    return 'Supercell rechazó el acceso (HTTP 403). Revisá que CLASH_ROYALE_API_TOKEN sea una clave del portal developer.clashroyale.com y esté autorizada para la IPv4 pública de Cafirexos.'
  }
  if (status === 429) return 'La API de Clash Royale alcanzó su límite temporal. Espera un momento y vuelve a intentar.'
  if (status >= 500) return 'La API de Clash Royale no está disponible en este momento. Intenta más tarde.'
  if (error.code === 'ECONNABORTED') return 'La API de Clash Royale tardó demasiado en responder. Intenta de nuevo.'
  return 'No pude consultar la API de Clash Royale. Comprueba tu conexión e inténtalo otra vez.'
}

const handler = async (m, { conn, text, usedPrefix, isOwner, isROwner }) => {
  const token = String(process.env.CLASH_ROYALE_API_TOKEN || '').trim().replace(/^Bearer\s+/i, '')
  if (!token) {
    return conn.reply(m.chat, 'Falta configurar CLASH_ROYALE_API_TOKEN en el archivo .env. No compartas ese token en el chat.', m)
  }

  const playerTag = normalizePlayerTag(text)
  if (!playerTag) return conn.reply(m.chat, `Uso: ${usedPrefix}clashr <tag del jugador>\nEjemplo: ${usedPrefix}clashr #2PPYL0`, m)
  if (!/^[0289PYLQGRJCUV]{3,15}$/.test(playerTag)) {
    return conn.reply(m.chat, 'Ese tag no tiene el formato esperado. Copia la etiqueta del jugador desde su perfil de Clash Royale.', m)
  }

  try {
    const player = await getPlayer(playerTag, token)
    const cards = Array.isArray(player.currentDeck) ? player.currentDeck : []
    if (cards.length !== 8) {
      return conn.reply(m.chat, `Encontré a *${player.name}*, pero la API no devolvió un mazo actual completo.`, m)
    }

    const averageElixir = cards.reduce((total, card) => total + Number(card.elixirCost || 0), 0) / cards.length
    const clanLine = player.clan ? `\n🏰 Clan: *${player.clan.name}* (${player.clan.tag})` : ''
    const displayTag = `#${String(player.tag || playerTag).replace(/^#/, '')}`
    const caption = [
      `👑 *${player.name}* · ${displayTag}`,
      `🏆 Trofeos: *${formatNumber(player.trophies)}* · Récord: *${formatNumber(player.bestTrophies)}*`,
      `🏟️ Arena: *${player.arena?.name || 'Sin datos'}* · Nivel: *${player.expLevel ?? '—'}`,
      `⚔️ Victorias: *${formatNumber(player.wins)}* · Derrotas: *${formatNumber(player.losses)}* · Tres coronas: *${formatNumber(player.threeCrownWins)}*`,
      `🃏 Elixir promedio del mazo: *${averageElixir.toFixed(1)}*`,
      `\n*MAZO ACTUAL*`,
      ...cards.map((card) => `• ${card.name} · Nv. ${card.level ?? '?'}${card.evolutionLevel ? ` · Evolución ${card.evolutionLevel}` : ''}`),
      clanLine,
    ].filter(Boolean).join('\n')
    const deckImage = await makeDeckImage(cards)
    return conn.sendMessage(m.chat, { image: deckImage, caption }, { quoted: m })
  } catch (error) {
    const status = error.response?.status
    console.error(`[CLASHR] Falló la consulta (HTTP ${status || 'sin respuesta'}): ${error.message}`)
    return conn.reply(m.chat, formatApiError(error, isOwner || isROwner), m)
  }
}

handler.help = ['clashr <tag de jugador>']
handler.tags = ['games']
handler.command = ['clashr']
handler.group = true

export default handler
