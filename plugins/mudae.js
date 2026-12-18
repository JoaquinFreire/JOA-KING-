import crypto from 'crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import { readFileSync } from 'fs'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import fetch from 'node-fetch'
import { Blob, FormData } from 'formdata-node'
import Jimp from 'jimp'
import sharp from 'sharp'
import { beginCommandExecution } from '../lib/command-execution.js'
import { getAllOwnerNumbers } from '../lib/owner-management.js'
import { withNewsletterForwardContext, withNewsletterForwardOptions } from '../lib/newsletter-forward.js'
import { sendMenuMessage } from '../lib/menu-image.js'
import { formatMudaeMenu } from '../lib/menu-typography.js'
import { dragonBallCharacters, dragonBallIds } from '../lib/dragon-balls.js'
import { searchPinterestImages } from './downloads-pinterest.js'

export const MUDAE_CONFIG = Object.freeze({
  ROLL_COOLDOWN: 3000,
  ROLL_LIMIT: 3,
  ROLL_PURCHASE_LIMIT: 10,
  ROLL_EXHAUSTED_COOLDOWN: 30 * 60 * 1000,
  ROLL_WEIGHT_TOP_1: 0.4,
  ROLL_WEIGHT_TOP_10: 0.5,
  ROLL_WEIGHT_TOP_30: 0.65,
  ROLL_WEIGHT_TOP_100: 0.8,
  ROLL_WEIGHT_TOP_200: 0.9,
  SPELL_ROLL_WEIGHT_MULTIPLIER: 1.5,
  SPELL_ROLL_WEIGHT_STEP: 0.2,
  SPELL_ROLL_WEIGHT_MIN: 0.1,
  SPELL_ROLL_WEIGHT_MAX: 10,
  GIFT_ROLL_PROBABILITY: 0.001,
  GIFT_ROLL_PROBABILITY_STEP: 0.0005,
  GIFT_ROLL_PROBABILITY_MAX: 0.01,
  DRAGON_BALL_ROLL_PROBABILITY: 0.005,
  DRAGON_BALL_ROLL_PROBABILITY_STEP: 0.001,
  DRAGON_BALL_ROLL_PROBABILITY_MAX: 0.1,
  GIFT_ROLL_WEIGHT_STEP: 0.2,
  SPELL_CLAIM_COST: 5,
  CLAIM_LIMIT: 2,
  CLAIM_COOLDOWN: 60 * 60 * 1000,
  CLAIM_DURATION: 35 * 1000,
  CLAIM_DURATION_LOW_POOL: 60 * 1000,
  CLAIM_DURATION_LOW_POOL_THRESHOLD: 0.5,
  EXTRA_CLAIM_CHARACTER_THRESHOLD: 12,
  EXTRA_CLAIM_IMAGE_THRESHOLD: 25,
  EXTRA_CLAIM_CREDIT_CAP: 2,
  KIOSK_PRICES: Object.freeze({
    extraRolls: 475,
    simpleRoll: 35,
    extraClaim: 240,
    wishlistUpgrade: Object.freeze([350, 400, 450, 600, 650, 700, 750]),
  }),
  GIFT_CHARACTER_VALUE: 6767,
  GIFT_REVEAL_DELAY: 5000,
  IMAGE_SEARCH_COOLDOWN: 90 * 1000,
  RW_PENALTY_DURATION: 50 * 60 * 1000,
  ADD_CHARACTER_COOLDOWN: 15 * 1000,
  TRADE_COOLDOWN: 12 * 60 * 60 * 1000,
  VOTE_COOLDOWN: 24 * 60 * 60 * 1000,
  VOTE_VALUE_INCREMENT: 113,
  CLAIMED_VOTE_VALUE_INCREMENT: 25,
  LUCKY_BOX_COST: 50,
  LUCKY_BOX_COOLDOWN: 4 * 60 * 60 * 1000,
  LUCKY_BOX_REWARD_DURATION: 10 * 60 * 1000,
  LUCKY_BOX_RW_BONUS_DURATION: 30 * 60 * 1000,
  CONTRIBUTION_IMAGE_RW_THRESHOLD: 3,
  CONTRIBUTION_RW_CREDIT_CAP: 10,
  LUCKY_BOX_RW_PENALTY: 15 * 60 * 1000,
  LUCKY_BOX_CLAIM_PENALTY: 10 * 60 * 1000,
  WISHLIST_LIMIT: 3,
  WISHLIST_MAX: 16,
  DIAMOND_DROP_PROBABILITY: 0.07, // Probabilidad por RW de personaje reclamado: 0.07 = 7%.
  DIAMOND_ENERGY: Object.freeze({
    orange: Object.freeze({ emoji: '🟠', capacity: 5, rechargeMs: 2 * 60 * 60 * 1000 }),
    green: Object.freeze({ emoji: '🟢', capacity: 3, rechargeMs: 4 * 60 * 60 * 1000 }),
    blue: Object.freeze({ emoji: '🔵', capacity: 2, rechargeMs: 6 * 60 * 60 * 1000 }),
  }),
  DEFAULT_CHARACTER_VALUE: 1000,
  GUESS_GAME_LIVES: 3,
  GUESS_GAME_DURATION: 4 * 60 * 1000,
  GUESS_GAME_COOLDOWN: 2 * 60 * 1000,
})

const SEARCH_CHARACTER_LIMIT = 100
const mudaePluginDirectory = path.dirname(fileURLToPath(import.meta.url))
const SPELL_DURATION_DAY = 24 * 60 * 60 * 1000
const DRAGON_BALL_SET_DURATION = 36 * 60 * 60 * 1000
const MASCOT_PROTECTION_DURATION = 3 * 24 * 60 * 60 * 1000
const MASCOT_FEED_PRICE = 200
const SPELL_CARDS = [
  { id: 'spell-boleto-rw', name: '🎟️ Boleto de RW', album: 'Hechizos', value: 1000, effect: 'Suma 5 RW a cada recarga durante 1 día.', usage: 'No requiere comando: se activa automáticamente y suma 5 RW a tus recargas.', spell: 'boleto-rw', image: 'images/spells/boleto-rw.svg' },
  { id: 'spell-reclamo-extra', name: '💗 Reclamo extra', album: 'Hechizos', value: 1000, effect: 'Otorga 1 reclamo cada 12 h durante 1 día.', usage: 'No requiere comando: recibís un reclamo ahora y otro dentro de 12 h; ambos vencen al terminar el día.', spell: 'reclamo-extra', image: 'images/spells/reclamo-extra.svg' },
  { id: 'spell-radar-deseo', name: '🔮 Radar de deseo', album: 'Hechizos', value: 1000, effect: 'Aumenta la probabilidad de que aparezca un personaje de tu wishlist.', usage: 'No requiere comando: agregá personajes a tu wishlist con %wish <personaje> para recibir el beneficio.', spell: 'radar-deseo', image: 'images/spells/radar-deseo.svg' },
  { id: 'spell-robarclaim', name: '🗝️ Robo de reclamo', album: 'Hechizos', value: 1000, effect: 'Permite robar 1 reclamo disponible; vence en 1 día.', usage: 'Usalo con %robarclaim @persona para quitarle un reclamo disponible.', spell: 'robarclaim', image: 'images/spells/robarclaim.svg' },
  { id: 'spell-recompensa-claim', name: '🪙 Recompensa por claim', album: 'Hechizos', value: 1000, effect: 'Recibís 10 monedas por cada personaje reclamado durante 12 h.', usage: 'No requiere comando: recibís las monedas automáticamente al reclamar personajes durante 12 h.', spell: 'recompensa-claim', image: 'images/spells/recompensa-claim.svg' },
  { id: 'spell-robarvalor', name: '💎 Robo de valor', album: 'Hechizos', value: 1000, effect: 'Traslada 167 de valor entre personajes; un uso en 1 día.', usage: 'Usalo con %robarvalor <personaje ajeno> + <personaje tuyo>.', spell: 'robarvalor', image: 'images/spells/robarvalor.svg' },
  { id: 'spell-anticlaim', name: '🛡️ Amuleto anticlaim', album: 'Hechizos', value: 1000, effect: 'Protege tus deseados de reclamos ajenos durante 3 h.', usage: 'No requiere comando: agregá personajes a tu wishlist con %wish <personaje>; el amuleto los protege automáticamente.', spell: 'anticlaim', image: 'images/spells/anticlaim.svg' },
  { id: 'spell-iman-album', name: '🧲 Imán de álbum', album: 'Hechizos', value: 1000, effect: 'Aumenta la probabilidad de que aparezca un personaje del álbum elegido.', usage: 'Elegí el álbum con %imanalb <álbum>.', spell: 'iman-album', image: 'images/spells/iman-album.svg' },
  { id: 'spell-robarmoneda', name: '🪙 Robo de monedas', album: 'Hechizos', value: 1000, effect: 'Permite robar 45 monedas; un uso en 1 día.', usage: 'Usalo con %robarmoneda @persona.', spell: 'robarmoneda', image: 'images/spells/robarmoneda.svg' },
  { id: 'spell-embrujar', name: '🌑 Embrujo de RW', album: 'Hechizos', value: 1000, effect: 'Impide que una persona tire RW durante 1 h; un uso en 1 día.', usage: 'Usalo con %embrujar @persona.', spell: 'embrujar', image: 'images/spells/embrujar.svg' },
  { id: 'spell-lastimarp', name: '🩸 Lastimar personaje', album: 'Hechizos', value: 1000, effect: 'Quita 450 de valor a un personaje; no baja de 0.', usage: 'Usalo con %lastimarp <personaje>.', spell: 'lastimarp', image: 'images/spells/lastimarp.svg' },
  { id: 'spell-sanar', name: '💚 Sanar personaje', album: 'Hechizos', value: 1000, effect: 'Suma 300 de valor a un personaje.', usage: 'Usalo con %sanarp <personaje>.', spell: 'sanar', image: 'images/spells/sanar.svg' },
]
SPELL_CARDS.push({ id: 'spell-liberacion-generosa', name: '🌿 Bendición del desapego', album: 'Hechizos', value: 1000, effect: 'Recibís 15 monedas extra por cada personaje que liberes durante 12 h (65 en total por liberación).', usage: 'Se activa al reclamarla; no requiere comando.', spell: 'liberacion-generosa', image: 'images/spells/liberacion-generosa.svg' })
Object.freeze(SPELL_CARDS)
const SPELL_BY_ID = new Map(SPELL_CARDS.map((spell) => [spell.id, spell]))
const dragonBallIdSet = new Set(dragonBallIds)
const MIN_DRAGON_BALL_SALE_PRICE = 676
const removeDragonBallWishlistEntries = (state) => {
  let changed = false
  for (const user of Object.values(state?.users || {})) {
    if (!Array.isArray(user?.wishlist)) continue
    const wishlist = user.wishlist.filter((id) => !dragonBallIdSet.has(String(id)))
    if (wishlist.length !== user.wishlist.length) {
      user.wishlist = wishlist
      changed = true
    }
  }
  return changed
}
const dragonBallSaleInstructions = (usedPrefix) =>
  `Las esferas del dragón no se pueden regalar ni cambiar por otro personaje; solo se venden por moneda. Usá ${usedPrefix}cambiarp <esfera> + <precio desde ${MIN_DRAGON_BALL_SALE_PRICE}> + @persona o publicala con ${usedPrefix}venderp <esfera> + <precio desde ${MIN_DRAGON_BALL_SALE_PRICE}>. Para comprar una esfera con cambio directo: ${usedPrefix}cambiarp <precio> + <esfera>.`
const isMudaeRollableCharacter = (character) =>
  !dragonBallIdSet.has(String(character?.id || '')) || Boolean(character?.localMediaPath || character?.imageUrl)
const isSpellCard = (character) => SPELL_BY_ID.has(String(character?.id || ''))
const formatSpellWait = (time) => {
  const seconds = Math.ceil(Math.max(0, Number(time) || 0) / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  return hours ? `${hours} h ${minutes} min` : `${minutes} min ${seconds % 60} s`
}

export const formatExternalCharacterName = (value) => {
  const name = String(value || '').trim().replace(/\s+/g, ' ')
  const parts = name.split(',').map((part) => part.trim()).filter(Boolean)
  return parts.length > 1 ? [...parts.slice(1), parts[0]].join(' ') : name
}

const searchAnimeCharacters = async (query, selectedIndex = null) => {
  const edge = 'https://jikan.lucashdo.com/v1'
  const official = 'https://api.jikan.moe/v4'
  const requestJson = async (url) => {
    const response = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(18000),
    })
    const raw = await response.text()
    let body
    try { body = JSON.parse(raw) } catch { throw new Error(`La API devolvió una respuesta no JSON (HTTP ${response.status}).`) }
    if (!response.ok) throw new Error(body?.error?.message || body?.message || `HTTP ${response.status}`)
    return body
  }
  const dataArray = (body) => Array.isArray(body?.data)
    ? body.data
    : Array.isArray(body?.data?.data) ? body.data.data : []
  let found
  try {
    found = dataArray(await requestJson(`${edge}/anime?q=${encodeURIComponent(query)}&page=1`))
  } catch (edgeError) {
    try {
      found = dataArray(await requestJson(`${official}/anime?q=${encodeURIComponent(query)}&limit=10`))
    } catch (officialError) {
      throw new Error(`Fallaron las dos fuentes de búsqueda: ${edgeError.message} / ${officialError.message}`)
    }
  }
  const series = found.map((item) => ({
    id: Number(item.malId ?? item.mal_id ?? item.id),
    name: String(item.titleEnglish || item.title_english || item.title || item.titleJapanese || '').trim(),
  })).filter((item) => item.id && item.name)
  if (!series.length) throw new Error(`No encontré resultados para "${query}".`)
  if (selectedIndex === null && series.length > 1) return { matches: series }
  if (selectedIndex !== null && (!Number.isInteger(selectedIndex) || selectedIndex < 1 || selectedIndex > series.length)) {
    throw new Error(`Ese número de serie no existe. Elige un número entre 1 y ${series.length}.`)
  }
  const selected = selectedIndex === null ? series[0] : series[selectedIndex - 1]
  let characters
  try {
    characters = dataArray(await requestJson(`${edge}/anime/${selected.id}/characters`))
  } catch {
    characters = dataArray(await requestJson(`${official}/anime/${selected.id}/characters`))
  }
  const names = [...new Map(characters
    .map((item) => formatExternalCharacterName(item?.character?.name || item?.name || ''))
    .filter(Boolean)
    .map((name) => [normalizeUnparenthesizedName(name), name])).values()]
    .slice(0, SEARCH_CHARACTER_LIMIT)
  if (!names.length) throw new Error(`No encontré personajes para "${selected.name}".`)
  return { name: selected.name, total: names.length, characters: names }
}

const loadLocalEnv = () => {
  let pendingKey = ''
  try {
    for (const rawLine of readFileSync(path.join(process.cwd(), '.env'), 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim()
      if (!line || line.startsWith('#')) continue
      const assignment = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line)
      if (assignment) {
        pendingKey = assignment[1]
        if (process.env[pendingKey] === undefined) process.env[pendingKey] = assignment[2].replace(/^['"]|['"]$/g, '')
        continue
      }
      if (pendingKey && process.env[pendingKey] !== undefined) process.env[pendingKey] += line.replace(/^['"]|['"]$/g, '')
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') console.warn('[MUDAE] No se pudo leer .env:', error?.message || error)
  }
}

loadLocalEnv()

const legacyDataDirectory = path.join(process.cwd(), 'data', 'mudae')
const localImageDirectory = path.join(legacyDataDirectory, 'images')
const configuredImageSource = String(process.env.MUDAE_IMAGE_SOURCE || 'local').trim().toLowerCase()
const useLocalImages = configuredImageSource !== 'cloudinary'
const configuredDataDirectory = process.env.MUDAE_DATA_DIR
const dataDirectory = configuredDataDirectory || path.join(legacyDataDirectory, 'instances', os.hostname().toLowerCase())
const catalogFile = process.env.MUDAE_CATALOG_FILE || (
  configuredDataDirectory
    ? path.join(dataDirectory, 'catalog.json')
    : path.join(legacyDataDirectory, 'catalog.json')
)
const migrateLegacyState = !configuredDataDirectory
const groupLocks = new Map()
const groupLockOwners = new Map()
const groupLockContext = new AsyncLocalStorage()
const MUDAE_GROUP_LOCK_MAX_MS = 60 * 1000
const MUDAE_GROUP_LOCK_WARN_MS = 10 * 1000
const addCharacterCooldowns = new Map()
const imageSearchCooldowns = new Map()
const getImageCooldownMs = state => state.imageCooldownMs ?? MUDAE_CONFIG.IMAGE_SEARCH_COOLDOWN
const imageCooldownKey = (state, jid) => `${state.groupId}:${jid}`
const pendingSearchedCharacterImports = new Map()
const stateCache = new Map()
const stateLoads = new Map()
let catalogLock = Promise.resolve()
let catalogCache = null
let catalogFileSignature = null
let catalogLoad = null
const DEFAULT_CHARACTER_CREATOR = '5493513117202@s.whatsapp.net'
const reactionListenerSymbol = Symbol.for('joa-king.mudae.reaction-listener')
const guessGameTimers = new Map()
const dragonBallSetTimers = new Map()
const playerInactivityTimers = new Map()
const PLAYER_INACTIVITY_FIRST_RELEASE = 24 * 60 * 60 * 1000
const PLAYER_INACTIVITY_REPEAT_RELEASE = 12 * 60 * 60 * 1000
const imageSearchSessions = new Map()
const localMediaCache = new Map()
const LOCAL_MEDIA_CACHE_LIMIT = 16 * 1024 * 1024
let localMediaCacheSize = 0

export const normalizeMudaeIdentity = (value) => String(value || '')
  .normalize('NFD')
  .replace(/\p{Diacritic}/gu, '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('es')
export const normalizeMudaeLabel = (value) => String(value || '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase('es')
  .replace(/(^|\s)(\p{L})/gu, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase('es')}`)
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const isGroupJid = (jid) => typeof jid === 'string' && jid.endsWith('@g.us')
const getStateFile = (groupId) => path.join(dataDirectory, `group-${crypto.createHash('sha256').update(groupId).digest('hex')}.json`)
const getLegacyStateFile = (groupId) => path.join(legacyDataDirectory, path.basename(getStateFile(groupId)))
const defaultState = (groupId) => ({
  groupId,
  enabled: false,
  albums: [],
  characters: [],
  pendingCharacterSuggestions: [],
  pendingAlbumSuggestions: [],
  resetMessage: '',
  users: {},
  rollCounts: {},
  rollCooldowns: {},
  nextRollPenalties: {},
  luckyBoxCooldowns: {},
  claimCounts: {},
  claimCooldowns: {},
  claimPenalties: {},
  claimantAliases: {},
  tradeCooldowns: {},
  voteCooldowns: {},
  pendingVotes: {},
  guessVoteCredits: {},
  acceptedCharacterAdds: {},
  acceptedImageAdds: {},
  bonusClaimCredits: {},
  cajamClaimProgress: {},
  bonusLuckyBoxes: {},
  wallets: {},
  protectedMascots: {},
  claimPurchaseCooldowns: {},
  bonusRollCredits: {},
  bonusRollExpirations: {},
  contributionRollCredits: {},
  contributionImageProgress: {},
  excludedAlbumsByUser: {},
  extraRollCapacity: {},
  spellHolders: {},
  spellRollWeights: {},
  spellClaimCredits: {},
  stolenClaimCredits: {},
  rwCurses: {},
  rwPenalties: {},
  giftRollProbability: MUDAE_CONFIG.GIFT_ROLL_PROBABILITY,
  giftRollWeights: {},
  marketplace: {},
  diamondEnergy: {},
  mutedRw: {},
  currency: { name: 'diamantes', emoji: '💎' },
  enabledAt: null,
  lastRollAt: 0,
  activeRolls: [],
  dragonBallSet: null,
  dragonBallVotes: {},
  dragonBallExpiryNotice: null,
  playerInactivityDelayMs: PLAYER_INACTIVITY_FIRST_RELEASE,
  playerActivityAt: {},
  playerInactivityNextAt: {},
  playerInactivityFirstReleasePending: {},
  pendingTrade: null,
  guessGame: null,
  createdAt: Date.now(),
  updatedAt: Date.now(),
})
const defaultCatalog = () => ({
  version: 1,
  albums: [],
  characters: [],
  pendingImageCharacters: [],
  deletedCharacterIds: [],
  deletedAlbumIdentities: [],
  createdAt: Date.now(),
  updatedAt: Date.now(),
})

const withCatalogLock = async (operation) => {
  const previous = catalogLock
  let release
  catalogLock = new Promise((resolve) => { release = resolve })
  await previous.catch(() => {})
  try {
    return await operation()
  } finally {
    release()
  }
}

const normalizeCatalogCharacter = (character) => {
  const name = normalizeMudaeLabel(character?.name || character?.nombre)
  const album = normalizeMudaeLabel(character?.album)
  const imageUrl = String(character?.imageUrl || character?.imagen || '').trim()
  const cloudinaryPublicId = String(character?.cloudinaryPublicId || '').trim()
  const localMediaPath = String(character?.localMediaPath || '').trim()
  const mediaType = character?.mediaType === 'video' || character?.isGift ? 'video' : 'image'
  const createdAt = Number(character?.createdAt || 0)
  const addedAt = Number(character?.addedAt || character?.createdAt || 0)
  return {
    id: String(character?.id || crypto.randomUUID()),
    name,
    album,
    value: Number(character?.value || MUDAE_CONFIG.DEFAULT_CHARACTER_VALUE),
    imageUrl,
    cloudinaryPublicId,
    ...(localMediaPath ? { localMediaPath } : {}),
    mediaType,
    isGift: mediaType === 'video',
    ...(Number.isFinite(createdAt) && createdAt > 0 ? { createdAt } : {}),
    ...(Number.isFinite(addedAt) && addedAt > 0 ? { addedAt } : {}),
    ...(normalizeJid(character?.addedBy || character?.suggestedBy)
      ? { addedBy: normalizeJid(character.addedBy || character.suggestedBy) }
      : {}),
    ...(normalizeJid(character?.imageAddedBy)
      ? { imageAddedBy: normalizeJid(character.imageAddedBy) }
      : {}),
  }
}

export const normalizeUnparenthesizedName = (value) => normalizeMudaeIdentity(
  formatExternalCharacterName(String(value || '').replace(/\s*\([^)]*\)/g, ''))
)

const findCatalogCharacterIndex = (catalog, character) => {
  const identity = makeCharacterIdentity(character?.album, character?.name || character?.nombre)
  return catalog.characters.findIndex((item) => makeCharacterIdentity(item.album, item.name) === identity)
}

const loadCatalog = async () => {
  let fileSignature
  try {
    const stat = await fs.stat(catalogFile)
    fileSignature = `${stat.mtimeMs}:${stat.size}`
  } catch (error) {
    if (error?.code !== 'ENOENT') throw new Error(`No se pudo revisar el catálogo global de Mudae: ${error.message}`)
    fileSignature = null
  }
  if (catalogCache && fileSignature === catalogFileSignature) return catalogCache
  if (catalogLoad) return catalogLoad
  catalogCache = null
  catalogLoad = (async () => {
    let catalog
    try {
      catalog = JSON.parse(await fs.readFile(catalogFile, 'utf8'))
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new Error(`No se pudo leer el catálogo global de Mudae: ${error.message}`)
      catalog = defaultCatalog()
    }
    catalog = { ...defaultCatalog(), ...catalog }
    if (!Array.isArray(catalog.albums) || !Array.isArray(catalog.characters)) {
      throw new Error('El catálogo global de Mudae no tiene una estructura válida.')
    }

    let migrated = false
    if (!Array.isArray(catalog.deletedCharacterIds)) {
      catalog.deletedCharacterIds = []
      migrated = true
    }
    if (!Array.isArray(catalog.deletedAlbumIdentities)) {
      catalog.deletedAlbumIdentities = []
      migrated = true
    }
    if (!Array.isArray(catalog.pendingImageCharacters)) {
      catalog.pendingImageCharacters = []
      migrated = true
    }
    const deletedCharacterIds = [...new Set(catalog.deletedCharacterIds.map((id) => String(id || '').trim()).filter(Boolean))]
    if (JSON.stringify(deletedCharacterIds) !== JSON.stringify(catalog.deletedCharacterIds)) migrated = true
    catalog.deletedCharacterIds = deletedCharacterIds
    const deletedAlbumIdentities = [...new Set(catalog.deletedAlbumIdentities
      .map((album) => normalizeMudaeIdentity(album))
      .filter(Boolean))]
    if (JSON.stringify(deletedAlbumIdentities) !== JSON.stringify(catalog.deletedAlbumIdentities)) migrated = true
    catalog.deletedAlbumIdentities = deletedAlbumIdentities
    const albums = []
    for (const album of catalog.albums) {
      const normalized = normalizeMudaeLabel(album)
      if (!normalized) {
        migrated = true
        continue
      }
      if (deletedAlbumIdentities.includes(normalizeMudaeIdentity(normalized)) &&
        normalizeMudaeIdentity(normalized) !== normalizeMudaeIdentity(dragonBallCharacters[0].album)) {
        migrated = true
        continue
      }
      if (!albums.some((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(normalized))) {
        albums.push(normalized)
      } else {
        migrated = true
      }
      if (normalized !== album) migrated = true
    }

    const characters = []
    const characterIds = new Set()
    for (const character of catalog.characters) {
      const normalized = normalizeCatalogCharacter(character)
      if (!normalized.name || !normalized.album || (!normalized.imageUrl && !normalized.localMediaPath && !dragonBallIdSet.has(normalized.id))) {
        migrated = true
        continue
      }
      if (characterIds.has(normalized.id)) {
        migrated = true
        continue
      }
      characterIds.add(normalized.id)
      if (!albums.some((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(normalized.album)) &&
        !deletedAlbumIdentities.includes(normalizeMudaeIdentity(normalized.album))) {
        albums.push(normalized.album)
        migrated = true
      }
      if (!characters.some((item) => makeCharacterIdentity(item.album, item.name) === makeCharacterIdentity(normalized.album, normalized.name))) {
        characters.push(normalized)
      } else {
        migrated = true
      }
      if (JSON.stringify(normalized) !== JSON.stringify(character)) migrated = true
    }

    catalog.albums = albums
    catalog.characters = characters
    for (const sphere of dragonBallCharacters) {
      const identity = makeCharacterIdentity(sphere.album, sphere.name)
      const existing = catalog.characters.find((character) => character.id === sphere.id)
      const duplicate = catalog.characters.find((character) =>
        character.id !== sphere.id && makeCharacterIdentity(character.album, character.name) === identity
      )
      if (duplicate) throw new Error(`El catálogo de Mudae ya tiene otro personaje llamado "${sphere.name}" en "${sphere.album}".`)
      if (existing && makeCharacterIdentity(existing.album, existing.name) !== identity) {
        throw new Error(`El ID ${sphere.id} ya pertenece a otro personaje del catálogo de Mudae.`)
      }
      if (!existing) {
        catalog.characters.push(normalizeCatalogCharacter({ ...sphere, imageUrl: '' }))
        migrated = true
      }
      if (!catalog.albums.some((album) => normalizeMudaeIdentity(album) === normalizeMudaeIdentity(sphere.album))) {
        catalog.albums.push(normalizeMudaeLabel(sphere.album))
        migrated = true
      }
      if (catalog.deletedCharacterIds.includes(sphere.id)) {
        catalog.deletedCharacterIds = catalog.deletedCharacterIds.filter((id) => id !== sphere.id)
        migrated = true
      }
    }
    catalog.pendingImageCharacters = catalog.pendingImageCharacters
      .map((character) => ({
        id: String(character?.id || crypto.randomUUID()),
        name: normalizeMudaeLabel(character?.name || character?.nombre),
        album: normalizeMudaeLabel(character?.album || character?.serie),
        value: Number(character?.value || MUDAE_CONFIG.DEFAULT_CHARACTER_VALUE),
      }))
      .filter((character) => character.name && character.album && !characters.some((item) =>
        normalizeUnparenthesizedName(item.name) === normalizeUnparenthesizedName(character.name)
      ))
    for (const character of catalog.pendingImageCharacters) {
      if (!albums.some((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(character.album)) &&
        !deletedAlbumIdentities.includes(normalizeMudaeIdentity(character.album))) {
        albums.push(character.album)
        migrated = true
      }
    }
    if (migrated) await saveCatalog(catalog)
    else {
      catalogCache = catalog
      const stat = await fs.stat(catalogFile).catch((error) => {
        if (error?.code === 'ENOENT') return null
        throw error
      })
      catalogFileSignature = stat ? `${stat.mtimeMs}:${stat.size}` : null
    }
    return catalog
  })()
  try {
    return await catalogLoad
  } finally {
    if (catalogLoad) catalogLoad = null
  }
}

const saveCatalog = async (catalog) => {
  await fs.mkdir(path.dirname(catalogFile), { recursive: true })
  catalog.updatedAt = Date.now()
  const temporaryFile = `${catalogFile}.${process.pid}.${crypto.randomUUID()}.tmp`
  try {
    await fs.writeFile(temporaryFile, `${JSON.stringify(catalog, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    await fs.rename(temporaryFile, catalogFile)
    catalogCache = catalog
    const stat = await fs.stat(catalogFile)
    catalogFileSignature = `${stat.mtimeMs}:${stat.size}`
  } catch (error) {
    await fs.unlink(temporaryFile).catch(() => {})
    catalogCache = null
    catalogFileSignature = null
    throw new Error(`No se pudo guardar el catálogo global de Mudae: ${error.message}`)
  }
}

const addCatalogAlbum = (catalog, album, { restore = false } = {}) => {
  const normalized = normalizeMudaeLabel(album)
  if (!normalized) return null
  const identity = normalizeMudaeIdentity(normalized)
  catalog.deletedAlbumIdentities = Array.isArray(catalog.deletedAlbumIdentities) ? catalog.deletedAlbumIdentities : []
  if (catalog.deletedAlbumIdentities.includes(identity)) {
    if (!restore) return null
    catalog.deletedAlbumIdentities = catalog.deletedAlbumIdentities.filter((item) => item !== identity)
  }
  const existing = catalog.albums.find((item) => normalizeMudaeIdentity(item) === identity)
  if (existing) return existing
  catalog.albums.push(normalized)
  return normalized
}

const upsertCatalogCharacter = (catalog, character) => {
  const normalized = normalizeCatalogCharacter(character)
  if (!normalized.name || !normalized.album || (!normalized.imageUrl && !normalized.localMediaPath && !dragonBallIdSet.has(normalized.id))) return { character: null, added: false }
  if (catalog.deletedAlbumIdentities?.includes(normalizeMudaeIdentity(normalized.album))) return { character: null, added: false }
  if (catalog.deletedCharacterIds.includes(normalized.id)) return { character: null, added: false }
  const existingById = catalog.characters.find((item) => item.id === normalized.id)
  if (existingById) return { character: existingById, added: false }
  addCatalogAlbum(catalog, normalized.album)
  const index = findCatalogCharacterIndex(catalog, normalized)
  if (index >= 0) return { character: catalog.characters[index], added: false }
  catalog.characters.push(normalized)
  return { character: normalized, added: true }
}

const syncStateWithCatalog = (state, catalog) => {
  let migrated = false
  const previousCharacters = Array.isArray(state.characters) ? state.characters : []
  const previousById = new Map(previousCharacters.map((character) => [character.id, character]))
  const nextCharacters = []

  const previousAlbums = Array.isArray(state.albums) ? state.albums : []
  const nextAlbums = [...catalog.albums]
  if (
    previousAlbums.length !== nextAlbums.length ||
    previousAlbums.some((album, index) => normalizeMudaeIdentity(album) !== normalizeMudaeIdentity(nextAlbums[index]))
  ) migrated = true
  state.albums = nextAlbums

  for (const catalogCharacter of catalog.characters) {
    const previous = previousById.get(catalogCharacter.id) ||
      previousCharacters.find((character) =>
        makeCharacterIdentity(character.album, character.name) === makeCharacterIdentity(catalogCharacter.album, catalogCharacter.name)
      )
    const next = {
      ...catalogCharacter,
        value: Number(catalogCharacter.value || MUDAE_CONFIG.DEFAULT_CHARACTER_VALUE),
      owner: previous?.owner ? normalizeJid(previous.owner) : null,
    }
    if (previous?.claimedAt) next.claimedAt = previous.claimedAt
    if (previous?.dragonBallClaimedBy) next.dragonBallClaimedBy = normalizeJid(previous.dragonBallClaimedBy)
    nextCharacters.push(next)
    if (!previous || JSON.stringify(previous) !== JSON.stringify(next)) migrated = true
  }

  if (previousCharacters.length !== nextCharacters.length) migrated = true
  state.characters = nextCharacters
  const validIds = new Set(nextCharacters.map((character) => character.id))
  for (const user of Object.values(state.users || {})) {
    if (!Array.isArray(user?.wishlist)) continue
    const nextWishlist = user.wishlist.filter((id) => validIds.has(id))
    if (nextWishlist.length !== user.wishlist.length) migrated = true
    user.wishlist = nextWishlist
  }
  const activeRolls = Array.isArray(state.activeRolls)
    ? state.activeRolls
    : state.activeRoll ? [state.activeRoll] : []
    const validRolls = activeRolls.filter((roll) => validIds.has(roll.characterId) || SPELL_BY_ID.has(roll.characterId))
  if (validRolls.length !== activeRolls.length || !Array.isArray(state.activeRolls) || state.activeRoll) {
    state.activeRolls = validRolls
    delete state.activeRoll
    migrated = true
  }
  return migrated
}

const withGroupLock = async (groupId, operation) => {
  const activeLock = groupLockContext.getStore()
  if (activeLock?.groupId === groupId) return operation()

  const previous = groupLocks.get(groupId) || Promise.resolve()
  const queuedAt = Date.now()
  const caller = new Error().stack?.split('\n')[2]?.trim() || 'origen desconocido'
  let release
  const current = new Promise((resolve) => { release = resolve })
  const tail = previous.catch(() => {}).then(() => current)
  groupLocks.set(groupId, tail)

  let lockReleased = false
  const releaseLock = () => {
    if (lockReleased) return
    lockReleased = true
    release()
    if (groupLocks.get(groupId) === tail) groupLocks.delete(groupId)
  }

  let queueWarning
  if (groupLockOwners.has(groupId)) {
    queueWarning = setTimeout(() => {
      const owner = groupLockOwners.get(groupId)
      if (owner) {
        console.warn(`[MUDAE] El comando ${caller} lleva ${Math.round((Date.now() - queuedAt) / 1000)} s esperando el bloqueo de ${groupId}; lo tiene ${owner.caller}.`)
      }
    }, MUDAE_GROUP_LOCK_WARN_MS)
    queueWarning.unref?.()
  }

  await previous.catch(() => {})
  if (queueWarning) clearTimeout(queueWarning)

  const context = { groupId, caller, expired: false }
  groupLockOwners.set(groupId, context)
  const watchdog = setTimeout(() => {
    context.expired = true
    stateCache.delete(groupId)
    if (groupLockOwners.get(groupId) === context) groupLockOwners.delete(groupId)
    console.error(`[MUDAE] El bloqueo de ${groupId} superó ${MUDAE_GROUP_LOCK_MAX_MS / 1000} s (${caller}). Se descartó su estado en memoria y se liberó la cola.`)
    releaseLock()
  }, MUDAE_GROUP_LOCK_MAX_MS)
  watchdog.unref?.()

  try {
    return await groupLockContext.run(context, operation)
  } finally {
    clearTimeout(watchdog)
    releaseLock()
    if (groupLockOwners.get(groupId) === context) groupLockOwners.delete(groupId)
  }
}

const loadState = async (groupId) => {
  const lockContext = groupLockContext.getStore()
  if (lockContext?.groupId === groupId && lockContext.expired) {
    throw new Error('La operacion de Mudae vencio y ya no puede leer ni modificar el estado del grupo.')
  }
  const cached = stateCache.get(groupId)
  if (cached) {
    const catalog = await loadCatalog()
    const catalogChanged = syncStateWithCatalog(cached, catalog)
    const wishlistChanged = removeDragonBallWishlistEntries(cached)
    if (catalogChanged || wishlistChanged) await saveState(cached)
    return cached
  }
  const pending = stateLoads.get(groupId)
  if (pending) return pending
  const loading = (async () => {
    let state
    let migrated = false
    try {
      state = JSON.parse(await fs.readFile(getStateFile(groupId), 'utf8'))
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new Error(`No se pudo leer el estado de Mudae: ${error.message}`)
      if (migrateLegacyState) {
        try {
          state = JSON.parse(await fs.readFile(getLegacyStateFile(groupId), 'utf8'))
          migrated = true
        } catch (legacyError) {
          if (legacyError?.code !== 'ENOENT') {
            throw new Error(`No se pudo migrar el estado anterior de Mudae: ${legacyError.message}`)
          }
        }
      }
      if (!state) state = defaultState(groupId)
    }
    if (!state || typeof state !== 'object' || state.groupId !== groupId) {
      throw new Error('El archivo de Mudae tiene un grupo inválido o está dañado.')
    }
    state = { ...defaultState(groupId), ...state }
    if (!state.dragonBallVotes || typeof state.dragonBallVotes !== 'object' || Array.isArray(state.dragonBallVotes)) {
      state.dragonBallVotes = {}
      migrated = true
    }
    if (!Array.isArray(state.pendingCharacterSuggestions)) {
      state.pendingCharacterSuggestions = []
      migrated = true
    }
    if (!Array.isArray(state.pendingAlbumSuggestions)) {
      state.pendingAlbumSuggestions = []
      migrated = true
    }
    if (!Array.isArray(state.albums) || !Array.isArray(state.characters) || !state.users || typeof state.users !== 'object') {
      throw new Error('El archivo de Mudae no tiene una estructura válida.')
    }
    if (!Array.isArray(state.activeRolls) || (state.activeRoll && !state.activeRolls.length)) {
      state.activeRolls = state.activeRoll ? [state.activeRoll] : []
      delete state.activeRoll
      migrated = true
    }
    state.activeRolls = state.activeRolls
      .filter((roll) => roll && typeof roll.messageId === 'string' && typeof roll.characterId === 'string' && Number.isFinite(Number(roll.expiresAt)))
      .map((roll) => ({ ...roll, expiresAt: Number(roll.expiresAt) }))
    for (const key of [
      'rollCounts',
      'rollCooldowns',
      'nextRollPenalties',
      'claimCounts',
      'claimCooldowns',
      'claimPenalties',
      'tradeCooldowns',
      'voteCooldowns',
      'pendingVotes',
      'acceptedCharacterAdds',
      'acceptedImageAdds',
      'bonusClaimCredits',
      'cajamClaimProgress',
      'bonusLuckyBoxes',
      'claimantAliases',
      'wallets',
      'protectedMascots',
      'claimPurchaseCooldowns',
      'bonusRollCredits',
      'bonusRollExpirations',
      'contributionRollCredits',
      'contributionImageProgress',
      'excludedAlbumsByUser',
      'luckyBoxCooldowns',
      'extraRollCapacity',
      'spellHolders',
      'spellRollWeights',
      'spellClaimCredits',
      'stolenClaimCredits',
      'rwCurses',
      'rwPenalties',
      'giftRollWeights',
      'marketplace',
      'diamondEnergy',
      'mutedRw',
      'playerActivityAt',
      'playerInactivityNextAt',
      'playerInactivityFirstReleasePending',
    ]) {
      if (!state[key] || typeof state[key] !== 'object' || Array.isArray(state[key])) {
        state[key] = {}
        migrated = true
      }
    }
    const inactivityDelay = Number(state.playerInactivityDelayMs)
    if (!Number.isSafeInteger(inactivityDelay) || inactivityDelay < 60 * 1000 || inactivityDelay > 365 * 24 * 60 * 60 * 1000) {
      state.playerInactivityDelayMs = PLAYER_INACTIVITY_FIRST_RELEASE
      migrated = true
    }
    if (!Number.isFinite(Number(state.giftRollProbability))) {
      state.giftRollProbability = MUDAE_CONFIG.GIFT_ROLL_PROBABILITY
      migrated = true
    }
    state.giftRollProbability = Math.min(MUDAE_CONFIG.GIFT_ROLL_PROBABILITY_MAX, Math.max(0, Number(state.giftRollProbability)))
    if (!Number.isFinite(Number(state.dragonBallRollProbability))) {
      state.dragonBallRollProbability = MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY
      migrated = true
    }
    state.dragonBallRollProbability = Math.min(MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY_MAX, Math.max(0, Number(state.dragonBallRollProbability)))
    state.currency = {
      name: String(state.currency?.name || 'diamantes').trim().slice(0, 24) || 'diamantes',
      emoji: String(state.currency?.emoji || '💎').trim().slice(0, 32) || '💎',
    }
    state.enabledAt = Number.isFinite(Number(state.enabledAt)) && Number(state.enabledAt) > 0
      ? Number(state.enabledAt)
      : null
    state.lastRollAt = Number(state.lastRollAt || 0)
    state.albums = state.albums.map((album) => {
      const normalized = normalizeMudaeLabel(album)
      if (normalized !== album) migrated = true
      return normalized
    })
    state.characters = state.characters.map((character) => {
      const album = normalizeMudaeLabel(character.album)
      const name = normalizeMudaeLabel(character.name)
      const normalizedCharacter = { ...character, album, name }
      if (normalizedCharacter.owner) normalizedCharacter.owner = normalizeJid(normalizedCharacter.owner)
      if (album !== character.album || name !== character.name || Object.hasOwn(character, 'variant')) migrated = true
      delete normalizedCharacter.variant
      return normalizedCharacter
    })
    for (const [jid, user] of Object.entries(state.users)) {
      if (!user || typeof user !== 'object') continue
      const previous = Array.isArray(user.mascots) ? user.mascots : []
      const candidates = [...previous]
      if (user.mascotCharacterId) candidates.push({ characterId: user.mascotCharacterId, emoji: user.mascotEmoji || '🐾' })
      const seenMascots = new Set()
      const mascots = candidates.filter((mascot) => {
        const characterId = String(mascot?.characterId || mascot?.id || '')
        const character = state.characters.find((item) => item.id === characterId && normalizeJid(item.owner) === normalizeJid(jid))
        if (!character || seenMascots.has(characterId)) return false
        seenMascots.add(characterId)
        return true
      }).map((mascot) => ({
        characterId: String(mascot.characterId || mascot.id),
        emoji: String(mascot.emoji || '🐾'),
      }))
      if (JSON.stringify(previous) !== JSON.stringify(mascots) || Object.hasOwn(user, 'mascotCharacterId') || Object.hasOwn(user, 'mascotEmoji')) migrated = true
      user.mascots = mascots
      delete user.mascotCharacterId
      delete user.mascotEmoji
    }
    const catalog = await withCatalogLock(async () => {
      const currentCatalog = await loadCatalog()
      let catalogMigrated = false
      for (const album of state.albums) {
        const before = currentCatalog.albums.length
        addCatalogAlbum(currentCatalog, album)
        if (currentCatalog.albums.length !== before) catalogMigrated = true
      }
      for (const character of state.characters) {
        const result = upsertCatalogCharacter(currentCatalog, character)
        if (result.added) catalogMigrated = true
      }
      if (catalogMigrated) await saveCatalog(currentCatalog)
      return currentCatalog
    })
    if (syncStateWithCatalog(state, catalog)) migrated = true
    if (removeDragonBallWishlistEntries(state)) migrated = true
    if (migrated) await saveState(state)
    else stateCache.set(groupId, state)
    return state
  })()
  stateLoads.set(groupId, loading)
  try {
    return await loading
  } finally {
    if (stateLoads.get(groupId) === loading) stateLoads.delete(groupId)
  }
}

export const getMudaeProfileStats = async (groupId, userId) => {
  let characters = stateCache.get(groupId)?.characters
  if (!characters) {
    let serializedState
    try {
      serializedState = await fs.readFile(getStateFile(groupId), 'utf8')
    } catch (error) {
      if (error?.code !== 'ENOENT') throw new Error(`No se pudo leer el estado de Mudae: ${error.message}`)
      if (!migrateLegacyState) return { count: 0, value: 0 }
      try {
        serializedState = await fs.readFile(getLegacyStateFile(groupId), 'utf8')
      } catch (legacyError) {
        if (legacyError?.code === 'ENOENT') return { count: 0, value: 0 }
        throw new Error(`No se pudo leer el estado anterior de Mudae: ${legacyError.message}`)
      }
    }

    let state
    try {
      state = JSON.parse(serializedState)
    } catch (error) {
      throw new Error(`El estado de Mudae está dañado: ${error.message}`)
    }
    if (!state || typeof state !== 'object' || state.groupId !== groupId || !Array.isArray(state.characters)) {
      throw new Error('El estado de Mudae tiene una estructura inválida.')
    }
    characters = state.characters
  }

  const normalizedUserId = normalizeJid(userId)
  let count = 0
  let value = 0
  for (const character of characters) {
    if (normalizeJid(character.owner) !== normalizedUserId) continue
    count += 1
    const characterValue = Number(character.value)
    if (Number.isFinite(characterValue)) value += characterValue
  }
  return { count, value }
}

const saveState = async (state) => {
  const lockContext = groupLockContext.getStore()
  if (lockContext?.groupId === state.groupId && lockContext.expired) {
    throw new Error('La operacion de Mudae supero el tiempo limite; se descartaron sus cambios para permitir que el grupo siga funcionando.')
  }
  for (const [jid, user] of Object.entries(state.users || {})) {
    if (!user || typeof user !== 'object') continue
    const owner = normalizeJid(jid)
    const ownedIds = new Set(state.characters
      .filter((character) => normalizeJid(character.owner) === owner)
      .map((character) => character.id))
    const seen = new Set()
    user.mascots = (Array.isArray(user.mascots) ? user.mascots : []).filter((mascot) => {
      const characterId = String(mascot?.characterId || '')
      if (!ownedIds.has(characterId) || seen.has(characterId)) return false
      seen.add(characterId)
      return true
    })
    delete user.mascotCharacterId
    delete user.mascotEmoji
  }
  await fs.mkdir(dataDirectory, { recursive: true })
  state.updatedAt = Date.now()
  const file = getStateFile(state.groupId)
  const temporaryFile = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`
  try {
    await fs.writeFile(temporaryFile, `${JSON.stringify(state, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
    await fs.rename(temporaryFile, file)
    stateCache.set(state.groupId, state)
  } catch (error) {
    await fs.unlink(temporaryFile).catch(() => {})
    stateCache.delete(state.groupId)
    throw new Error(`No se pudo guardar el estado de Mudae: ${error.message}`)
  }
}

const getDragonBallSetStatus = (state) => {
  const spheres = dragonBallCharacters.map((sphere) =>
    state.characters.find((character) => character.id === sphere.id)
  )
  const claimed = spheres.filter((sphere) => normalizeJid(sphere?.owner)).length
  return { spheres, claimed, missing: spheres.length - claimed, complete: spheres.length > 0 && claimed === spheres.length }
}

const pruneDragonBallVotes = (state, spheres) => {
  state.dragonBallVotes ||= {}
  const owners = new Set(spheres.map((sphere) => normalizeJid(sphere?.owner)).filter(Boolean))
  for (const [sphereId, vote] of Object.entries(state.dragonBallVotes)) {
    const sphere = spheres.find((item) => item?.id === sphereId)
    if (!sphere || !vote || normalizeJid(sphere.owner) !== normalizeJid(vote.voter) || !owners.has(normalizeJid(vote.target))) {
      delete state.dragonBallVotes[sphereId]
    }
  }
  return state.dragonBallVotes
}

const getDragonBallVoteTally = (votes) => Object.values(votes).reduce((tally, vote) => {
  const target = normalizeJid(vote?.target)
  if (target) tally[target] = (tally[target] || 0) + 1
  return tally
}, {})

const getDragonBallVoteThreshold = (spheres, targetJid) =>
  Math.max(1, 6 - spheres.filter((sphere) => normalizeJid(sphere?.owner) === normalizeJid(targetJid)).length)

const getMascotProtectionExpiry = (state, character) => Number(state?.protectedMascots?.[character?.id] || 0)
const isMascotProtected = (state, character, now = Date.now()) => getMascotProtectionExpiry(state, character) > now
const getUserMascots = (state, jid) => {
  const owner = normalizeJid(jid)
  const user = owner ? state.users?.[owner] : null
  return (Array.isArray(user?.mascots) ? user.mascots : []).flatMap((mascot) => {
    const character = state.characters.find((item) => item.id === mascot.characterId && normalizeJid(item.owner) === owner)
    return character ? [{ character, emoji: String(mascot.emoji || '🐾') }] : []
  })
}

const formatDragonBallRemaining = (milliseconds) => {
  const totalMinutes = Math.max(0, Math.ceil(milliseconds / (60 * 1000)))
  const days = Math.floor(totalMinutes / (24 * 60))
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60)
  const minutes = totalMinutes % 60
  return [
    days ? `${days} día${days === 1 ? '' : 's'}` : '',
    hours ? `${hours} hora${hours === 1 ? '' : 's'}` : '',
    minutes && !days ? `${minutes} min` : '',
  ].filter(Boolean).join(' y ') || 'menos de 1 min'
}

const scheduleDragonBallSetExpiry = (conn, groupId, expiresAt) => {
  const previous = dragonBallSetTimers.get(groupId)
  if (previous) clearTimeout(previous)
  if (!Number.isFinite(Number(expiresAt)) || !expiresAt) {
    dragonBallSetTimers.delete(groupId)
    return
  }
  const timer = setTimeout(() => {
    dragonBallSetTimers.delete(groupId)
    void expireDragonBallSet(conn, groupId).catch((error) => {
      console.error('[MUDAE] No se pudo liberar el set vencido de esferas:', error?.stack || error)
      scheduleDragonBallSetExpiry(conn, groupId, Date.now() + 60 * 1000)
    })
  }, Math.max(0, Number(expiresAt) - Date.now()))
  timer.unref?.()
  dragonBallSetTimers.set(groupId, timer)
}

const sendDragonBallExpiryNotice = async (conn, groupId) => {
  const state = await loadState(groupId)
  const notice = state.dragonBallExpiryNotice
  if (!notice) return false
  const socket = global.conn?.sendMessage ? global.conn : conn
  if (!socket?.sendMessage) throw new Error('No hay conexion de WhatsApp para avisar al grupo.')
  const mentions = [...new Set((notice.owners || []).map(normalizeJid).filter(Boolean))]
  const protectedText = notice.protectedNames?.length
    ? ` Las mascotas protegidas conservan estas esferas: ${notice.protectedNames.join(', ')}.`
    : ''
  await socket.sendMessage(groupId, {
    text: `SHENLONG: Pasaron 36 horas sin pedir un deseo. Las esferas sin proteccion quedaron libres para reclamarse.${protectedText}${mentions.length ? `\n\nDuenos anteriores: ${mentions.map((jid) => `@${jid.split('@')[0]}`).join(', ')}` : ''}`,
    ...(mentions.length ? { mentions } : {}),
  })
  await withGroupLock(groupId, async () => {
    const current = await loadState(groupId)
    if (Number(current.dragonBallExpiryNotice?.expiredAt) === Number(notice.expiredAt)) {
      current.dragonBallExpiryNotice = null
      await saveState(current)
    }
  })
  return true
}

const expireDragonBallSet = async (conn, groupId) => {
  let shouldNotify = false
  await withGroupLock(groupId, async () => {
    const state = await loadState(groupId)
    if (state.dragonBallExpiryNotice) {
      shouldNotify = true
      return
    }
    const expiry = Number(state.dragonBallSet?.expiresAt || 0)
    if (!expiry) return
    if (expiry > Date.now()) {
      scheduleDragonBallSetExpiry(conn, groupId, expiry)
      return
    }

    const { spheres, complete } = getDragonBallSetStatus(state)
    if (!complete) {
      state.dragonBallSet = null
      state.dragonBallVotes = {}
      await saveState(state)
      return
    }
    const owners = [...new Set(spheres.map((sphere) => normalizeJid(sphere?.owner)).filter(Boolean))]
    const protectedNames = []
    for (const sphere of spheres) {
      if (isMascotProtected(state, sphere)) {
        protectedNames.push(sphere.name)
        continue
      }
      sphere.owner = null
      delete sphere.claimedAt
      delete sphere.dragonBallClaimedBy
      delete state.marketplace[sphere.id]
    }
    state.activeRolls = state.activeRolls.filter((roll) => !dragonBallIdSet.has(roll.characterId))
    state.dragonBallSet = null
    state.dragonBallVotes = {}
    state.dragonBallExpiryNotice = { expiredAt: Date.now(), owners, protectedNames }
    await saveState(state)
    shouldNotify = true
  })

  if (shouldNotify) {
    try {
      await sendDragonBallExpiryNotice(conn, groupId)
    } catch (error) {
      console.error('[MUDAE] No se pudo enviar el aviso de vencimiento de las esferas:', error?.stack || error)
      scheduleDragonBallSetExpiry(conn, groupId, Date.now() + 60 * 1000)
    }
  }
}

const refreshDragonBallSetExpiry = async (conn, groupId, state = null) => {
  const current = state || await loadState(groupId)
  if (current.dragonBallExpiryNotice) {
    try {
      await sendDragonBallExpiryNotice(conn, groupId)
    } catch (error) {
      console.error('[MUDAE] El aviso de las esferas sigue pendiente:', error?.message || error)
      scheduleDragonBallSetExpiry(conn, groupId, Date.now() + 60 * 1000)
    }
  }
  const { complete } = getDragonBallSetStatus(current)
  if (!complete) {
    if (Object.keys(current.dragonBallVotes || {}).length) {
      current.dragonBallVotes = {}
      await saveState(current)
    }
    if (current.dragonBallSet) {
      current.dragonBallSet = null
      await saveState(current)
    }
    scheduleDragonBallSetExpiry(conn, groupId, 0)
    return
  }
  if (!Number.isFinite(Number(current.dragonBallSet?.expiresAt)) || !Number(current.dragonBallSet.expiresAt)) {
    const startedAt = Date.now()
    current.dragonBallSet = { startedAt, expiresAt: startedAt + DRAGON_BALL_SET_DURATION }
    await saveState(current)
  } else {
    const startedAt = Number(current.dragonBallSet.startedAt)
    if (Number.isFinite(startedAt) && startedAt > 0) {
      const updatedExpiry = Math.min(Number(current.dragonBallSet.expiresAt), startedAt + DRAGON_BALL_SET_DURATION)
      if (updatedExpiry !== Number(current.dragonBallSet.expiresAt)) {
        current.dragonBallSet.expiresAt = updatedExpiry
        await saveState(current)
      }
    }
  }
  const expiresAt = Number(current.dragonBallSet.expiresAt)
  if (expiresAt <= Date.now()) return expireDragonBallSet(conn, groupId)
  scheduleDragonBallSetExpiry(conn, groupId, expiresAt)
}

const getPlayerInactivityTimerKey = (groupId, userJid) => `${groupId}:${normalizeJid(userJid)}`

const parseInactivityTime = (value) => {
  const match = /^(\d{2,}):([0-5]\d)$/.exec(String(value || '').trim())
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  const milliseconds = (hours * 60 + minutes) * 60 * 1000
  return Number.isSafeInteger(milliseconds) && milliseconds >= 60 * 1000 && milliseconds <= 365 * 24 * 60 * 60 * 1000
    ? milliseconds
    : null
}

const formatInactivityTime = (milliseconds) => {
  const totalMinutes = Math.floor(Number(milliseconds) / (60 * 1000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`
}

const schedulePlayerInactivityRelease = (conn, groupId, userJid, expiresAt) => {
  const jid = normalizeJid(userJid)
  const timerKey = getPlayerInactivityTimerKey(groupId, jid)
  const previous = playerInactivityTimers.get(timerKey)
  if (previous) clearTimeout(previous)
  if (!Number.isFinite(Number(expiresAt)) || !Number(expiresAt) || !jid) {
    playerInactivityTimers.delete(timerKey)
    return
  }
  const timer = setTimeout(() => {
    playerInactivityTimers.delete(timerKey)
    void releaseInactivePlayerCharacter(conn, groupId, jid).catch((error) => {
      console.error('[MUDAE] No se pudo liberar un personaje por inactividad:', error?.stack || error)
      schedulePlayerInactivityRelease(conn, groupId, jid, Date.now() + 60 * 1000)
    })
  }, Math.max(0, Number(expiresAt) - Date.now()))
  timer.unref?.()
  playerInactivityTimers.set(timerKey, timer)
}

const markPlayerMudaeActivity = (state, userJid, at = Date.now()) => {
  const jid = normalizeJid(userJid)
  if (!jid) return 0
  state.playerActivityAt ||= {}
  state.playerInactivityNextAt ||= {}
  state.playerInactivityFirstReleasePending ||= {}
  state.playerActivityAt[jid] = at
  const ownsCharacters = state.characters.some((character) =>
    normalizeJid(character.owner) === jid && !dragonBallIdSet.has(character.id)
  )
  if (ownsCharacters) {
    state.playerInactivityFirstReleasePending[jid] = true
    state.playerInactivityNextAt[jid] = at + Number(state.playerInactivityDelayMs || PLAYER_INACTIVITY_FIRST_RELEASE)
    return state.playerInactivityNextAt[jid]
  }
  delete state.playerInactivityFirstReleasePending[jid]
  delete state.playerInactivityNextAt[jid]
  return 0
}

const releaseInactivePlayerCharacter = async (conn, groupId, userJid) => {
  let releasedCharacter = null
  let nextReleaseAt = 0
  await withGroupLock(groupId, async () => {
    const state = await loadState(groupId)
    const jid = normalizeJid(userJid)
    const dueAt = Number(state.playerInactivityNextAt?.[jid] || 0)
    if (!state.enabled || !dueAt) return
    if (dueAt > Date.now()) {
      nextReleaseAt = dueAt
      return
    }
    const ownedCharacters = state.characters.filter((character) =>
      normalizeJid(character.owner) === jid && !dragonBallIdSet.has(character.id)
    )
    if (!ownedCharacters.length) {
      delete state.playerInactivityNextAt[jid]
      delete state.playerInactivityFirstReleasePending[jid]
      await saveState(state)
      return
    }
    const releasableCharacters = ownedCharacters.filter((character) => !isMascotProtected(state, character))
    if (!releasableCharacters.length) {
      const protectionEnds = ownedCharacters
        .map((character) => getMascotProtectionExpiry(state, character))
        .filter((expiresAt) => expiresAt > Date.now())
      nextReleaseAt = protectionEnds.length
        ? Math.min(...protectionEnds)
        : Date.now() + PLAYER_INACTIVITY_REPEAT_RELEASE
      state.playerInactivityNextAt[jid] = nextReleaseAt
      await saveState(state)
      return
    }
    releasedCharacter = releasableCharacters[Math.floor(Math.random() * releasableCharacters.length)]
    releasedCharacter.owner = null
    delete releasedCharacter.claimedAt
    if (state.marketplace) delete state.marketplace[releasedCharacter.id]
    state.playerInactivityFirstReleasePending[jid] = false
    nextReleaseAt = Date.now() + PLAYER_INACTIVITY_REPEAT_RELEASE
    state.playerInactivityNextAt[jid] = nextReleaseAt
    await saveState(state)
  })

  if (releasedCharacter) {
    await conn.sendMessage(groupId, {
      text: `⏳ @${userJid.split('@')[0]}, se liberó *${releasedCharacter.name}* por inactividad. Si seguís sin usar Mudae, se liberará otro personaje cada 12 horas. Usá un comando de Mudae o reclamá un personaje para reiniciar el tiempo.`,
      mentions: [userJid],
    })
  }
  if (nextReleaseAt) schedulePlayerInactivityRelease(conn, groupId, userJid, nextReleaseAt)
}

const restorePlayerInactivityTimers = async (conn) => {
  try {
    const files = await fs.readdir(dataDirectory)
    for (const file of files.filter((name) => /^group-[a-f0-9]+\.json$/i.test(name))) {
      try {
        const state = JSON.parse(await fs.readFile(path.join(dataDirectory, file), 'utf8'))
        if (!isGroupJid(state?.groupId) || !Array.isArray(state.characters)) continue
        if (!state.playerActivityAt || typeof state.playerActivityAt !== 'object' || Array.isArray(state.playerActivityAt)) state.playerActivityAt = {}
        if (!state.playerInactivityNextAt || typeof state.playerInactivityNextAt !== 'object' || Array.isArray(state.playerInactivityNextAt)) state.playerInactivityNextAt = {}
        if (!state.playerInactivityFirstReleasePending || typeof state.playerInactivityFirstReleasePending !== 'object' || Array.isArray(state.playerInactivityFirstReleasePending)) state.playerInactivityFirstReleasePending = {}
        let changed = false
        const owners = new Set(state.characters
          .filter((character) => character.owner && !dragonBallIdSet.has(character.id))
          .map((character) => normalizeJid(character.owner)))
        for (const owner of owners) {
          if (!Number(state.playerInactivityNextAt[owner])) {
            const activityAt = Number(state.playerActivityAt[owner]) || Date.now()
            state.playerActivityAt[owner] = activityAt
            state.playerInactivityNextAt[owner] = activityAt + Number(state.playerInactivityDelayMs || PLAYER_INACTIVITY_FIRST_RELEASE)
            state.playerInactivityFirstReleasePending[owner] = true
            changed = true
          } else if (typeof state.playerInactivityFirstReleasePending[owner] !== 'boolean') {
            const activityAt = Number(state.playerActivityAt[owner]) || 0
            state.playerInactivityFirstReleasePending[owner] = Number(state.playerInactivityNextAt[owner]) <= activityAt + PLAYER_INACTIVITY_FIRST_RELEASE + 60 * 1000
            changed = true
          }
          if (state.enabled) schedulePlayerInactivityRelease(conn, state.groupId, owner, Number(state.playerInactivityNextAt[owner]))
        }
        if (changed) await saveState(state)
      } catch (error) {
        console.warn(`[MUDAE] No se pudo restaurar la inactividad de ${file}:`, error?.message || error)
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[MUDAE] No se pudieron restaurar los temporizadores de inactividad:', error?.stack || error)
  }
}

const restoreDragonBallSetTimers = async (conn) => {
  try {
    const files = await fs.readdir(dataDirectory)
    for (const file of files.filter((name) => /^group-[a-f0-9]+\.json$/i.test(name))) {
      try {
        const state = JSON.parse(await fs.readFile(path.join(dataDirectory, file), 'utf8'))
        if (isGroupJid(state?.groupId) && Array.isArray(state.characters)) {
          await refreshDragonBallSetExpiry(conn, state.groupId, state)
        }
      } catch (error) {
        console.warn(`[MUDAE] No se pudo restaurar el vencimiento de ${file}:`, error?.message || error)
      }
    }
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[MUDAE] No se pudieron restaurar los vencimientos de esferas:', error?.stack || error)
  }
}

export const applyMudaeWalletChanges = async (groupId, changes) => withGroupLock(groupId, async () => {
  const state = await loadState(groupId)
  state.wallets = state.wallets || {}
  const deltas = new Map()
  const requirements = new Map()
  for (const change of changes || []) {
    const jid = normalizeJid(change?.jid)
    const delta = Number(change?.delta)
    const required = Number(change?.required || 0)
    if (!jid || !Number.isSafeInteger(delta) || !Number.isSafeInteger(required) || required < 0) {
      throw new Error('La operación de moneda Mudae no es válida.')
    }
    const combinedDelta = (deltas.get(jid) || 0) + delta
    if (!Number.isSafeInteger(combinedDelta)) throw new Error('La cantidad de moneda Mudae excede el límite permitido.')
    deltas.set(jid, combinedDelta)
    requirements.set(jid, (requirements.get(jid) || 0) + required)
  }

  for (const [jid, delta] of deltas) {
    const balance = Number(state.wallets[jid] || 0)
    const required = Math.max(requirements.get(jid) || 0, -delta)
    const nextBalance = balance + delta
    if (balance < required) {
      return { ok: false, jid, balance, currency: { ...state.currency } }
    }
    if (!Number.isSafeInteger(nextBalance) || nextBalance < 0) throw new Error('El saldo Mudae resultante no es válido.')
  }
  for (const [jid, delta] of deltas) {
    state.wallets[jid] = Number(state.wallets[jid] || 0) + delta
  }
  await saveState(state)
  return {
    ok: true,
    currency: { ...state.currency },
    balances: Object.fromEntries([...deltas.keys()].map((jid) => [jid, Number(state.wallets[jid] || 0)])),
  }
})

export const getMudaeWalletInfo = async (groupId, userJid) => withGroupLock(groupId, async () => {
  const state = await loadState(groupId)
  const jid = normalizeJid(userJid)
  return {
    balance: Number(state.wallets?.[jid] || 0),
    currency: { ...state.currency },
  }
})

const formatMoney = (value) => `$${Number(value || 0).toLocaleString('es-AR')}`
const getWishlistUpgradePrice = (slots) => {
  const index = Math.max(0, Math.floor((Number(slots) - MUDAE_CONFIG.WISHLIST_LIMIT) / 2))
  const prices = MUDAE_CONFIG.KIOSK_PRICES.wishlistUpgrade
  return prices[Math.min(index, prices.length - 1)]
}
const getDiamondEnergy = (state, userJid, tier, now = Date.now()) => {
  const config = MUDAE_CONFIG.DIAMOND_ENERGY[tier]
  if (!config) return null
  state.diamondEnergy = state.diamondEnergy || {}
  const userEnergy = state.diamondEnergy[userJid] = state.diamondEnergy[userJid] || {}
  let energy = userEnergy[tier]
  let changed = false
  if (!energy || typeof energy !== 'object') {
    energy = userEnergy[tier] = { charges: config.capacity, lastUpdated: now }
    changed = true
  }
  energy.charges = Math.max(0, Math.min(config.capacity, Number(energy.charges ?? config.capacity)))
  energy.lastUpdated = Math.max(0, Number(energy.lastUpdated || now))
  if (energy.charges >= config.capacity) {
    energy.charges = config.capacity
    if (energy.lastUpdated !== now) {
      energy.lastUpdated = now
      changed = true
    }
  } else {
    const recovered = Math.floor(Math.max(0, now - energy.lastUpdated) / config.rechargeMs)
    if (recovered > 0) {
      energy.charges = Math.min(config.capacity, energy.charges + recovered)
      energy.lastUpdated += recovered * config.rechargeMs
      if (energy.charges >= config.capacity) energy.lastUpdated = now
      changed = true
    }
  }
  return {
    config,
    energy,
    changed,
    nextRechargeAt: energy.charges < config.capacity ? energy.lastUpdated + config.rechargeMs : 0,
  }
}

const formatEnergyWait = (milliseconds) => {
  const totalMinutes = Math.max(1, Math.ceil(milliseconds / 60000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (!hours) return `${minutes}m`
  return `${hours}h${minutes ? ` ${minutes}m` : ''}`
}

const formatDiamondEnergy = (state, userJid, now = Date.now()) => Object.entries(MUDAE_CONFIG.DIAMOND_ENERGY)
  .map(([tier, config]) => {
    const status = getDiamondEnergy(state, userJid, tier, now)
    const recharge = status.energy.charges < config.capacity
      ? ` (+1 en ${formatEnergyWait(status.nextRechargeAt - now)})`
      : ''
    return `${config.emoji} ${status.energy.charges}/${config.capacity}${recharge}`
  }).join(' · ')

export const makeCharacterIdentity = (album, name) => [album, name].map(normalizeMudaeIdentity).join('\u0000')
const makePendingImageCharacterId = (album, name) =>
  `pending-${crypto.createHash('sha256').update(makeCharacterIdentity(album, name)).digest('hex').slice(0, 32)}`
const getAlbumInitials = (album) => {
  const words = String(album || '').match(/[\p{L}\p{N}]+/gu) || []
  return words.length > 1
    ? words.map((word) => Array.from(word)[0]).join('').toLocaleUpperCase('es')
    : `(${Array.from(words[0] || String(album || '')).slice(0, 2).join('').toLocaleUpperCase('es')})`
}
const getRollWeight = (rank) => rank === 0
  ? MUDAE_CONFIG.ROLL_WEIGHT_TOP_1
  : rank < 10
    ? MUDAE_CONFIG.ROLL_WEIGHT_TOP_10
    : rank < 30
      ? MUDAE_CONFIG.ROLL_WEIGHT_TOP_30
        : rank < 100
          ? MUDAE_CONFIG.ROLL_WEIGHT_TOP_100
          : rank < 200
            ? MUDAE_CONFIG.ROLL_WEIGHT_TOP_200
            : 1
const getSpellRollWeight = (state, spell) => {
  const weight = Number(state.spellRollWeights?.[spell.id])
  return Number.isFinite(weight)
    ? Math.min(MUDAE_CONFIG.SPELL_ROLL_WEIGHT_MAX, Math.max(MUDAE_CONFIG.SPELL_ROLL_WEIGHT_MIN, weight))
    : MUDAE_CONFIG.SPELL_ROLL_WEIGHT_MULTIPLIER
}
const getRollDuration = (state) => {
  const characters = Array.isArray(state.characters) ? state.characters : []
  const freeCount = characters.filter((character) => !normalizeJid(character.owner)).length
  const freeRatio = characters.length ? freeCount / characters.length : 1
  return freeRatio <= MUDAE_CONFIG.CLAIM_DURATION_LOW_POOL_THRESHOLD
    ? MUDAE_CONFIG.CLAIM_DURATION_LOW_POOL
    : MUDAE_CONFIG.CLAIM_DURATION
}
export const getGiftRollProbability = (giftCount, state = null) =>
  Number(giftCount) > 0
    ? Math.min(MUDAE_CONFIG.GIFT_ROLL_PROBABILITY_MAX, Math.max(0, Number(state?.giftRollProbability ?? MUDAE_CONFIG.GIFT_ROLL_PROBABILITY)))
    : 0
const getGiftRollWeight = (state, gift) => {
  const weight = Number(state.giftRollWeights?.[gift.id])
  return Number.isFinite(weight) ? Math.max(0.1, Math.min(10, weight)) : 1
}
const findCharacter = (state, query) => {
  const parts = String(query || '').split('+').map((part) => part.trim())
  const normalized = normalizeMudaeIdentity(query)
  if (!normalized) return { character: null, matches: [] }
  const exactMatches = parts.length === 2 && parts.every(Boolean)
    ? state.characters.filter((character) =>
      makeCharacterIdentity(character.album, character.name) === makeCharacterIdentity(...parts)
    )
    : state.characters.filter((character) => normalizeMudaeIdentity(character.name) === normalized)
  if (exactMatches.length) {
    return { character: exactMatches.length === 1 ? exactMatches[0] : null, matches: exactMatches }
  }
  if (parts.length !== 1) return { character: null, matches: [] }
  const partialMatches = state.characters.filter((character) =>
    normalizeMudaeIdentity(character.name).includes(normalized)
  )
  return partialMatches.length === 1
    ? { character: partialMatches[0], matches: partialMatches }
    : { character: null, matches: [] }
}

const findPendingCharacterSuggestions = (state, query) => {
  const parts = String(query || '').split('+').map((part) => part.trim())
  const normalized = normalizeMudaeIdentity(query)
  if (!normalized) return []
  const suggestions = Array.isArray(state.pendingCharacterSuggestions) ? state.pendingCharacterSuggestions : []
  if (parts.length === 2 && parts.every(Boolean)) {
    return suggestions.filter((item) => makeCharacterIdentity(item.album, item.name) === makeCharacterIdentity(...parts))
  }
  const exact = suggestions.filter((item) => normalizeMudaeIdentity(item.name) === normalized)
  if (exact.length) return exact
  return suggestions.filter((item) => normalizeMudaeIdentity(item.name).includes(normalized))
}

const findPendingAlbumSuggestions = (state, query) => {
  const normalized = normalizeMudaeIdentity(query)
  if (!normalized) return []
  const suggestions = Array.isArray(state.pendingAlbumSuggestions) ? state.pendingAlbumSuggestions : []
  const exact = suggestions.filter((item) => normalizeMudaeIdentity(item.name) === normalized)
  return exact.length ? exact : suggestions.filter((item) => normalizeMudaeIdentity(item.name).includes(normalized))
}

const updateCatalogCharacterValue = async (state, characterId, amount) => withCatalogLock(async () => {
  const catalog = await loadCatalog()
  const catalogCharacter = catalog.characters.find((character) => character.id === characterId)
  if (!catalogCharacter) throw new Error('El personaje ya no existe en el catálogo global.')
  catalogCharacter.value = Number(catalogCharacter.value || 0) + amount
  await saveCatalog(catalog)
  syncStateWithCatalog(state, catalog)
  return state.characters.find((character) => character.id === characterId)
})

const updateCatalogCharacterValues = async (state, characterIds, amount) => withCatalogLock(async () => {
  const ids = new Set(characterIds)
  const catalog = await loadCatalog()
  const updated = []
  for (const character of catalog.characters) {
    if (!ids.has(character.id)) continue
    character.value = Number(character.value || 0) + amount
    updated.push(character)
  }
  if (updated.length !== ids.size) throw new Error('Uno o mas personajes ya no existen en el catalogo global.')
  await saveCatalog(catalog)
  syncStateWithCatalog(state, catalog)
  return updated.map((character) => state.characters.find((item) => item.id === character.id)).filter(Boolean)
})

const adjustInventoryValue = async (state, jid, amount, chooseHighest) => {
  const owned = state.characters.filter((character) => normalizeJid(character.owner) === jid)
  if (!owned.length) return null
  owned.sort((left, right) => {
    const valueDifference = Number(left.value || 0) - Number(right.value || 0)
    if (valueDifference) return chooseHighest ? -valueDifference : valueDifference
    return left.name.localeCompare(right.name, 'es')
  })
  return updateCatalogCharacterValue(state, owned[0].id, amount)
}

export const getCloudinaryCredentials = () => {
  const cloudinaryUrl = process.env.CLOUDINARY_URL?.trim()
  const environmentCredentials = {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME?.trim(),
    apiKey: process.env.CLOUDINARY_API_KEY?.trim(),
    apiSecret: process.env.CLOUDINARY_API_SECRET?.trim(),
  }
  let urlCredentials = {}
  if (cloudinaryUrl) {
    let parsed
    try {
      parsed = new URL(cloudinaryUrl)
    } catch {
      throw new Error('CLOUDINARY_URL no tiene un formato válido.')
    }
    if (parsed.protocol !== 'cloudinary:' || !parsed.hostname || !parsed.username || !parsed.password) {
      throw new Error('CLOUDINARY_URL debe tener el formato cloudinary://api_key:api_secret@cloud_name.')
    }
    urlCredentials = {
      cloudName: parsed.hostname,
      apiKey: decodeURIComponent(parsed.username),
      apiSecret: decodeURIComponent(parsed.password),
    }
  }
  const hasCompleteEnvironmentCredentials = Object.values(environmentCredentials).every(Boolean)
  const credentials = hasCompleteEnvironmentCredentials ? environmentCredentials : urlCredentials
  if (!credentials.cloudName || !credentials.apiKey || !credentials.apiSecret) {
    throw new Error('Configura CLOUDINARY_URL o CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET para administrar imágenes.')
  }
  return credentials
}

const makeCloudinarySignature = (parameters, apiSecret) => {
  const signedParameters = Object.keys(parameters)
    .sort()
    .map((key) => `${key}=${parameters[key]}`)
    .join('&')
  return crypto.createHash('sha1').update(`${signedParameters}${apiSecret}`).digest('hex')
}

const makeMudaeCloudinaryPublicId = (source = '') => {
  const hash = crypto.createHash('sha256').update(String(source || crypto.randomUUID())).digest('hex').slice(0, 32)
  return `catalog/${hash}`
}

const localMediaFilename = (id, mediaType = 'image') => `${String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_')}.${mediaType === 'video' ? 'mp4' : 'webp'}`

const storeLocalMudaeMedia = async (id, buffer, mediaType = 'image', alreadyWebp = false) => {
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('No hay contenido para guardar la imagen local de Mudae.')
  await fs.mkdir(localImageDirectory, { recursive: true })
  const filename = localMediaFilename(id, mediaType)
  const destination = path.join(localImageDirectory, filename)
  const output = mediaType === 'video'
    ? buffer
    : alreadyWebp
      ? buffer
      : await sharp(buffer, { animated: false }).rotate().resize({ width: 1400, height: 1400, fit: 'inside', withoutEnlargement: true }).webp({ quality: 84, effort: 5 }).toBuffer()
  await fs.writeFile(destination, output)
  return `images/${filename}`
}

export const getCloudinaryLocalMediaPath = (publicId, mediaType = 'image') => {
  const safePublicId = String(publicId || '').split('/').map((part) => part.replace(/[^a-zA-Z0-9_-]/g, '_')).filter(Boolean).join('/')
  if (!safePublicId) return ''
  const extension = mediaType === 'video' ? 'mp4' : 'webp'
  return `images/cloudinary/${mediaType === 'video' ? 'video' : 'image'}/${safePublicId}.${extension}`
}

const getCharacterMedia = async (character) => {
  if (isSpellCard(character)) {
    const assetName = path.basename(String(character.image || ''))
    const assetDirectory = path.resolve(mudaePluginDirectory, 'mudae-spells')
    const filePath = path.resolve(assetDirectory, assetName)
    if (!/^[-a-z0-9]+\.svg$/i.test(assetName) || !filePath.startsWith(`${assetDirectory}${path.sep}`)) {
      throw new Error(`La ruta de imagen del hechizo ${character.name || character.id} no es válida.`)
    }
    const media = await fs.readFile(filePath)
    return path.extname(filePath).toLowerCase() === '.svg'
      ? sharp(media).webp({ quality: 84, effort: 5 }).toBuffer()
      : media
  }
  if (useLocalImages || dragonBallIdSet.has(String(character?.id || ''))) {
    const mediaType = character?.mediaType === 'video' || character?.isGift ? 'video' : 'image'
    const candidates = [isSpellCard(character) ? character.image : character?.localMediaPath, getCloudinaryLocalMediaPath(character?.cloudinaryPublicId, mediaType)].filter(Boolean)
    for (const candidate of [...new Set(candidates)]) {
      const relativePath = String(candidate).replace(/\\/g, '/')
      if (!relativePath.startsWith('images/')) throw new Error(`La ruta local de ${character.name || 'un personaje'} no es válida.`)
      const filePath = path.resolve(legacyDataDirectory, relativePath)
      if (!filePath.startsWith(`${path.resolve(localImageDirectory)}${path.sep}`)) throw new Error('La ruta local de una imagen de Mudae sale de su carpeta permitida.')
      try {
        const cached = localMediaCache.get(filePath)
        if (cached) {
          localMediaCache.delete(filePath)
          localMediaCache.set(filePath, cached)
          return cached
        }
        let media = await fs.readFile(filePath)
        if (path.extname(filePath).toLowerCase() === '.svg') media = await sharp(media).png().toBuffer()
        if (media.length <= LOCAL_MEDIA_CACHE_LIMIT) {
          while (localMediaCacheSize + media.length > LOCAL_MEDIA_CACHE_LIMIT) {
            const oldest = localMediaCache.keys().next().value
            if (!oldest) break
            localMediaCacheSize -= localMediaCache.get(oldest).length
            localMediaCache.delete(oldest)
          }
          localMediaCache.set(filePath, media)
          localMediaCacheSize += media.length
        }
        return media
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error
      }
    }
    if (character?.localMediaPath || character?.cloudinaryPublicId) {
      console.warn(`[MUDAE] Falta la copia local de ${character.name || character.cloudinaryPublicId}; se usará Cloudinary hasta sincronizar las imágenes.`)
    }
  }
  if (!character?.imageUrl) throw new Error(`El personaje ${character?.name || 'sin nombre'} no tiene una imagen disponible.`)
  return { url: getOptimizedCharacterImageUrl(character?.imageUrl || '') }
}

const removeLocalMudaeMedia = async (mediaPath) => {
  const relativePath = String(mediaPath || '').replace(/\\/g, '/')
  if (!relativePath.startsWith('images/')) return
  const filePath = path.resolve(legacyDataDirectory, relativePath)
  if (filePath.startsWith(`${path.resolve(localImageDirectory)}${path.sep}`)) await fs.unlink(filePath).catch(() => {})
}

const uploadCloudinaryMedia = async ({ file, mimeType, filename, publicId, mediaType = 'image' }) => {
  const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials()
  const timestamp = Math.floor(Date.now() / 1000)
  const folder = 'mudae'
  const resourceType = mediaType === 'video' ? 'video' : 'image'
  const parameters = { folder, public_id: publicId, timestamp }
  if (resourceType === 'image') parameters.format = 'webp'
  const signature = makeCloudinarySignature(parameters, apiSecret)
  const form = new FormData()
  if (Buffer.isBuffer(file)) {
    form.set('file', new Blob([file], { type: mimeType || (resourceType === 'video' ? 'video/mp4' : 'image/jpeg') }), filename || (resourceType === 'video' ? 'character-gif.mp4' : 'character-image'))
  } else {
    form.set('file', String(file || ''))
  }
  form.set('api_key', apiKey)
  form.set('timestamp', String(timestamp))
  form.set('folder', folder)
  if (resourceType === 'image') form.set('format', 'webp')
  form.set('public_id', publicId)
  form.set('signature', signature)
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/upload`, {
    method: 'POST',
    body: form,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !result.secure_url || !result.public_id) {
    const message = result.error?.message || `Cloudinary rechazó el medio (HTTP ${response.status}).`
    if (/invalid signature/i.test(message)) {
      throw new Error(`${message} Verificá que CLOUDINARY_URL o las tres variables CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET pertenezcan a la misma cuenta, y que el API secret siga vigente.`)
    }
    throw new Error(message)
  }
  return { imageUrl: result.secure_url, cloudinaryPublicId: result.public_id }
}

const uploadCharacterImage = async (buffer, mimeType) => {
  const id = crypto.randomUUID()
  const uploaded = await uploadCloudinaryMedia({ file: buffer, mimeType, filename: 'character-image.webp', publicId: makeMudaeCloudinaryPublicId() })
  return { ...uploaded, localMediaPath: await storeLocalMudaeMedia(id, buffer) }
}
const uploadCharacterGif = async (buffer, mimeType) => {
  const id = crypto.randomUUID()
  const uploaded = await uploadCloudinaryMedia({ file: buffer, mimeType: mimeType || 'video/mp4', filename: 'character-gif.mp4', publicId: makeMudaeCloudinaryPublicId(), mediaType: 'video' })
  return { ...uploaded, localMediaPath: await storeLocalMudaeMedia(id, buffer, 'video') }
}

export const getMudaeAdminCatalog = async () => {
  const catalog = await loadCatalog()
  return JSON.parse(JSON.stringify({ albums: catalog.albums, characters: catalog.characters }))
}

export const getMudaeAdminMedia = async (id) => {
  const catalog = await loadCatalog()
  const character = catalog.characters.find((item) => item.id === String(id))
  if (!character) throw new Error('No encontré ese personaje.')
  return { media: await getCharacterMedia(character), mediaType: character.mediaType || 'image' }
}

export const saveMudaeAdminAlbum = async (rawName) => withCatalogLock(async () => {
  const name = normalizeMudaeLabel(rawName)
  if (!name) throw new Error('Escribe un nombre para el álbum.')
  const catalog = await loadCatalog()
  const existing = catalog.albums.find((album) => normalizeMudaeIdentity(album) === normalizeMudaeIdentity(name))
  if (existing) return existing
  addCatalogAlbum(catalog, name, { restore: true })
  await saveCatalog(catalog)
  return name
})

export const renameMudaeAdminAlbum = async (rawCurrentName, rawNewName) => withCatalogLock(async () => {
  const currentName = normalizeMudaeLabel(rawCurrentName)
  const newName = normalizeMudaeLabel(rawNewName)
  if (!currentName || !newName) throw new Error('Elige el álbum y escribe el nuevo nombre.')
  const catalog = await loadCatalog()
  const index = catalog.albums.findIndex((album) => normalizeMudaeIdentity(album) === normalizeMudaeIdentity(currentName))
  if (index < 0) throw new Error('Ese álbum ya no existe. Recarga el panel e intenta de nuevo.')
  const previousName = catalog.albums[index]
  const existing = catalog.albums.find((album) => normalizeMudaeIdentity(album) === normalizeMudaeIdentity(newName))
  if (existing && normalizeMudaeIdentity(existing) !== normalizeMudaeIdentity(previousName)) {
    throw new Error(`Ya existe el álbum "${existing}".`)
  }
  catalog.albums[index] = newName
  for (const character of catalog.characters) {
    if (normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(previousName)) character.album = newName
  }
  for (const character of catalog.pendingImageCharacters) {
    if (normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(previousName)) character.album = newName
  }
  await saveCatalog(catalog)
  return { previousName, album: newName, count: catalog.characters.filter((character) => normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(newName)).length }
})

export const moveMudaeAdminCharacters = async (rawIds, rawAlbum) => withCatalogLock(async () => {
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).map((id) => String(id || '').trim()).filter(Boolean))]
  const name = normalizeMudaeLabel(rawAlbum)
  if (!ids.length) throw new Error('Selecciona al menos un personaje.')
  if (!name) throw new Error('Elige o escribe el álbum de destino.')
  const catalog = await loadCatalog()
  const selectedIds = new Set(ids)
  const characters = catalog.characters.filter((character) => selectedIds.has(character.id))
  if (characters.length !== ids.length) throw new Error('Algunos personajes seleccionados ya no están en el catálogo. Recarga la página e intenta de nuevo.')
  const album = catalog.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(name))
  if (!album) throw new Error('El álbum no existe. Créalo primero desde Administrar álbumes.')
  for (const character of characters) character.album = album
  await saveCatalog(catalog)
  return { album, count: characters.length }
})

export const deleteMudaeAdminCharacters = async (rawIds) => withCatalogLock(async () => {
  const ids = [...new Set((Array.isArray(rawIds) ? rawIds : []).map((id) => String(id || '').trim()).filter(Boolean))]
  if (!ids.length) throw new Error('Selecciona al menos un personaje.')
  if (ids.length > 500) throw new Error('Puedes eliminar hasta 500 personajes por vez.')
  const selectedIds = new Set(ids)
  const catalog = await loadCatalog()
  const characters = catalog.characters.filter((character) => selectedIds.has(character.id))
  if (characters.length !== ids.length) throw new Error('Algunos personajes seleccionados ya no están en el catálogo. Recarga la página e intenta de nuevo.')
  if (characters.some((character) => dragonBallIdSet.has(character.id))) {
    throw new Error('Las esferas del dragón forman parte de Mudae y no se pueden eliminar.')
  }

  catalog.characters = catalog.characters.filter((character) => !selectedIds.has(character.id))
  for (const id of ids) {
    if (!catalog.deletedCharacterIds.includes(id)) catalog.deletedCharacterIds.push(id)
  }
  await saveCatalog(catalog)

  for (const character of characters) {
    try {
      await deleteCloudinaryMedia(character.cloudinaryPublicId, character.mediaType || 'image')
    } catch (error) {
      console.warn(`[MUDAE ADMIN] Se eliminó ${character.name} del catálogo, pero no se pudo borrar su medio de Cloudinary: ${error.message}`)
    }
    await removeLocalMudaeMedia(character.localMediaPath).catch((error) => {
      console.warn(`[MUDAE ADMIN] Se eliminó ${character.name} del catálogo, pero no se pudo borrar su medio local: ${error.message}`)
    })
  }
  return { count: characters.length }
})

export const saveMudaeAdminCharacter = async ({ id = '', name: rawName, album: rawAlbum, value: rawValue, imageBuffer, imageMimeType }) => withCatalogLock(async () => {
  const name = normalizeMudaeLabel(rawName)
  const requestedAlbum = normalizeMudaeLabel(rawAlbum)
  const value = Number(rawValue)
  if (!name || !requestedAlbum) throw new Error('El nombre y el álbum son obligatorios.')
  if (!Number.isFinite(value) || value < 0) throw new Error('El valor debe ser un número igual o mayor que cero.')
  const catalog = await loadCatalog()
  const existing = id ? catalog.characters.find((character) => character.id === String(id)) : null
  if (id && !existing) throw new Error('Ese personaje ya no existe en el catálogo.')
  if (!existing && (!Buffer.isBuffer(imageBuffer) || !imageBuffer.length)) throw new Error('Selecciona una imagen para el personaje nuevo.')
  const duplicate = catalog.characters.find((character) =>
    character.id !== existing?.id && normalizeMudaeIdentity(character.name) === normalizeMudaeIdentity(name)
  )
  if (duplicate) throw new Error(`Ya existe el personaje "${duplicate.name}"; los nombres deben ser únicos.`)

  const album = catalog.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(requestedAlbum))
  if (!album) throw new Error('Elige un álbum existente. Para crear uno, usa Administrar álbumes.')
  const uploaded = imageBuffer?.length ? await uploadCharacterImage(imageBuffer, imageMimeType) : null
  const character = {
    ...(existing || {}),
    id: existing?.id || crypto.randomUUID(),
    name,
    album,
    value,
    imageUrl: uploaded?.imageUrl || existing?.imageUrl || '',
    cloudinaryPublicId: uploaded?.cloudinaryPublicId || existing?.cloudinaryPublicId || '',
    ...(uploaded?.localMediaPath ? { localMediaPath: uploaded.localMediaPath } : {}),
    mediaType: 'image',
    isGift: false,
    createdAt: existing?.createdAt || Date.now(),
    addedAt: existing?.addedAt || Date.now(),
  }
  if (!existing) catalog.characters.push(normalizeCatalogCharacter(character))
  else catalog.characters[catalog.characters.findIndex((item) => item.id === existing.id)] = normalizeCatalogCharacter(character)
  await saveCatalog(catalog)
  if (uploaded && existing?.cloudinaryPublicId) {
    await deleteCloudinaryMedia(existing.cloudinaryPublicId, existing.mediaType || 'image').catch((error) => {
      console.warn(`[MUDAE ADMIN] No se pudo eliminar la imagen anterior ${existing.cloudinaryPublicId}: ${error.message}`)
    })
    await removeLocalMudaeMedia(existing.localMediaPath)
  }
  return { id: character.id, name: character.name, album: character.album, value: character.value }
})

export const uploadRemoteMudaeImage = async (imageUrl, source = imageUrl, preparedWebp = null) => {
  let buffer = preparedWebp
  let mimeType = 'image/webp'
  if (!buffer) {
    const response = await fetch(imageUrl, { signal: AbortSignal.timeout(30000) })
    if (!response.ok) throw new Error(`No se pudo descargar la imagen original (HTTP ${response.status}).`)
    buffer = await response.buffer()
    mimeType = response.headers.get('content-type') || 'image/jpeg'
  }
  const uploaded = await uploadCloudinaryMedia({ file: buffer, mimeType, publicId: makeMudaeCloudinaryPublicId(source) })
  const id = crypto.randomUUID()
  return { ...uploaded, localMediaPath: await storeLocalMudaeMedia(id, buffer, 'image', Boolean(preparedWebp)) }
}

const savePendingCharacterImage = async (state, pendingId, uploaded, contributor) => {
  let catalogSaved = false
  let savedCharacter
  try {
    await withCatalogLock(async () => {
      const catalog = await loadCatalog()
      const pending = catalog.pendingImageCharacters.find((character) => character.id === pendingId)
      if (!pending) throw new Error('Ese personaje ya recibió una imagen.')
      const existingWithoutImage = catalog.characters.find((character) =>
        makeCharacterIdentity(character.album, character.name) === makeCharacterIdentity(pending.album, pending.name) &&
        !character.imageUrl && !character.localMediaPath
      )
      const duplicateWithImage = catalog.characters.find((character) =>
        makeCharacterIdentity(character.album, character.name) === makeCharacterIdentity(pending.album, pending.name) &&
        character.id !== existingWithoutImage?.id
      )
      if (duplicateWithImage) throw new Error('Ya hay otro personaje con ese nombre y album en el catalogo.')
      savedCharacter = normalizeCatalogCharacter({
        ...(existingWithoutImage || {}),
        ...pending,
        imageUrl: uploaded.imageUrl,
        cloudinaryPublicId: uploaded.cloudinaryPublicId,
        localMediaPath: uploaded.localMediaPath,
        mediaType: 'image',
        isGift: false,
        imageAddedBy: contributor,
      })
      if (existingWithoutImage) {
        const existingIndex = catalog.characters.findIndex((character) => character.id === existingWithoutImage.id)
        catalog.characters[existingIndex] = savedCharacter
      } else {
        catalog.characters.push(savedCharacter)
      }
      catalog.pendingImageCharacters = catalog.pendingImageCharacters.filter((character) => character.id !== pendingId)
      await saveCatalog(catalog)
      catalogSaved = true
      syncStateWithCatalog(state, catalog)
    })
  } catch (error) {
    if (!catalogSaved) {
      await removeLocalMudaeMedia(uploaded.localMediaPath)
      try {
        await deleteCloudinaryMedia(uploaded.cloudinaryPublicId, 'image')
      } catch (cleanupError) {
        console.error('[MUDAE] No se pudo limpiar una imagen sin registrar:', cleanupError?.stack || cleanupError)
      }
    }
    throw error
  }
  return savedCharacter
}

const deleteCloudinaryMedia = async (publicId, mediaType = 'image') => {
  if (!publicId) return
  const { cloudName, apiKey, apiSecret } = getCloudinaryCredentials()
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = makeCloudinarySignature({ invalidate: true, public_id: publicId, timestamp }, apiSecret)
  const form = new URLSearchParams({
    public_id: publicId,
    invalidate: 'true',
    api_key: apiKey,
    timestamp: String(timestamp),
    signature,
  })
  const resourceType = mediaType === 'video' ? 'video' : 'image'
  const response = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/${resourceType}/destroy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form,
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok || !['ok', 'not found'].includes(result.result)) {
    const message = result.error?.message || `Cloudinary no pudo borrar ${publicId} (HTTP ${response.status}).`
    if (/invalid signature/i.test(message)) {
      throw new Error(`${message} Verificá que CLOUDINARY_URL o las tres variables CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY y CLOUDINARY_API_SECRET pertenezcan a la misma cuenta, y que el API secret siga vigente.`)
    }
    throw new Error(message)
  }
}

const quoteIsImage = (quoted) => {
  return quoted?.mtype === 'imageMessage' ||
    quoted?.mediaType === 'imageMessage' ||
    quoted?.mimetype?.startsWith('image/') ||
    quoted?.mediaMessage?.imageMessage?.mimetype?.startsWith('image/')
}

const quoteIsVideo = (quoted) => {
  return quoted?.mtype === 'videoMessage' ||
    quoted?.mediaType === 'videoMessage' ||
    quoted?.mimetype?.startsWith('video/') ||
    quoted?.mediaMessage?.videoMessage?.mimetype?.startsWith('video/')
}

export const parseMudaeParts = (text, count) => {
  const parts = String(text || '').split('+').map((part) => normalizeMudaeLabel(part))
  return parts.length === count && parts.every(Boolean) ? parts : null
}

const getQuotedText = (m) => {
  const quoted = m.quoted
  for (const value of [quoted?.text, quoted?.caption, quoted?.msg?.text, quoted?.msg?.caption]) {
    if (typeof value === 'string' && value.trim()) return value
  }
  let content = m.msg?.contextInfo?.quotedMessage ||
    m.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.message?.imageMessage?.contextInfo?.quotedMessage ||
    m.message?.videoMessage?.contextInfo?.quotedMessage
  while (content && typeof content === 'object') {
    for (const key of ['conversation', 'extendedTextMessage', 'imageMessage', 'videoMessage', 'documentMessage']) {
      const message = content[key]
      const value = typeof message === 'string'
        ? message
        : message?.text || message?.caption
      if (typeof value === 'string' && value.trim()) return value
    }
    const wrapper = content.ephemeralMessage || content.documentWithCaptionMessage
    if (!wrapper?.message) break
    content = wrapper.message
  }
  return ''
}

export const parseCharacterSearchResult = (text) => {
  const content = String(text || '')
  const seriesName = /^\s*SERIE:\s*(.+?)\s*$/im.exec(content)?.[1]?.trim() ||
    /PERSONAJES DE\s+([^*\r\n]+)/i.exec(content)?.[1]?.trim() || ''
  const names = content.split(/\r?\n/)
    .map((line) => /^\s*\d{1,3}[.)]\s+(.+?)\s*$/.exec(line)?.[1]?.trim())
    .filter(Boolean)
  const uniqueNames = [...new Map(names.map((name) => [normalizeUnparenthesizedName(name), formatExternalCharacterName(name)])).values()]
  if (!seriesName || !uniqueNames.length) {
    throw new Error('No encontré nombres numerados en el mensaje citado de %buscarpjs.')
  }
  if (uniqueNames.length > SEARCH_CHARACTER_LIMIT) {
    throw new Error(`El mensaje citado tiene más de ${SEARCH_CHARACTER_LIMIT} personajes; responde a la lista de %buscarpjs.`)
  }
  return { seriesName, names: uniqueNames }
}

const importSearchedCharacters = async ({ album, names, createAlbum = false }) => withCatalogLock(async () => {
  const catalog = await loadCatalog()
  const existingAlbum = catalog.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(album))
  if (createAlbum && existingAlbum) throw new Error(`El álbum *${existingAlbum}* ya existe en el catálogo.`)
  if (!createAlbum && !existingAlbum) throw new Error(`No existe el álbum *${album}* en el catálogo.`)

  const targetAlbum = existingAlbum || album
  const existingCharacters = [...catalog.characters, ...catalog.pendingImageCharacters]
  const findNameMatches = (name) => existingCharacters.filter((character) =>
    normalizeUnparenthesizedName(character.name) === normalizeUnparenthesizedName(name)
  )
  const pending = []
  let skipped = 0
  let renamed = 0
  const albumSuffix = getAlbumInitials(targetAlbum)

  for (const sourceName of names) {
    let name = formatExternalCharacterName(sourceName)
    if (!name) {
      skipped += 1
      continue
    }
    const matches = findNameMatches(name)
    if (matches.some((character) => normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(targetAlbum))) {
      skipped += 1
      continue
    }
    if (matches.length) {
      const baseName = `${name} ${albumSuffix}`
      name = baseName
      let disambiguator = 2
      while (findNameMatches(name).length) name = `${baseName} ${disambiguator++}`
      renamed += 1
    }
    const id = makePendingImageCharacterId(targetAlbum, name)
    if (catalog.deletedCharacterIds.includes(id)) {
      skipped += 1
      continue
    }
    const character = { id, name, album: targetAlbum, value: MUDAE_CONFIG.DEFAULT_CHARACTER_VALUE }
    pending.push(character)
    existingCharacters.push(character)
  }

  if (!pending.length) return { added: 0, skipped, renamed, albumCreated: false, album: targetAlbum }
  if (createAlbum) addCatalogAlbum(catalog, targetAlbum, { restore: true })
  catalog.pendingImageCharacters.push(...pending)
  await saveCatalog(catalog)
  return { added: pending.length, skipped, renamed, albumCreated: createAlbum, album: targetAlbum }
})

const getQuotedImage = (m) => {
  const quoted = m.quoted
  const quotedContent = quoted?.mediaMessage?.imageMessage
    ? { media: quoted.mediaMessage.imageMessage, download: () => quoted.download?.() }
    : quoteIsImage(quoted)
      ? { media: quoted, download: () => quoted.download?.() }
      : null
  if (quotedContent) return quotedContent

  let content = m.msg?.contextInfo?.quotedMessage ||
    m.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.message?.imageMessage?.contextInfo?.quotedMessage
  while (content && typeof content === 'object') {
    if (content.imageMessage) {
      return { media: content.imageMessage, download: null }
    }
    const wrapper = content.ephemeralMessage || content.documentWithCaptionMessage
    if (!wrapper?.message) break
    content = wrapper.message
  }
  return null
}

const getMudaeImage = (m) => {
  const currentType = m?.mtype || m?.mediaType
  const currentImage = m?.msg?.imageMessage || m?.message?.imageMessage
  if (currentType === 'imageMessage' || currentImage) {
    return {
      media: currentImage || m.msg,
      download: () => m.download?.(),
    }
  }
  return getQuotedImage(m)
}

const downloadMudaeImage = async (imageMessage, conn) => {
  const media = typeof imageMessage?.download === 'function'
    ? await imageMessage.download()
    : await conn.downloadM(imageMessage?.media, 'image')
  if (!Buffer.isBuffer(media) || !media.length) throw new Error('No se pudo descargar la imagen.')
  return media
}

const getQuotedVideo = (m) => {
  const quoted = m.quoted
  if (quoted?.mediaMessage?.videoMessage) {
    return { media: quoted.mediaMessage.videoMessage, download: () => quoted.download?.() }
  }
  if (quoteIsVideo(quoted)) return { media: quoted, download: () => quoted.download?.() }

  let content = m.msg?.contextInfo?.quotedMessage ||
    m.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.message?.videoMessage?.contextInfo?.quotedMessage
  while (content && typeof content === 'object') {
    if (content.videoMessage) return { media: content.videoMessage, download: null }
    const wrapper = content.ephemeralMessage || content.documentWithCaptionMessage
    if (!wrapper?.message) break
    content = wrapper.message
  }
  return null
}

const getMudaeVideo = (m) => {
  const currentType = m?.mtype || m?.mediaType
  const currentVideo = m?.msg?.videoMessage || m?.message?.videoMessage
  if (currentType === 'videoMessage' || currentVideo) {
    return { media: currentVideo || m.msg, download: () => m.download?.() }
  }
  return getQuotedVideo(m)
}

export const makeMudaeSilhouette = async (imageUrl) => {
  let sourceUrl = String(typeof imageUrl === 'string' ? imageUrl : imageUrl?.url || '')
  try {
    const url = new URL(sourceUrl)
    if (url.hostname === 'res.cloudinary.com' && url.pathname.includes('/image/upload/')) {
      url.pathname = url.pathname.replace('/image/upload/', '/image/upload/f_png/').replace(/\.webp$/i, '.png')
      sourceUrl = url.toString()
    }
  } catch {}

  let buffer
  if (Buffer.isBuffer(imageUrl)) buffer = imageUrl
  else {
    const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new Error(`No se pudo descargar la imagen del personaje (HTTP ${response.status}).`)
    buffer = await response.buffer()
  }
  if (!buffer.length || buffer.length > 12 * 1024 * 1024) throw new Error('La imagen supera el tamaño permitido para el juego.')

  const image = await Jimp.read(await sharp(buffer, { animated: false }).png().toBuffer())
  image.scaleToFit(640, 640)
  const { data, width, height } = image.bitmap
  const pixelCount = width * height
  const backgroundSamples = []
  for (const [x, y] of [[0, 0], [width - 1, 0], [0, height - 1], [width - 1, height - 1]]) {
    const offset = (y * width + x) * 4
    if (data[offset + 3] > 12) backgroundSamples.push([data[offset], data[offset + 1], data[offset + 2]])
  }
  const matchesBackground = (offset) => {
    if (data[offset + 3] <= 12) return true
    return backgroundSamples.some(([red, green, blue]) => {
      const dr = data[offset] - red
      const dg = data[offset + 1] - green
      const db = data[offset + 2] - blue
      return dr * dr + dg * dg + db * db <= 52 * 52 * 3
    })
  }

  const background = new Uint8Array(pixelCount)
  const queue = new Int32Array(pixelCount)
  let readIndex = 0
  let writeIndex = 0
  const addIfBackground = (pixel) => {
    if (pixel < 0 || pixel >= pixelCount || background[pixel]) return
    const offset = pixel * 4
    if (!matchesBackground(offset)) return
    background[pixel] = 1
    queue[writeIndex++] = pixel
  }
  for (let x = 0; x < width; x++) {
    addIfBackground(x)
    addIfBackground((height - 1) * width + x)
  }
  for (let y = 1; y < height - 1; y++) {
    addIfBackground(y * width)
    addIfBackground(y * width + width - 1)
  }
  while (readIndex < writeIndex) {
    const batchEnd = Math.min(writeIndex, readIndex + 24000)
    while (readIndex < batchEnd) {
      const pixel = queue[readIndex++]
      const x = pixel % width
      if (x > 0) addIfBackground(pixel - 1)
      if (x + 1 < width) addIfBackground(pixel + 1)
      if (pixel >= width) addIfBackground(pixel - width)
      if (pixel + width < pixelCount) addIfBackground(pixel + width)
    }
    if (readIndex < writeIndex) await new Promise((resolve) => setImmediate(resolve))
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pixel = y * width + x
      const offset = pixel * 4
      const isBackground = background[pixel] || data[offset + 3] <= 12
      const color = isBackground ? 0xff : 0x12
      data[offset] = color
      data[offset + 1] = color
      data[offset + 2] = color
      data[offset + 3] = 255
    }
    if (y % 80 === 79) await new Promise((resolve) => setImmediate(resolve))
  }
  return image.getBufferAsync(Jimp.MIME_PNG)
}

let guessChallengeFontsPromise
export const renderGuessChallengeCard = async (silhouetteBuffer) => {
  const silhouette = await Jimp.read(silhouetteBuffer)
  const width = 900
  const height = 1100
  const card = await Jimp.create(width, height, 0xff101827)
  for (let y = 0; y < height; y++) {
    const blend = Math.round(18 + 34 * (y / height))
    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4
      card.bitmap.data[index] = 12 + blend / 3
      card.bitmap.data[index + 1] = 17 + blend / 2
      card.bitmap.data[index + 2] = 34 + blend
    }
    if (y % 80 === 79) await new Promise((resolve) => setImmediate(resolve))
  }
  const accent = await Jimp.create(8, 170, 0xffc084fc)
  card.composite(accent, 70, 74)
  guessChallengeFontsPromise ||= Promise.all([
    Jimp.loadFont(Jimp.FONT_SANS_32_WHITE),
    Jimp.loadFont(Jimp.FONT_SANS_16_WHITE),
    Jimp.loadFont(Jimp.FONT_SANS_16_WHITE),
  ])
  const [titleFont, subtitleFont, footerFont] = await guessChallengeFontsPromise
  card.print(titleFont, 105, 85, { text: '¿QUIÉN ES ESTE PERSONAJE?', alignmentX: Jimp.HORIZONTAL_ALIGN_LEFT }, 700, 45)
  card.print(subtitleFont, 106, 145, 'ADIVINÁ · 3 VIDAS · 4 MINUTOS')

  const panel = await Jimp.create(760, 760, 0xff1b2638)
  card.composite(panel, 70, 260)
  silhouette.contain(650, 650)
  card.composite(silhouette, Math.round((width - silhouette.bitmap.width) / 2), 315)
  card.print(footerFont, 80, 1050, 'Respondé citando esta imagen · Si acertás, podés volver a votar', 740, 30)
  return card.getBufferAsync(Jimp.MIME_PNG)
}

const makeGuessChallengeCard = async (image) => renderGuessChallengeCard(await makeMudaeSilhouette(image))

const getQuotedMessageId = (m) => m?.quoted?.id || m?.quoted?.key?.id ||
  m?.msg?.contextInfo?.stanzaId || m?.message?.extendedTextMessage?.contextInfo?.stanzaId || ''

const revealGuessGame = async (conn, state, game, winner = '') => {
  const timer = guessGameTimers.get(state.groupId)
  if (timer) clearTimeout(timer)
  guessGameTimers.delete(state.groupId)
  const character = state.characters.find((item) => item.id === game.characterId)
  state.guessGame = null
  state.guessGameCooldownUntil = Date.now() + MUDAE_CONFIG.GUESS_GAME_COOLDOWN
  if (winner) {
    state.guessVoteCredits = state.guessVoteCredits && typeof state.guessVoteCredits === 'object' ? state.guessVoteCredits : {}
    state.guessVoteCredits[winner] = Number(state.guessVoteCredits[winner] || 0) + 1
  }
  await saveState(state)
  if (!character) return conn.reply(state.groupId, 'Terminó la ronda, pero el personaje ya no está en el catálogo.', null)
  const winLine = winner
    ? `🎉 @${winner.split('@')[0]} adivinó correctamente y ganó la ronda. Puede volver a votar con *%votarp*.`
    : '⏰ Se terminó la ronda. ¡Acá está la respuesta:'
  return conn.sendMessage(state.groupId, {
    image: await getCharacterMedia(character),
    caption: `${winLine}\n\n🎴 *${character.name}*\n📚 ${character.album}`,
    mentions: winner ? [winner] : [],
  })
}

export const scheduleGuessGameTimeout = (conn, state, game) => {
  const previous = guessGameTimers.get(state.groupId)
  if (previous) clearTimeout(previous)
  const timer = setTimeout(() => {
    withGroupLock(state.groupId, async () => {
      const current = await loadState(state.groupId)
      if (!current.guessGame || current.guessGame.challengeMessageId !== game.challengeMessageId) return
      if (Number(current.guessGame.expiresAt) > Date.now()) {
        scheduleGuessGameTimeout(conn, current, current.guessGame)
        return
      }
      await revealGuessGame(conn, current, current.guessGame)
    }).catch((error) => console.error('[MUDAE] No se pudo cerrar automáticamente la ronda:', error?.stack || error))
  }, Math.max(0, Number(game.expiresAt) - Date.now()))
  timer.unref?.()
  guessGameTimers.set(state.groupId, timer)
}

const startGuessGame = async (m, conn, state) => {
  const existing = state.guessGame
  if (existing && Number(existing.expiresAt) > Date.now()) {
    return conn.reply(m.chat, `Ya hay una ronda activa. Respondan a la imagen con su intento. Cada persona empieza con ${MUDAE_CONFIG.GUESS_GAME_LIVES} vidas.`, m)
  }
  if (existing) await revealGuessGame(conn, state, existing)
  const cooldown = Number(state.guessGameCooldownUntil || 0) - Date.now()
  if (cooldown > 0) return conn.reply(m.chat, `La próxima ronda se puede iniciar en ${Math.ceil(cooldown / 1000)} segundos.`, m)

  const candidates = state.characters.filter((character) =>
    isMudaeRollableCharacter(character) && !character.isGift && character.mediaType !== 'video'
  )
  if (!candidates.length) return conn.reply(m.chat, 'Todavía no hay personajes con imágenes normales para iniciar el juego.', m)
  const character = candidates[Math.floor(Math.random() * candidates.length)]
  const gameId = crypto.randomUUID()
  state.guessGame = { id: gameId, characterId: character.id, challengeMessageId: '', startedAt: Date.now(), expiresAt: Date.now() + MUDAE_CONFIG.GUESS_GAME_DURATION, lives: {}, preparing: true }
  await saveState(state)
      const challengeImage = await makeGuessChallengeCard(await getCharacterMedia(character))
  const challenge = await conn.sendMessage(m.chat, withNewsletterForwardContext({
    image: challengeImage,
    mimetype: 'image/png',
    caption: `🔎 *¿QUIÉN ES ESTE PERSONAJE?*\n\nRespondé a esta imagen con tu intento. Cada jugador tiene *${MUDAE_CONFIG.GUESS_GAME_LIVES} vidas*; cada error consume una.\n\n🏆 Quien acierte gana y puede volver a votar con *%votarp*.\n⏳ Tenés *4 minutos* para adivinar.`,
  }), { quoted: m })
  await withGroupLock(m.chat, async () => {
    const current = await loadState(m.chat)
    if (current.guessGame?.id !== gameId) return
    current.guessGame = {
      id: gameId,
      characterId: character.id,
      challengeMessageId: challenge?.key?.id || '',
      startedAt: Date.now(),
      expiresAt: Date.now() + MUDAE_CONFIG.GUESS_GAME_DURATION,
      lives: {},
    }
    await saveState(current)
    scheduleGuessGameTimeout(conn, current, current.guessGame)
  })
  return challenge
}

const processGuessGameMessage = async (conn, m) => {
  if (!isGroupJid(m?.chat) || m?.fromMe || m?.key?.fromMe || typeof m.text !== 'string') return
  if (/^[\u200e\u200f]*[%@&#]/.test(m.text.trim())) return
  const quotedMessageId = getQuotedMessageId(m)
  if (!quotedMessageId || !getActorJid(m)) return
  await withGroupLock(m.chat, async () => {
    const state = await loadState(m.chat)
    const game = state.guessGame
    if (!game || quotedMessageId !== game.challengeMessageId) return
    if (Number(game.expiresAt) <= Date.now()) {
      return revealGuessGame(conn, state, game)
    }

    const actor = getActorJid(m)
    const remainingLives = Number.isInteger(game.lives?.[actor])
      ? game.lives[actor]
      : MUDAE_CONFIG.GUESS_GAME_LIVES
    if (remainingLives <= 0) {
      return conn.reply(m.chat, `Te quedaste sin vidas en esta ronda. El resto puede seguir intentando.`, m)
    }

    const character = state.characters.find((item) => item.id === game.characterId)
    if (!character) {
      state.guessGame = null
      await saveState(state)
      return conn.reply(m.chat, 'Se canceló la ronda porque el personaje ya no está en el catálogo.', m)
    }
    if (normalizeMudaeIdentity(m.text) === normalizeMudaeIdentity(character.name)) {
      return revealGuessGame(conn, state, game, actor)
    }

    game.lives[actor] = remainingLives - 1
    await saveState(state)
    const remaining = game.lives[actor]
    const name = await getDisplayName(conn, actor)
    return conn.reply(m.chat, remaining
      ? `❌ *${name}*, no era ese. Te quedan *${remaining}/${MUDAE_CONFIG.GUESS_GAME_LIVES} vidas*.`
      : `❌ *${name}*, no era ese. Te quedaste sin vidas; el resto puede seguir intentando.`, m)
  })
}

export const hasQuotedMudaeImage = (m) => Boolean(getQuotedImage(m))

const getQuotedGif = (m) => {
  const quoted = m.quoted
  const quotedVideo = quoted?.mediaMessage?.videoMessage ||
    quoted?.videoMessage ||
    (quoted?.mtype === 'videoMessage' || quoted?.mediaType === 'videoMessage' || quoted?.mimetype?.startsWith('video/')
      ? quoted
      : null)
  if (quotedVideo?.gifPlayback) {
    return {
      media: quotedVideo,
      download: () => quoted?.download?.(),
    }
  }

  let content = m.msg?.contextInfo?.quotedMessage ||
    m.message?.extendedTextMessage?.contextInfo?.quotedMessage ||
    m.message?.videoMessage?.contextInfo?.quotedMessage
  while (content && typeof content === 'object') {
    if (content.videoMessage?.gifPlayback) return { media: content.videoMessage, download: null }
    const wrapper = content.ephemeralMessage || content.documentWithCaptionMessage
    if (!wrapper?.message) break
    content = wrapper.message
  }
  return null
}

export const hasQuotedMudaeGif = (m) => Boolean(getQuotedGif(m))

const requireGroup = (m) => isGroupJid(m.chat)
const getActorJid = (m) => normalizeJid(m.sender || m.key?.participant || '')
const getMentionedJids = async (m, conn, text) => {
  const directMentions = await m.mentionedJid
  const contextMentions = m.msg?.contextInfo?.mentionedJid ||
    m.message?.extendedTextMessage?.contextInfo?.mentionedJid ||
    m.msg?.extendedTextMessage?.contextInfo?.mentionedJid ||
    []
  const parsedMentions = typeof conn.parseMention === 'function' ? conn.parseMention(text) : []
  return [...new Set([
    ...(Array.isArray(directMentions) ? directMentions : directMentions ? [directMentions] : []),
    ...(Array.isArray(contextMentions) ? contextMentions : []),
    ...(Array.isArray(parsedMentions) ? parsedMentions : []),
  ].map(normalizeJid).filter(Boolean))]
}
const getMentionTarget = async (m, conn, text) => {
  const mentions = await getMentionedJids(m, conn, text)
  if (mentions.length) return mentions[0]
  return getUserIdentifier(text) || getActorJid(m)
}

const getDisplayName = async (conn, jid, fallback = '') => {
  try {
    const name = await conn.getName?.(jid)
    if (name) return name
  } catch (error) {
    console.warn(`[MUDAE] No se pudo resolver el nombre de ${jid}:`, error?.message || error)
  }
  return fallback || jid.split('@')[0]
}

const isPhoneNumberLabel = (value) => {
  const label = String(value || '').trim()
  return /^\+?[\d\s().-]+$/.test(label) && label.replace(/\D/g, '').length >= 7
}

const getPhoneNumber = (value) => {
  const candidate = String(value || '').trim()
  if (candidate.includes('@') && !candidate.endsWith('@s.whatsapp.net')) return ''
  const digits = candidate.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15 ? digits : ''
}

const getUserIdentifier = (value) => {
  const identifier = String(value || '').trim()
  if (/^\d{5,20}@(lid|s\.whatsapp\.net)$/i.test(identifier)) return normalizeJid(identifier)
  if (!/^@?\+?[\d\s().-]+$/.test(identifier)) return ''
  const digits = identifier.replace(/\D/g, '')
  return digits.length >= 7 && digits.length <= 15 ? `${digits}@s.whatsapp.net` : ''
}

const normalizeUserAlias = (value) => {
  const identifier = String(value || '').trim()
  return normalizeJid(identifier.includes('@') ? identifier : getUserIdentifier(identifier) || identifier)
}

const getIdentityAliases = (state, jid, groupMetadata) => {
  const aliases = new Set([normalizeJid(jid)].filter(Boolean))
  const addStoredAliases = (identity) => {
    for (const alias of state.claimantAliases?.[identity] || []) {
      const normalized = normalizeUserAlias(alias)
      if (normalized) aliases.add(normalized)
    }
  }
  for (const identity of [...aliases]) addStoredAliases(identity)

  const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : []
  for (const participant of participants) {
    const identities = [participant.id, participant.jid, participant.lid, participant.phoneNumber]
      .filter(Boolean)
      .map(normalizeUserAlias)
      .filter(Boolean)
    if (identities.some((identity) => aliases.has(identity))) {
      for (const identity of identities) aliases.add(identity)
    }
  }

  for (const [identity, storedAliases] of Object.entries(state.claimantAliases || {})) {
    const normalizedAliases = [identity, ...(Array.isArray(storedAliases) ? storedAliases : [])]
      .map(normalizeUserAlias)
      .filter(Boolean)
    if (normalizedAliases.some((alias) => aliases.has(alias))) {
      for (const alias of normalizedAliases) aliases.add(alias)
    }
  }
  return aliases
}

const getClaimOwnerMatches = (state, jid, groupMetadata) => {
  const targetAliases = getIdentityAliases(state, jid, groupMetadata)
  return [...new Set(state.characters
    .map((character) => normalizeJid(character.owner))
    .filter(Boolean)
    .filter((owner) => [...getIdentityAliases(state, owner, groupMetadata)].some((alias) => targetAliases.has(alias))))]
}

const getOptimizedCharacterImageUrl = (imageUrl) => {
  try {
    const url = new URL(imageUrl)
    if (url.hostname === 'res.cloudinary.com' && url.pathname.includes('/image/upload/')) {
      url.pathname = url.pathname.replace('/image/upload/', '/image/upload/w_900,c_limit,q_auto:good/')
    }
    return url.toString()
  } catch {
    return imageUrl
  }
}

const resolvePhoneJid = async (conn, groupId, jid) => {
  const normalizedJid = normalizeJid(jid)
  const phoneNumber = getPhoneNumber(normalizedJid)
  if (phoneNumber) return `${phoneNumber}@s.whatsapp.net`
  if (!normalizedJid.endsWith('@lid')) return ''

  const cachedJid = global.lidResolver?.getUserInfo?.(normalizedJid.split('@')[0])?.jid
  const cachedPhoneNumber = getPhoneNumber(cachedJid)
  if (cachedPhoneNumber) return `${cachedPhoneNumber}@s.whatsapp.net`
  if (typeof conn.groupMetadata !== 'function') return ''

  try {
    const metadata = await conn.groupMetadata(groupId)
    const participant = metadata?.participants?.find((entry) =>
      [entry.id, entry.jid, entry.lid].some((candidate) => normalizeJid(candidate) === normalizedJid)
    )
    const participantPhone = getPhoneNumber(participant?.phoneNumber) ||
      getPhoneNumber(participant?.jid) ||
      getPhoneNumber(participant?.id)
    return participantPhone ? `${participantPhone}@s.whatsapp.net` : ''
  } catch (error) {
    console.warn(`[MUDAE] No se pudo resolver el número de ${normalizedJid}:`, error?.message || error)
    return ''
  }
}

const formatPhoneLabel = async (conn, groupId, jid) => {
  const phoneJid = await resolvePhoneJid(conn, groupId, jid)
  return phoneJid ? `+${getPhoneNumber(phoneJid)}` : 'Número no disponible'
}

const isRegisteredMudaeOwner = async (conn, groupId, jid) => {
  const phoneJid = await resolvePhoneJid(conn, groupId, jid)
  const phoneNumber = getPhoneNumber(phoneJid || jid)
  return phoneNumber ? (await getAllOwnerNumbers()).includes(phoneNumber) : false
}

const createGroupUserDisplayResolver = (conn, groupId, groupMetadata) => {
  let participantsPromise = groupMetadata?.participants
    ? Promise.resolve(groupMetadata.participants)
    : null
  const displayCache = new Map()
  const getParticipants = async () => {
    if (!participantsPromise) {
      participantsPromise = (async () => {
        if (typeof conn.groupMetadata !== 'function') return []
        try {
          const metadata = await conn.groupMetadata(groupId)
          return metadata?.participants || []
        } catch (error) {
          console.warn(`[MUDAE] No se pudieron resolver los participantes de ${groupId}:`, error?.message || error)
          return []
        }
      })()
    }
    return participantsPromise
  }

  return async (jid, fallbackPhone = '') => {
    const normalizedJid = normalizeJid(jid)
    if (displayCache.has(normalizedJid)) return displayCache.get(normalizedJid)

    let resolvedJid = normalizedJid
    if (normalizedJid.endsWith('@lid')) {
      const participants = await getParticipants()
      const participant = participants.find((item) =>
        [item.id, item.jid, item.lid, item.phoneNumber].some((candidate) => normalizeJid(candidate) === normalizedJid)
      )
      const participantPhone = getPhoneNumber(participant?.phoneNumber) ||
        getPhoneNumber(participant?.jid) ||
        getPhoneNumber(participant?.id)
      if (participantPhone) {
        resolvedJid = `${participantPhone}@s.whatsapp.net`
      } else {
        try {
          const userInfo = global.lidResolver?.getUserInfo?.(normalizedJid.split('@')[0])
          const cachedJid = typeof userInfo?.jid === 'string' &&
            !userInfo.jid.endsWith('@lid') &&
            !userInfo.notFound &&
            !userInfo.error
            ? userInfo.jid
            : ''
          const resolved = cachedJid || await global.lidResolver?.resolveLid?.(normalizedJid, groupId, 2)
          if (resolved && !String(resolved).endsWith('@lid')) resolvedJid = normalizeJid(resolved)
        } catch (error) {
          console.warn(`[MUDAE] No se pudo resolver el número real de ${normalizedJid}:`, error?.message || error)
        }
      }
    }

    const phoneNumber = getPhoneNumber(resolvedJid) || getPhoneNumber(fallbackPhone)
    const participants = await getParticipants()
    const participant = participants.find((item) =>
      [item.id, item.jid, item.lid, item.phoneNumber].some((candidate) => normalizeJid(candidate) === normalizedJid)
    )
    const identities = [
      normalizedJid,
      resolvedJid,
      participant?.id,
      participant?.jid,
      participant?.lid,
      participant?.phoneNumber,
    ].filter(Boolean).map(normalizeJid)
    const users = global.db?.data?.users || {}
    const storedName = identities
      .map((identity) => users[identity]?.name)
      .find((value) => typeof value === 'string' && value.trim() && !isPhoneNumberLabel(value))
    const participantName = [
      participant?.notify,
      participant?.name,
      participant?.pushName,
      participant?.verifiedName,
    ].find((value) => typeof value === 'string' && value.trim() && !isPhoneNumberLabel(value))
    let name = participantName || ''
    for (const candidate of [normalizedJid, resolvedJid, ...identities]) {
      if (name) break
      if (!candidate) continue
      try {
        const value = await conn.getName?.(candidate)
        if (value && !isPhoneNumberLabel(value)) {
          name = String(value).trim()
          break
        }
      } catch (error) {
        console.warn(`[MUDAE] No se pudo resolver el nombre de ${candidate}:`, error?.message || error)
      }
    }
    name = name || storedName || ''

    const mentionJid = phoneNumber
      ? `${phoneNumber}@s.whatsapp.net`
      : resolvedJid.endsWith('@s.whatsapp.net') ? resolvedJid : ''
    const display = { label: name || phoneNumber || 'Usuario', phoneNumber, mentionJid }
    displayCache.set(normalizedJid, display)
    return display
  }
}

const sendLongText = async (conn, chat, text, quoted, mentions = []) => {
  const lines = text.split('\n')
  let chunk = ''
  const sendChunk = async (content) => {
    const chunkMentions = mentions.filter((jid) => content.includes(`@${jid.split('@')[0]}`))
    if (chunkMentions.length) {
      await conn.sendMessage(chat, withNewsletterForwardContext({ text: content, mentions: chunkMentions }), { quoted })
    } else {
      await conn.reply(chat, content, quoted, withNewsletterForwardOptions())
    }
  }
  for (const line of lines) {
    const next = chunk ? `${chunk}\n${line}` : line
    if (next.length > 3500 && chunk) {
      await sendChunk(chunk)
      chunk = line
    } else {
      chunk = next
    }
  }
  if (chunk) await sendChunk(chunk)
}

const ensureEnabled = async (m, conn) => {
  const state = await loadState(m.chat)
  if (!state.enabled) {
    await conn.reply(m.chat, 'Mudae está desactivado en este grupo. Un owner puede activarlo con %onmudae.', m)
    return null
  }
  return state
}

const recordAcceptedCharacterContribution = (state, contributor) => {
  const jid = normalizeJid(contributor)
  if (!jid) return { creditsAdded: 0, bonusCredits: 0 }
  state.contributionRollCredits ||= {}
  const currentCredits = Math.max(0, Number(state.contributionRollCredits[jid]) || 0)
  const creditsAdded = currentCredits < MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP ? 1 : 0
  if (creditsAdded) state.contributionRollCredits[jid] = currentCredits + creditsAdded
  return { creditsAdded, bonusCredits: Number(state.contributionRollCredits[jid]) || 0 }
}

const recordAcceptedImageContribution = (state, contributor) => {
  const jid = normalizeJid(contributor)
  if (!jid) return { progress: 0, creditsAdded: 0, bonusCredits: 0 }
  state.contributionImageProgress ||= {}
  state.contributionRollCredits ||= {}
  const total = Math.max(0, Number(state.contributionImageProgress[jid]) || 0) + 1
  const progress = total % MUDAE_CONFIG.CONTRIBUTION_IMAGE_RW_THRESHOLD
  const creditsEarned = Math.floor(total / MUDAE_CONFIG.CONTRIBUTION_IMAGE_RW_THRESHOLD)
  state.contributionImageProgress[jid] = progress
  const currentCredits = Math.max(0, Number(state.contributionRollCredits[jid]) || 0)
  const creditsAdded = Math.min(creditsEarned, Math.max(0, MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP - currentCredits))
  if (creditsAdded) state.contributionRollCredits[jid] = currentCredits + creditsAdded
  return { progress, creditsAdded, bonusCredits: Number(state.contributionRollCredits[jid]) || 0 }
}

const formatContributionReward = (contribution, contributor) => {
  const tag = contributor ? `@${contributor.split('@')[0]}` : 'Tu aporte'
  return contribution.creditsAdded
    ? `\n🎉 ${tag} recibió *${contribution.creditsAdded} RW extra*. Tiene *${contribution.bonusCredits}/${MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP}* RW de aportes guardados; se gastan primero.`
    : `\n🎴 Aporte aceptado de ${tag}; ya alcanzó el máximo de ${MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP} RW de aportes guardados.`
}

const formatImageContributionReward = (contribution, contributor) => {
  const tag = contributor ? `@${contributor.split('@')[0]}` : 'Tu aporte'
  return contribution.creditsAdded
    ? `\n🎉 ${tag} recibió *${contribution.creditsAdded} RW extra* por sus imágenes. Tiene *${contribution.bonusCredits}/${MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP}* RW de aportes guardados; se gastan primero.${contribution.progress ? ` Van ${contribution.progress}/${MUDAE_CONFIG.CONTRIBUTION_IMAGE_RW_THRESHOLD} imágenes para el próximo RW.` : ''}`
    : contribution.bonusCredits >= MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP
      ? `\n🖼️ Aporte de imágenes de ${tag}; ya alcanzó el máximo de ${MUDAE_CONFIG.CONTRIBUTION_RW_CREDIT_CAP} RW de aportes guardados.`
      : `\n🖼️ Aporte de imágenes de ${tag}: ${contribution.progress}/${MUDAE_CONFIG.CONTRIBUTION_IMAGE_RW_THRESHOLD}; faltan ${MUDAE_CONFIG.CONTRIBUTION_IMAGE_RW_THRESHOLD - contribution.progress} para sumar 1 RW.`
}

const getImageCooldownRemaining = (state, jid, now = Date.now()) => {
  const key = imageCooldownKey(state, jid)
  const lastUse = imageSearchCooldowns.get(key)
  if (!lastUse) return 0
  const remaining = lastUse + getImageCooldownMs(state) - now
  if (remaining <= 0) imageSearchCooldowns.delete(key)
  return Math.max(0, remaining)
}

const clearImageSearchSession = (session) => {
  if (session?.timer) clearTimeout(session.timer)
  for (const messageId of session?.messageIds || []) {
    const key = `${session.groupId}:${messageId}`
    if (imageSearchSessions.get(key)?.session === session) imageSearchSessions.delete(key)
  }
  session?.messageIds?.clear()
}

const sendImageSearchResult = async (conn, session, quoted = null) => {
  const result = session.images[session.index]
  const imageUrl = result?.image_large_url || result?.image_medium_url || result?.image_small_url
  if (!imageUrl) throw new Error('Pinterest no devolvió una URL de imagen válida.')
  if (!session.expiresAt) session.expiresAt = Date.now() + 60 * 1000
  const message = await conn.sendMessage(session.groupId, withNewsletterForwardContext({
    image: { url: imageUrl },
    caption: `🔎 Búsqueda: ${session.query}\n❤️ Guardar · 😂 Otra imagen (1 min; también puedes guardar una imagen anterior)`,
  }), quoted ? { quoted } : {})
  const messageId = message?.key?.id
  if (!messageId) throw new Error('No se pudo identificar el mensaje para recibir reacciones.')
  if (session.expiresAt <= Date.now()) return message
  session.messageIds ||= new Set()
  session.messageIds.add(messageId)
  const key = `${session.groupId}:${messageId}`
  imageSearchSessions.set(key, { session, index: session.index })
  if (!session.timer) {
    session.timer = setTimeout(() => clearImageSearchSession(session), Math.max(0, session.expiresAt - Date.now()))
    session.timer.unref?.()
  }
  return message
}

const replyAmbiguous = async (conn, m, matches) => {
  const lines = matches.map((character) => `• *${character.name}* — ${character.album}`)
  return conn.reply(m.chat, `Coincide en más de un álbum. Indicá álbum y personaje:\n${lines.join('\n')}`, m, withNewsletterForwardOptions())
}

const getCharacterRankEmojis = (state) => {
  const emojis = ['👑', '💎', '💎', ...Array(7).fill('🔥'), ...Array(15).fill('⚡'), ...Array(25).fill('✨'), ...Array(50).fill('🌟')]
  return new Map([...state.characters]
    .sort((left, right) => Number(right.value || 0) - Number(left.value || 0) || left.name.localeCompare(right.name, 'es'))
    .slice(0, 100)
    .map((character, index) => [character.id, emojis[index]]))
}

const getCharacterMascot = (state, character) => {
  const owner = normalizeJid(character?.owner)
  const user = owner ? state.users?.[owner] : null
  const mascot = user?.mascots?.find((item) => item.characterId === character?.id)
  return mascot ? { owner, emoji: String(mascot.emoji || '🐾') } : null
}

const formatCharacterDisplayName = (state, character, rankEmojis = getCharacterRankEmojis(state)) => {
  const rankEmoji = rankEmojis.get(character?.id)
  const mascot = getCharacterMascot(state, character)
  return `${character?.name || ''}${rankEmoji ? ` ${rankEmoji}` : ''}${mascot ? ` ${mascot.emoji}` : ''}`
}

const resolveCharacterOwner = async (conn, state, groupMetadata, jid) => {
  const phone = [...getIdentityAliases(state, jid, groupMetadata)].map(getPhoneNumber).find(Boolean)
  return createGroupUserDisplayResolver(conn, state.groupId, groupMetadata)(jid, phone)
}

const buildCharacterInfo = (character, state, ownerLabel) => {
  const mascot = getCharacterMascot(state, character)
  return `🎴 *${formatCharacterDisplayName(state, character)}*\n📚 *Álbum:* ${character.album}\n💰 *Valor:* ${formatMoney(character.value)}\n${mascot ? '🐾 Mascota de' : '👑 *Dueño:*'} ${ownerLabel}`
}

const sendCharacterValueCarousel = async (conn, m, state, characters, title, groupMetadata) => {
  if (typeof conn.sendCarousel !== 'function') {
    return conn.reply(m.chat, 'La conexión actual no cargó el helper de carruseles nativos.', m)
  }
  const ranked = [...characters]
    .filter((character) => !character.isGift && character.mediaType !== 'video' && (character.imageUrl || character.localMediaPath || character.cloudinaryPublicId))
    .sort((left, right) => Number(right.value || 0) - Number(left.value || 0) || left.name.localeCompare(right.name, 'es'))
    .slice(0, 10)
  const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
  const cards = []
  for (const character of ranked) {
    try {
      const value = await getCharacterMedia(character)
      const media = Buffer.isBuffer(value) || typeof value === 'string' ? value : value?.url
      if (!media) continue
      const owner = character.owner ? await getUserDisplay(character.owner) : null
      cards.push([
        character.name,
        `${character.album}\nValor: ${formatMoney(character.value)}\nDueño: ${owner?.label || 'Disponible'}`,
        media,
        [],
        [],
        [],
        [],
      ])
    } catch (error) {
      console.warn(`[MUDAE] Se omite la imagen de ${character.name} en el carrusel:`, error?.message || error)
    }
  }
  if (cards.length < 2) return conn.reply(m.chat, 'No hay al menos dos imágenes disponibles para armar el carrusel.', m)
  return conn.sendCarousel(m.chat, title, 'Ordenados por valor · máximo 10 personajes', 'JOA-KING · Mudae', cards, m)
}

const getReactionSender = (conn, update) => {
  const reactionKey = update?.reaction?.key
  if (reactionKey?.fromMe) return ''
  const candidate = reactionKey?.participant || (
    reactionKey?.remoteJid && !reactionKey.remoteJid.endsWith('@g.us')
      ? reactionKey.remoteJid
      : ''
  )
  if (typeof candidate !== 'string' || !candidate || candidate.endsWith('@g.us')) return ''
  const botJids = [
    conn.user?.jid,
    conn.user?.id,
    conn.user?.lid,
    conn.decodeJid?.(conn.user?.jid),
    conn.decodeJid?.(conn.user?.id),
    conn.decodeJid?.(conn.user?.lid),
  ].filter(Boolean).map(normalizeJid)
  const senderJids = [candidate, conn.decodeJid?.(candidate)].filter(Boolean).map(normalizeJid)
  if (senderJids.some((jid) => botJids.includes(jid))) return ''
  return senderJids[0] || ''
}

const getActiveSpellHolder = (state, spellId, now = Date.now()) => {
  const holder = state.spellHolders?.[spellId]
  return holder && Number(holder.expiresAt) > now ? holder : null
}

const getRollLimitFor = (state, jid, now = Date.now()) => {
  const purchased = Math.min(MUDAE_CONFIG.ROLL_PURCHASE_LIMIT - MUDAE_CONFIG.ROLL_LIMIT, Math.max(0, Number(state.extraRollCapacity?.[jid]) || 0))
  const boleto = Object.values(state.spellHolders || {}).some((holder) =>
    holder?.spellId === 'boleto-rw' && Number(holder.expiresAt) > now && normalizeJid(holder.jid) === jid
  )
  return MUDAE_CONFIG.ROLL_LIMIT + purchased + (boleto ? 5 : 0)
}

const pruneBonusRollCredits = (state, jid, now = Date.now()) => {
  const expirations = Array.isArray(state.bonusRollExpirations?.[jid])
    ? state.bonusRollExpirations[jid].map(Number).filter(Number.isFinite).sort((left, right) => left - right)
    : []
  const active = expirations.filter((expiresAt) => expiresAt > now)
  const expiredCount = expirations.length - active.length
  const hadExpirationEntry = Array.isArray(state.bonusRollExpirations?.[jid])
  const changed = expiredCount > 0 || (hadExpirationEntry && active.length !== state.bonusRollExpirations[jid].length)
  if (expiredCount) {
    state.bonusRollCredits ||= {}
    state.bonusRollCredits[jid] = Math.max(0, Number(state.bonusRollCredits[jid] || 0) - expiredCount)
    if (!state.bonusRollCredits[jid]) delete state.bonusRollCredits[jid]
  }
  state.bonusRollExpirations ||= {}
  if (active.length) state.bonusRollExpirations[jid] = active
  else delete state.bonusRollExpirations[jid]
  return changed
}

const getAvailableBonusClaim = (state, jid, now = Date.now()) => {
  const spellCredits = (state.spellClaimCredits?.[jid] || []).filter((credit) => Number(credit.expiresAt) > now)
  const stolenCredits = (state.stolenClaimCredits?.[jid] || []).filter((credit) => Number(credit.expiresAt) > now)
  state.spellClaimCredits ||= {}
  state.stolenClaimCredits ||= {}
  if (spellCredits.length) state.spellClaimCredits[jid] = spellCredits
  else delete state.spellClaimCredits[jid]
  if (stolenCredits.length) state.stolenClaimCredits[jid] = stolenCredits
  else delete state.stolenClaimCredits[jid]
  const availableSpell = spellCredits.find((credit) => Number(credit.availableAt) <= now)
  const availableStolen = stolenCredits.find((credit) => Number(credit.availableAt || 0) <= now)
  const regular = Number(state.bonusClaimCredits?.[jid] || 0) > 0
  return { spellCredits, stolenCredits, availableSpell, availableStolen, regular, available: Boolean(availableSpell || availableStolen || regular) }
}

const activateSpellCard = (state, spell, jid, now) => {
  const duration = spell.spell === 'recompensa-claim' ? 12 * 60 * 60 * 1000
    : spell.spell === 'liberacion-generosa' ? 12 * 60 * 60 * 1000
      : spell.spell === 'anticlaim' ? 3 * 60 * 60 * 1000
        : spell.spell === 'exclusion-album' ? 30 * 60 * 1000
      : SPELL_DURATION_DAY
  const holder = { spellId: spell.spell, jid, claimedAt: now, expiresAt: now + duration }
  state.spellHolders[spell.id] = holder
  if (spell.spell === 'reclamo-extra') {
    state.spellClaimCredits[jid] ||= []
    state.spellClaimCredits[jid].push(
      { availableAt: now, expiresAt: now + SPELL_DURATION_DAY },
      { availableAt: now + 12 * 60 * 60 * 1000, expiresAt: now + SPELL_DURATION_DAY },
    )
  }
  return holder
}

const processReaction = async (conn, update) => {
  const primaryJid = normalizeJid(global.conn?.user?.jid)
  if (primaryJid && normalizeJid(conn?.user?.jid) !== primaryJid) return
  const groupId = update?.key?.remoteJid
  const messageId = update?.key?.id
  const reactionText = String(update?.reaction?.text || '').replace(/\uFE0F/g, '')
  const userJid = getReactionSender(conn, update)
  if (!isGroupJid(groupId) || !messageId || !userJid) return

  await withGroupLock(groupId, async () => {
    const pendingImportKey = `${groupId}:${messageId}`
    const pendingImport = pendingSearchedCharacterImports.get(pendingImportKey)
    if (pendingImport) {
      if (pendingImport.expiresAt <= Date.now()) {
        pendingSearchedCharacterImports.delete(pendingImportKey)
      } else if (pendingImport.requester === userJid && !pendingImport.processing && reactionText === '❤') {
        pendingImport.processing = true
        try {
          const imported = await importSearchedCharacters({
            album: pendingImport.album,
            names: pendingImport.names,
            createAlbum: true,
          })
          if (!imported.added) {
            await conn.sendMessage(groupId, {
              text: `No se agregó ningún personaje: todos ya existen o fueron eliminados anteriormente. El álbum *${pendingImport.album}* no se creó.`,
            })
          } else {
            await conn.sendMessage(groupId, {
              text: `✅ *ÁLBUM CARGADO*\n📚 *${imported.album}*\n🎴 ${imported.added}/${pendingImport.names.length} personajes agregados sin imagen.${imported.renamed ? `\n✏️ ${imported.renamed} nombre(s) se diferenciaron por coincidir con personajes existentes.` : ''}${imported.skipped ? `\n⏭️ ${imported.skipped} omitido(s) por duplicados o eliminaciones anteriores.` : ''}\nUsa %pjsimg + ${imported.album} para verlos y %imgp <nombre> para agregar imágenes.`,
            })
          }
        } catch (error) {
          console.error('[MUDAE] No se pudieron ingresar los personajes al nuevo álbum:', error?.stack || error)
          await conn.sendMessage(groupId, { text: `No se pudieron ingresar los personajes en *${pendingImport.album}*.\n> ${error.message}` })
        } finally {
          pendingSearchedCharacterImports.delete(pendingImportKey)
        }
        return
      }
    }

    const imageSessionEntry = imageSearchSessions.get(`${groupId}:${messageId}`)
    if (imageSessionEntry) {
      const { session: imageSession, index: imageIndex } = imageSessionEntry
      if (imageSession.expiresAt <= Date.now()) {
        clearImageSearchSession(imageSession)
        return
      }
      if (imageSession.requester !== userJid || imageSession.processing) return
      if (reactionText === '😂') {
        imageSession.index += 1
        if (imageSession.index >= imageSession.images.length) {
          await conn.sendMessage(groupId, { text: 'No quedan más imágenes para esa búsqueda; todavía puedes guardar cualquiera de las imágenes mostradas durante el minuto.' })
          return
        }
        imageSession.processing = true
        try {
          await sendImageSearchResult(conn, imageSession)
        } catch (error) {
          console.error('[MUDAE] No se pudo enviar la siguiente imagen sugerida:', error?.stack || error)
          await conn.sendMessage(groupId, { text: `No se pudo mostrar la siguiente imagen.\n> ${error.message}` })
        } finally {
          imageSession.processing = false
        }
        return
      }
      if (reactionText !== '❤') return

      imageSession.processing = true
      try {
        const state = await loadState(groupId)
        const catalog = await loadCatalog()
        const pending = catalog.pendingImageCharacters.find((character) => character.id === imageSession.characterId)
        if (!pending) {
          clearImageSearchSession(imageSession)
          await conn.sendMessage(groupId, { text: `*${imageSession.name}* ya no está pendiente de imagen.` })
          return
        }
        const imageUrl = imageSession.images[imageIndex]?.image_large_url ||
          imageSession.images[imageIndex]?.image_medium_url ||
          imageSession.images[imageIndex]?.image_small_url
        const uploaded = await uploadRemoteMudaeImage(imageUrl, `${imageSession.album}-${imageSession.name}`)
        await savePendingCharacterImage(state, pending.id, uploaded, userJid)
        imageSearchCooldowns.set(imageCooldownKey(state, userJid), Date.now())
        const contribution = recordAcceptedImageContribution(state, userJid)
        await saveState(state)
        clearImageSearchSession(imageSession)
        await conn.sendMessage(groupId, {
          text: `✅ *IMAGEN AGREGADA*\n🎴 *${pending.name}* · ${pending.album}\nYa aparece en el catálogo y puede salir en los rolls. Esperá ${formatSpellWait(getImageCooldownMs(state))} para volver a usar %imgp o %addimg.${formatImageContributionReward(contribution, userJid)}`,
          mentions: [userJid],
        })
      } catch (error) {
        imageSession.processing = false
        console.error('[MUDAE] No se pudo guardar la imagen sugerida:', error?.stack || error)
        await conn.sendMessage(groupId, { text: `No se pudo guardar la imagen.\n> ${error.message}` })
      }
      return
    }

    const state = await loadState(groupId)
    const now = Date.now()
    const rollIndex = state.activeRolls.findIndex((item) => item.messageId === messageId)
    const roll = rollIndex >= 0 ? state.activeRolls[rollIndex] : null
    const currencyEmoji = String(roll?.diamondDrop?.emoji || state.currency?.emoji || '💎').replace(/\uFE0F/g, '')
    if (roll?.diamondDrop && reactionText === currencyEmoji) {
      if (roll.expiresAt <= now) {
        state.activeRolls.splice(rollIndex, 1)
        await saveState(state)
        return
      }
      const tier = roll.diamondDrop.tier || ({ '🟠': 'orange', '🟢': 'green', '🔵': 'blue' })[roll.diamondDrop.color]
      const energyStatus = getDiamondEnergy(state, userJid, tier, now)
      if (!energyStatus || energyStatus.energy.charges <= 0) {
        const notifiedUsers = Array.isArray(roll.energyNotified) ? roll.energyNotified : (roll.energyNotified = [])
        if (!notifiedUsers.includes(userJid)) {
          notifiedUsers.push(userJid)
          await conn.sendMessage(groupId, {
            text: `🔋 @${userJid.split('@')[0]}, no pudiste reclamar la energía ${energyStatus?.config.emoji || roll.diamondDrop.color}: ya no te quedan cargas de ese color. Revisá %kiosko para ver cuándo recarga.`,
            mentions: [userJid],
          })
        }
        if (energyStatus?.changed || notifiedUsers.includes(userJid)) await saveState(state)
        return
      }
      energyStatus.energy.charges -= 1
      state.wallets = state.wallets || {}
      state.wallets[userJid] = Number(state.wallets[userJid] || 0) + Number(roll.diamondDrop.amount || 0)
      const amount = Number(roll.diamondDrop.amount || 0)
      state.activeRolls.splice(rollIndex, 1)
      await saveState(state)
      await conn.sendMessage(groupId, {
        text: `@${userJid.split('@')[0]} reclamó *${amount} ${roll.diamondDrop.name || state.currency.name}* ${energyStatus.config.emoji}.`,
        mentions: [userJid],
      })
      return
    }
    if (roll?.diamondDrop && reactionText === '❤') return
    if (reactionText !== '❤') return
    if (!state.enabled || !roll || roll.expiresAt <= now) {
      const remainingRolls = state.activeRolls.filter((item) => item.expiresAt > now)
      if (remainingRolls.length !== state.activeRolls.length) {
        state.activeRolls = remainingRolls
        await saveState(state)
      }
      return
    }
    const spell = SPELL_BY_ID.get(roll.characterId)
    const character = spell ? null : state.characters.find((item) => item.id === roll.characterId)
    if (!spell && (!character || character.owner)) {
      state.activeRolls.splice(rollIndex, 1)
      await saveState(state)
      return
    }
    const claimPenaltyUntil = Number(state.claimPenalties?.[userJid] || 0)
    if (claimPenaltyUntil > now) {
      await conn.sendMessage(groupId, {
        text: `⛔ @${userJid.split('@')[0]}, no podés reclamar cartas ni personajes por ${formatSpellWait(claimPenaltyUntil - now)}.`,
        mentions: [userJid],
      })
      return
    }
    const claimAvailableAt = Number(state.claimCooldowns[userJid] || 0)
    const bonusClaimCredits = Number(state.bonusClaimCredits[userJid] || 0)
    const extraClaims = getAvailableBonusClaim(state, userJid, now)
    if (!spell && claimAvailableAt > now && !extraClaims.available) return

    if (spell) {
      if (getActiveSpellHolder(state, spell.id, now)) return
      state.wallets ||= {}
      const spellClaimCost = MUDAE_CONFIG.SPELL_CLAIM_COST
      if (Number(state.wallets[userJid] || 0) < spellClaimCost) {
        await conn.sendMessage(groupId, {
          text: `✨ @${userJid.split('@')[0]}, para reclamar ${spell.name} necesitás ${spellClaimCost} ${state.currency.emoji} ${state.currency.name}. La carta seguirá disponible hasta que venza.`,
          mentions: [userJid],
        })
        return
      }
      state.wallets[userJid] = Number(state.wallets[userJid] || 0) - spellClaimCost
      activateSpellCard(state, spell, userJid, now)
      state.activeRolls.splice(rollIndex, 1)
      await saveState(state)
      await conn.sendMessage(groupId, {
        text: `✨ *¡Hechizo reclamado!*\n\n${spell.name}\n📜 *Efecto:* ${spell.effect}\n💡 *Cómo usarlo:* ${spell.usage}\n💰 *Costo:* ${spellClaimCost} ${state.currency.emoji} ${state.currency.name}\n🎟️ Este reclamo no consume tus reclamos normales.\n\n👤 @${userJid.split('@')[0]} ya lo tiene activo.`,
        mentions: [userJid],
      })
      return
    }

    const protector = Object.entries(state.spellHolders || {}).find(([spellId, holder]) =>
      SPELL_BY_ID.get(spellId)?.spell === 'anticlaim' && Number(holder.expiresAt) > now &&
      normalizeJid(holder.jid) !== userJid && state.users?.[holder.jid]?.wishlist?.includes(character.id)
    )
    if (protector) {
      const [, holder] = protector
      state.activeRolls.splice(rollIndex, 1)
      await saveState(state)
      await conn.sendMessage(groupId, {
        text: `🛡️ @${userJid.split('@')[0]} no pudo reclamar *${character.name}*: @${holder.jid.split('@')[0]} tiene activo el amuleto anticlaim por ${formatSpellWait(holder.expiresAt - now)}. El personaje vuelve a quedar libre.`,
        mentions: [userJid, holder.jid],
      })
      return
    }

    character.owner = userJid
    character.claimedAt = now
    if (dragonBallIdSet.has(character.id)) {
      character.dragonBallClaimedBy = userJid
      state.dragonBallVotes = {}
    }
    state.claimantAliases = state.claimantAliases || {}
    const knownAliases = new Set([userJid, ...(state.claimantAliases[userJid] || [])])
    let participants = conn.chats?.[groupId]?.metadata?.participants || []
    if (!participants.length && typeof conn.groupMetadata === 'function') {
      try {
        participants = (await conn.groupMetadata(groupId))?.participants || []
      } catch (error) {
        console.warn(`[MUDAE] No se pudieron guardar alias de ${userJid}:`, error?.message || error)
      }
    }
    const claimantParticipant = participants.find((participant) =>
      [participant.id, participant.jid, participant.lid, participant.phoneNumber]
        .some((identity) => normalizeUserAlias(identity) === userJid)
    )
    for (const identity of [claimantParticipant?.id, claimantParticipant?.jid, claimantParticipant?.lid, claimantParticipant?.phoneNumber]) {
      const normalized = normalizeUserAlias(identity)
      if (normalized) knownAliases.add(normalized)
    }
    state.claimantAliases[userJid] = [...knownAliases]
    const usedBonusClaim = extraClaims.available
    const groupMetadata = conn.chats?.[groupId]?.metadata
    const claimantAliases = getIdentityAliases(state, userJid, groupMetadata)
    const wishersAtRoll = [...new Set((Array.isArray(roll.wishers) ? roll.wishers : []).map(normalizeJid).filter(Boolean))]
    const wasWishedByClaimant = wishersAtRoll.some((wisher) =>
      [...getIdentityAliases(state, wisher, groupMetadata)].some((alias) => claimantAliases.has(alias))
    )
    const wishlistBonus = wasWishedByClaimant
      ? 50 + 25 * Math.max(0, wishersAtRoll.length - 1)
      : 0
    if (wishlistBonus) {
      state.wallets = state.wallets || {}
      state.wallets[userJid] = Number(state.wallets[userJid] || 0) + wishlistBonus
    }
    let nextClaimCount = Number(state.claimCounts[userJid] || 0)
    if (usedBonusClaim) {
      if (extraClaims.availableSpell) {
        state.spellClaimCredits[userJid].splice(state.spellClaimCredits[userJid].indexOf(extraClaims.availableSpell), 1)
        if (!state.spellClaimCredits[userJid].length) delete state.spellClaimCredits[userJid]
      } else if (extraClaims.availableStolen) {
        state.stolenClaimCredits[userJid].splice(state.stolenClaimCredits[userJid].indexOf(extraClaims.availableStolen), 1)
        if (!state.stolenClaimCredits[userJid].length) delete state.stolenClaimCredits[userJid]
      } else {
        state.bonusClaimCredits[userJid] = bonusClaimCredits - 1
        if (!state.bonusClaimCredits[userJid]) delete state.bonusClaimCredits[userJid]
      }
    } else {
      nextClaimCount = (claimAvailableAt > 0 ? 0 : nextClaimCount) + 1
      state.claimCounts[userJid] = nextClaimCount
      if (nextClaimCount >= MUDAE_CONFIG.CLAIM_LIMIT) {
        state.claimCooldowns[userJid] = now + MUDAE_CONFIG.CLAIM_COOLDOWN
      } else if (claimAvailableAt > 0) {
        delete state.claimCooldowns[userJid]
      }
    }
    const remainingExtraClaims = getAvailableBonusClaim(state, userJid, now)
    const extraClaimsLeft = Number(state.bonusClaimCredits[userJid] || 0) +
      remainingExtraClaims.spellCredits.length + remainingExtraClaims.stolenCredits.length
    const rewardSpell = Object.values(state.spellHolders || {}).find((holder) =>
      holder?.spellId === 'recompensa-claim' && Number(holder.expiresAt) > now && normalizeJid(holder.jid) === userJid
    )
    const rewardSpellBonus = rewardSpell ? 10 : 0
    if (rewardSpell) {
      state.wallets ||= {}
      state.wallets[userJid] = Number(state.wallets[userJid] || 0) + rewardSpellBonus
    }
    const inactivityReleaseAt = markPlayerMudaeActivity(state, userJid, now)
    state.activeRolls.splice(rollIndex, 1)
    await saveState(state)
    if (inactivityReleaseAt) schedulePlayerInactivityRelease(conn, groupId, userJid, inactivityReleaseAt)
    await refreshDragonBallSetExpiry(conn, groupId, state)

    const name = await getDisplayName(conn, userJid)
    await conn.sendMessage(groupId, {
      text: `🎉 *¡Reclamado!*\n\n🎴 *${character.name}*\n📚 ${character.album} · ${formatMoney(character.value)}\n👑 @${userJid.split('@')[0]}${wishlistBonus ? `\n💎 Bonus wishlist: +${wishlistBonus} ${state.currency.name}.` : ''}${rewardSpellBonus ? `\n🪙 Recompensa por claim: +${rewardSpellBonus} ${state.currency.name}.` : ''}${usedBonusClaim ? `\n✨ Usaste un reclamo extra; te quedan ${extraClaimsLeft} extra(s) vigente(s).` : nextClaimCount >= MUDAE_CONFIG.CLAIM_LIMIT ? '\n⏳ Agotaste tus 2 reclamos; podés reclamar de nuevo en 1 hora.' : ''}`,
      mentions: [userJid],
    })
    console.log(`[MUDAE] ${character.id} reclamado por ${userJid} en ${groupId} (${name})`)
  })
}

const registerReactionListener = (conn) => {
  const primaryJid = normalizeJid(global.conn?.user?.jid)
  if (primaryJid && normalizeJid(conn?.user?.jid) !== primaryJid) return
  if (!conn?.ev?.on || conn[reactionListenerSymbol]) return
  conn[reactionListenerSymbol] = true
  conn.ev.on('messages.reaction', async (updates) => {
    for (const update of updates || []) {
      try {
        const activePlugin = global.plugins?.['mudae.js']
        await (activePlugin?.processReaction || processReaction)(conn, update)
      } catch (error) {
        console.error('[MUDAE] Error procesando una reacción:', error?.stack || error)
      }
    }
  })
}

const handler = async (m, { conn, text, command, isOwner, isROwner, isAdmin, usedPrefix, groupMetadata }) => {
  if (String(command || '').toLowerCase() === 'edit' && /^canalmsg(?:\s|$)/i.test(String(text || '').trim())) return
  if (!requireGroup(m)) return conn.reply(m.chat, 'Los comandos de Mudae solo funcionan en grupos.', m)
  registerReactionListener(conn)
  try {
    await refreshDragonBallSetExpiry(conn, m.chat)
  } catch (error) {
    console.error('[MUDAE] No se pudo revisar el vencimiento de las esferas:', error?.stack || error)
  }

  const commandName = String(command || '').toLowerCase()
  // Let the group theme plugin handle its own list subcommands, even while Mudae is disabled.
  if (commandName === 'list' && normalizeMudaeIdentity(text) !== 'mudae hechizos') return
  const canonicalAlias = Object.fromEntries([
    ...handler.command.filter((name) => name.endsWith('pj')).map((name) => [name.slice(0, -1), name]),
    ['tradepj', 'cambiarpj'], ['vp', 'verpj'], ['pjs2', 'pjs'], ['ainfo2', 'ainfo'], ['bankm', 'banm'], ['bancom', 'banm'], ['bm', 'banm'],
  ])
  const resolvedCommand = canonicalAlias[commandName] || commandName
  const action = resolvedCommand === 'wishl' ? 'wishlist'
    : resolvedCommand === 'wishr' ? 'wishremove'
      : resolvedCommand === 'aprobarpj' ? 'aceptarpj'
        : resolvedCommand === 'denegarpj' ? 'denegarpj'
          : resolvedCommand === 'denegarb' ? 'denegaralb'
            : resolvedCommand
  const actor = getActorJid(m)
  try {
    await withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const nextReleaseAt = markPlayerMudaeActivity(current, actor)
      await saveState(current)
      if (current.enabled && nextReleaseAt) schedulePlayerInactivityRelease(conn, m.chat, actor, nextReleaseAt)
      else schedulePlayerInactivityRelease(conn, m.chat, actor, 0)
    })
  } catch (error) {
    console.error('[MUDAE] No se pudo actualizar la actividad del jugador:', error?.stack || error)
  }
  let ownerAccess
  const hasOwnerAccess = async () => {
    if (ownerAccess === undefined) {
      ownerAccess = Boolean(isOwner || isROwner)
      if (!ownerAccess) ownerAccess = await isRegisteredMudaeOwner(conn, m.chat, actor)
    }
    return ownerAccess
  }

  if (action === 'juntaresf') {
    const targets = await getMentionedJids(m, conn, text)
    if (targets.length !== 1) return conn.reply(m.chat, `Uso: *${usedPrefix}juntaresf @persona*. La persona elegida ya debe tener al menos una esfera.`, m)
    const targetJid = normalizeJid(targets[0])

    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      if (!current.enabled) return conn.reply(m.chat, 'Mudae esta desactivado en este grupo.', m)
      const { spheres, claimed, complete } = getDragonBallSetStatus(current)
      if (!complete) return conn.reply(m.chat, `Para votar tienen que estar reclamadas las 7 esferas. Ahora hay ${claimed}/7.`, m)

      if (!spheres.some((sphere) => normalizeJid(sphere.owner) === targetJid)) {
        return conn.reply(m.chat, 'Solo puedes elegir a alguien que ya tenga al menos una esfera del dragon.', m)
      }

      const votes = pruneDragonBallVotes(current, spheres)
      const ownedSpheres = spheres.filter((sphere) => normalizeJid(sphere.owner) === actor)
      if (!ownedSpheres.length) return conn.reply(m.chat, 'Necesitas tener una esfera para votar.', m)

      let sphereToVote = ownedSpheres.find((sphere) => !votes[sphere.id])
      let changingVote = false
      if (!sphereToVote && Object.keys(votes).length === dragonBallCharacters.length) {
        const oldestOwnVote = Object.entries(votes)
          .filter(([, vote]) => normalizeJid(vote.voter) === actor)
          .sort((a, b) => Number(a[1].votedAt || 0) - Number(b[1].votedAt || 0))[0]
        if (oldestOwnVote) {
          sphereToVote = ownedSpheres.find((sphere) => sphere.id === oldestOwnVote[0])
          changingVote = Boolean(sphereToVote)
        }
      }
      if (!sphereToVote) {
        const ownVotes = ownedSpheres.filter((sphere) => votes[sphere.id]).length
        return conn.reply(m.chat, `Ya usaste tus ${ownVotes} voto(s), uno por cada esfera que tienes.`, m)
      }

      votes[sphereToVote.id] = { voter: actor, target: targetJid, votedAt: Date.now() }
      const tally = getDragonBallVoteTally(votes)
      const voteCount = Object.keys(votes).length
      const eligible = Object.entries(tally)
        .map(([jid, count]) => ({
          jid,
          count,
          sphereCount: spheres.filter((sphere) => normalizeJid(sphere?.owner) === normalizeJid(jid)).length,
          threshold: getDragonBallVoteThreshold(spheres, jid),
        }))
        .filter(({ count, threshold }) => count >= threshold)
      const highestEligibleVotes = Math.max(0, ...eligible.map(({ count }) => count))
      const winners = eligible.filter(({ count }) => count === highestEligibleVotes)

      if (winners.length === 1) {
        const winner = winners[0].jid
        for (const sphere of spheres) {
          sphere.owner = winner
          sphere.claimedAt = Date.now()
          delete current.marketplace[sphere.id]
        }
        current.dragonBallVotes = {}
        await saveState(current)
        await refreshDragonBallSetExpiry(conn, m.chat, current)
        return conn.sendMessage(m.chat, {
          text: `🐉 ¡Acuerdo listo! @${winner.split('@')[0]} obtuvo las 7 esferas con ${winners[0].count} voto(s); ya tenía ${winners[0].sphereCount}.`,
          mentions: [winner],
        }, { quoted: m })
      }

      await saveState(current)
      const tallyText = Object.entries(tally)
        .sort((a, b) => b[1] - a[1])
        .map(([jid, count]) => `@${jid.split('@')[0]}: ${count}/${getDragonBallVoteThreshold(spheres, jid)}`)
        .join(' · ')
      const note = voteCount === dragonBallCharacters.length
        ? 'No se alcanzó el umbral. Puedes repetir el comando para cambiar uno de tus votos.'
        : 'Cada esfera que ya tiene el destinatario baja su umbral: al alcanzarlo, recibe las 7 sin esperar más votos.'
      return conn.sendMessage(m.chat, {
        text: `Voto registrado con *${sphereToVote.name}*${changingVote ? ' (actualizado)' : ''}. Esferas votadas: *${voteCount}/7*.\n${tallyText}\n\n${note}`,
        mentions: Object.keys(tally),
      }, { quoted: m })
    })
  }

  if (action === 'omoverpj') {
    const phoneJid = await resolvePhoneJid(conn, m.chat, actor)
    if (getPhoneNumber(phoneJid || actor) !== '5493513117202') {
      return conn.reply(m.chat, 'Solo el owner principal +5493513117202 puede mover personajes con este comando.', m)
    }
    const textWithoutRecipient = String(text || '').replace(/@\d{7,16}/g, '').replace(/\+\s*$/g, '').trim()
    const parts = parseMudaeParts(textWithoutRecipient, 2)
    if (!parts) return conn.reply(m.chat, `Uso: ${usedPrefix}omoverpj <álbum> + <personaje> [@persona]\nSi no mencionás a nadie, el personaje se mueve a tu cuenta.`, m)
    const mentions = await getMentionedJids(m, conn, text)
    const textualMention = /@(\d{7,16})/.exec(String(text || ''))?.[1]
    const recipient = normalizeJid(mentions[0] || (textualMention ? `${textualMention}@s.whatsapp.net` : actor))
    if (!recipient) return conn.reply(m.chat, 'No pude identificar a quién asignar el personaje.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const matches = current.characters.filter((item) =>
        normalizeMudaeIdentity(item.album) === normalizeMudaeIdentity(parts[0]) &&
        normalizeMudaeIdentity(item.name) === normalizeMudaeIdentity(parts[1])
      )
      if (matches.length > 1) return conn.reply(m.chat, 'Hay personajes repetidos en ese álbum; no cambié ningún propietario.', m)
      const character = matches[0]
      if (!character) {
        return conn.reply(m.chat, `No encontré *${parts[1]}* en el álbum *${parts[0]}* de este grupo.`, m)
      }
      if (dragonBallIdSet.has(character.id)) return conn.reply(m.chat, dragonBallSaleInstructions(usedPrefix), m)
      if (isMascotProtected(current, character)) {
        return conn.reply(m.chat, `*${character.name}* tiene protección activa como mascota y no se puede mover hasta que venza.`, m)
      }
      character.owner = recipient
      character.claimedAt = Date.now()
      const inactivityReleaseAt = markPlayerMudaeActivity(current, recipient)
      delete current.marketplace[character.id]
      current.activeRolls = current.activeRolls.filter((roll) => roll.characterId !== character.id)
      await saveState(current)
      if (inactivityReleaseAt) schedulePlayerInactivityRelease(conn, m.chat, recipient, inactivityReleaseAt)
      return conn.sendMessage(m.chat, {
        text: `🛠️ *PERSONAJE MOVIDO*\n🎴 *${character.name}* — ${character.album}\n👑 Ahora pertenece a @${recipient.split('@')[0]}.`,
        mentions: [recipient],
      }, { quoted: m })
    }).catch((error) => {
      console.error('[MUDAE] No se pudo mover el personaje:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo mover el personaje.\n> ${error.message}`, m)
    })
  }

  if (action === 'addimgdragon') {
    if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede cambiar las imágenes de las esferas del dragón.', m)
    const number = /^([1-7])$/.exec(String(text || '').trim())?.[1]
    if (!number) return conn.reply(m.chat, `Indica la estrella del 1 al 7.\n> Ejemplo: ${usedPrefix}addimgdragon 1`, m)
    const sphere = dragonBallCharacters[Number(number) - 1]
    const imageMessage = getMudaeImage(m)
    if (!imageMessage) {
      return conn.reply(m.chat, `Responde a una imagen con ${usedPrefix}addimgdragon ${number}, o envíala junto con el comando.`, m)
    }

    try {
      const media = await downloadMudaeImage(imageMessage, conn)
      return await withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        await withCatalogLock(async () => {
          const catalog = await loadCatalog()
          const identity = makeCharacterIdentity(sphere.album, sphere.name)
          const duplicate = catalog.characters.find((character) =>
            character.id !== sphere.id && makeCharacterIdentity(character.album, character.name) === identity
          )
          if (duplicate) throw new Error(`Ya existe otro personaje llamado *${sphere.name}* en el álbum *${sphere.album}*.`)
          const index = catalog.characters.findIndex((character) => character.id === sphere.id)
          const existing = index >= 0 ? catalog.characters[index] : null
          if (existing && makeCharacterIdentity(existing.album, existing.name) !== identity) {
            throw new Error(`El ID ${sphere.id} ya pertenece a otro personaje del catálogo.`)
          }
          const localMediaPath = await storeLocalMudaeMedia(sphere.id, media)
          addCatalogAlbum(catalog, sphere.album)
          const updated = normalizeCatalogCharacter({
            ...existing,
            ...sphere,
            imageUrl: existing?.imageUrl || '',
            localMediaPath,
            mediaType: 'image',
          })
          if (index >= 0) catalog.characters[index] = updated
          else catalog.characters.push(updated)
          catalog.deletedCharacterIds = catalog.deletedCharacterIds.filter((id) => id !== sphere.id)
          await saveCatalog(catalog)
          syncStateWithCatalog(current, catalog)
        })
        await saveState(current)
        return conn.reply(m.chat, `🐉 Imagen guardada en Mudae: *${sphere.name}*.\nYa aparece en el álbum *${sphere.album}*.`, m)
      })
    } catch (error) {
      console.error('[MUDAE] No se pudo guardar la imagen de una esfera:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo guardar la imagen de la esfera.\n> ${error.message}`, m)
    }
  }

  if (action === 'addimgshen') {
    if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede cambiar la imagen de Shenlong.', m)
    const imageMessage = getMudaeImage(m)
    if (!imageMessage) {
      return conn.reply(m.chat, `Responde a una imagen con ${usedPrefix}addimgshen, o envíala junto con el comando.`, m)
    }
    try {
      const media = await downloadMudaeImage(imageMessage, conn)
      await storeLocalMudaeMedia('shenlong', media)
      return conn.reply(m.chat, '🐉 Imagen de Shenlong guardada para los deseos de Mudae.', m)
    } catch (error) {
      console.error('[MUDAE] No se pudo guardar la imagen de Shenlong:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo guardar la imagen de Shenlong.\n> ${error.message}`, m)
    }
  }

  if (action === 'shenlong') {
    const request = /^(libertad|admirar|riqueza|bendici[oó]n)(?:\s+([\s\S]*))?$/i.exec(String(text || '').trim())
    if (!request) return conn.reply(m.chat, `Usa *${usedPrefix}shenlong libertad <personaje>*, *admirar <nombre exacto>*, *riqueza [@usuarios]* o *bendicion [@usuario]*.`, m)
    const wish = normalizeMudaeIdentity(request[1])
    const targetName = String(request[2] || '').replace(/^\+\s*/, '').trim()
    if (!targetName) return conn.reply(m.chat, `Indica el nombre exacto del personaje. Ejemplo: *${usedPrefix}shenlong ${wish} Nombre del personaje*`, m)

    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      if (!current.enabled) return conn.reply(m.chat, 'Mudae esta desactivado en este grupo.', m)
      const spheres = dragonBallCharacters.map((sphere) =>
        current.characters.find((character) => character.id === sphere.id)
      )
      const missing = spheres.filter((sphere) => !sphere || normalizeJid(sphere.owner) !== actor)
      if (missing.length) {
        const names = dragonBallCharacters.filter((_, index) =>
          !spheres[index] || normalizeJid(spheres[index].owner) !== actor
        ).map((sphere) => sphere.name)
        return conn.reply(m.chat, `A Shenlong todavia le faltan ${missing.length} de las 7 esferas.\nFaltan: ${names.join(', ')}`, m)
      }

      if (wish === 'riqueza' || wish === 'bendicion') {
        const recipientInput = String(request[2] || '').trim()
        if (recipientInput.includes(',')) return conn.reply(m.chat, 'Separa los usuarios con +; no uses comas.', m)
        const mentionJids = [...new Set((await m.mentionedJid || []).map(normalizeJid).filter(Boolean))]
        const tokens = recipientInput ? recipientInput.split('+').map((token) => token.trim()).filter(Boolean) : []
        if (wish === 'bendicion' && tokens.length > 1) return conn.reply(m.chat, 'La bendicion solo acepta una persona.', m)
        const recipients = []
        let mentionIndex = 0
        for (const token of tokens) {
          if (/^@me$/i.test(token)) {
            recipients.push(actor)
            continue
          }
          if (!/@[\w.+-]+/.test(token)) return conn.reply(m.chat, `No pude identificar a *${token}*. Menciona a cada persona y sepáralas con +.`, m)
          const jid = mentionJids[mentionIndex++]
          if (!jid) return conn.reply(m.chat, `No pude resolver la mención *${token}*.`, m)
          recipients.push(jid)
        }
        const targets = [...new Set(recipients.length ? recipients : [actor])]
        let wishText
        let wishMentions = []
        if (wish === 'riqueza') {
          const base = Math.floor(1500 / targets.length)
          let remainder = 1500 - base * targets.length
          const changes = targets.map((jid) => ({
            jid,
            delta: base + (remainder-- > 0 ? 1 : 0),
          }))
          current.wallets ||= {}
          for (const change of changes) {
            current.wallets[change.jid] = Number(current.wallets[change.jid] || 0) + change.delta
          }
          const names = await Promise.all(targets.map((jid) => getDisplayName(conn, jid)))
          wishText = `Shenlong concedió el deseo: entregó 1500 ${current.currency.name} entre ${targets.map((jid, index) => `*${names[index]}* (+${changes[index].delta})`).join(', ')}.`
          wishMentions = targets
        } else {
          const targetJid = targets[0]
          const owned = current.characters.filter((character) => normalizeJid(character.owner) === targetJid)
          if (!owned.length) return conn.reply(m.chat, 'Esa persona no tiene personajes de Mudae para bendecir.', m)
          const updated = await updateCatalogCharacterValues(current, owned.map((character) => character.id), 17)
          const totalIncrease = updated.length * 17
          const name = await getDisplayName(conn, targetJid)
          wishText = `Shenlong bendijo a *${name}*: sus ${updated.length} personajes subieron 17 de valor cada uno, un total de *${totalIncrease}*. Valor acumulado: ${formatMoney(updated.reduce((sum, character) => sum + Number(character.value || 0), 0))}.`
          wishMentions = [targetJid]
        }

        const protectedSpheres = []
        for (const sphere of spheres) {
          if (isMascotProtected(current, sphere)) {
            protectedSpheres.push(sphere.name)
            continue
          }
          sphere.owner = null
          delete sphere.claimedAt
          delete sphere.dragonBallClaimedBy
          delete current.marketplace[sphere.id]
        }
        current.dragonBallSet = null
        current.dragonBallVotes = {}
        current.dragonBallExpiryNotice = null
        scheduleDragonBallSetExpiry(conn, m.chat, 0)
        current.activeRolls = current.activeRolls.filter((roll) => !dragonBallIdSet.has(roll.characterId))
        await saveState(current)
        const protectedNote = protectedSpheres.length
          ? `\nLas mascotas protegidas conservaron estas esferas: ${protectedSpheres.join(', ')}.`
          : ''
        const caption = `SHENLONG - ${wishText}\nLas esferas no protegidas se dispersaron y podrán encontrarse de nuevo.${protectedNote}`
        return conn.sendMessage(m.chat, { text: caption, mentions: wishMentions }, { quoted: m })
      }

      const normalizedTarget = normalizeMudaeIdentity(targetName)
      const matches = current.characters.filter((character) =>
        normalizeMudaeIdentity(character.name) === normalizedTarget
      )
      if (!matches.length) return conn.reply(m.chat, `No encontre el personaje *${targetName}* en el catalogo de Mudae.`, m)
      if (matches.length > 1) return conn.reply(m.chat, 'Hay mas de un personaje con ese nombre; indica un nombre unico.', m)
      const target = matches[0]
      if (dragonBallIdSet.has(target.id)) return conn.reply(m.chat, 'Las esferas del dragon no pueden ser el objetivo del deseo.', m)

      let releasedOwner = ''
      let ownerName = ''
      if (wish === 'libertad') {
        if (!target.owner) return conn.reply(m.chat, `*${target.name}* ya esta libre; elige un personaje que tenga dueno.`, m)
        if (isMascotProtected(current, target)) {
          return conn.reply(m.chat, `*${target.name}* tiene proteccion de mascota activa y Shenlong no puede liberarlo.`, m)
        }
        const contributors = new Set(spheres.map((sphere) => normalizeJid(sphere.dragonBallClaimedBy)).filter(Boolean))
        releasedOwner = normalizeJid(target.owner)
        if (contributors.has(releasedOwner)) {
          const contributorName = await getDisplayName(conn, releasedOwner)
          return conn.reply(m.chat, `Shenlong escucha tu deseo, pero no puede liberar a *${target.name}*.\n\n*${contributorName}* ayudo a reunir las esferas. Elige un personaje de alguien que no haya colaborado.`, m)
        }
        ownerName = await getDisplayName(conn, releasedOwner)
      }

      let image = null
      for (const extension of ['webp', 'png', 'jpg', 'jpeg']) {
        try {
          image = await fs.readFile(path.join(localImageDirectory, `shenlong.${extension}`))
          break
        } catch (error) {
          if (error?.code !== 'ENOENT') throw error
        }
      }

      let caption
      if (wish === 'libertad') {
        target.owner = null
        delete target.claimedAt
        delete current.marketplace[target.id]
        caption = `Deseo concedido: *${target.name}* fue liberado del harem de *${ownerName}* y podra volver a reclamarse cuando aparezca.`
      } else {
        const admired = await updateCatalogCharacterValue(current, target.id, 1767)
        caption = `Deseo concedido: Shenlong aumento *${admired.name}* en *1767* de valor. Ahora vale ${formatMoney(admired.value)}.`
      }

      const protectedSpheres = []
      for (const sphere of spheres) {
        if (isMascotProtected(current, sphere)) {
          protectedSpheres.push(sphere.name)
          continue
        }
        sphere.owner = null
        delete sphere.claimedAt
        delete sphere.dragonBallClaimedBy
        delete current.marketplace[sphere.id]
      }
      current.dragonBallSet = null
      current.dragonBallVotes = {}
      current.dragonBallExpiryNotice = null
      scheduleDragonBallSetExpiry(conn, m.chat, 0)
      current.activeRolls = current.activeRolls.filter((roll) =>
        roll.characterId !== target.id && !dragonBallIdSet.has(roll.characterId)
      )
      await saveState(current)

      const protectedNote = protectedSpheres.length
        ? `\n\nLas mascotas protegidas conservaron estas esferas: ${protectedSpheres.join(', ')}.`
        : ''
      caption = `SHENLONG - ${caption}\n\nLas esferas no protegidas se dispersaron y podran encontrarse de nuevo.${protectedNote}`
      if (image) {
        try {
          await conn.sendMessage(m.chat, { image, caption }, { quoted: m })
          return
        } catch (error) {
          console.error('[MUDAE] No se pudo enviar la imagen de Shenlong:', error?.stack || error)
          return conn.reply(m.chat, `${caption}\n\nEl deseo si fue concedido, pero no pude enviar la imagen de Shenlong.`, m)
        }
      }
      return conn.reply(m.chat, caption, m)
    }).catch((error) => {
      console.error('[MUDAE] No se pudo procesar el deseo de Shenlong:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo procesar el deseo de Shenlong.\n> ${error.message}`, m)
    })
  }

  if (action === 'probabilidad') {
    const input = normalizeMudaeIdentity(text)
    const sphereParsed = input.match(/^esfera(?:\s+(.+))?$/)
    if (sphereParsed) {
      const adjustment = String(sphereParsed[1] || '').trim().match(/^(?:\+\s*)?(subir|bajar)$/)
      const direction = adjustment?.[1] || ''
      if (direction && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede cambiar la probabilidad de las esferas.', m)
      return withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        if (direction) {
          const change = direction === 'subir' ? MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY_STEP : -MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY_STEP
          current.dragonBallRollProbability = Math.min(MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY_MAX, Math.max(0,
            Number(current.dragonBallRollProbability ?? MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY) + change))
          await saveState(current)
        }
        const probability = Number(current.dragonBallRollProbability ?? MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY)
        const available = current.characters.filter((character) => dragonBallIdSet.has(character.id) && isMudaeRollableCharacter(character) && !character.owner).length
        return conn.reply(m.chat, `${direction ? `✅ Probabilidad de esfera ${direction === 'subir' ? 'subida' : 'bajada'}.` : '🐉 Probabilidad actual de las esferas:'}\n${(probability * 100).toFixed(2)}% por RW · ${available} esfera(s) disponibles.\n\nUsa *${usedPrefix}probabilidad esfera + subir* o *${usedPrefix}probabilidad esfera + bajar*. Solo el owner puede modificarla.`, m)
      })
    }
    const giftParsed = input.match(/^gift(?:\s+(.+))?$/)
    if (giftParsed) {
      let query = String(giftParsed[1] || '').trim()
      let direction = ''
      if (query === 'subir' || query === 'bajar') {
        direction = query
        query = ''
      } else {
        const adjustment = query.match(/^(.*?)(?:\s*\+\s*|\s+)(subir|bajar)$/)
        if (adjustment) {
          query = adjustment[1].trim()
          direction = adjustment[2]
        }
      }
      if (direction && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede cambiar la probabilidad de los gifts.', m)
      return withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        const gifts = current.characters.filter((character) => character.isGift || character.mediaType === 'video')
        const matches = query
          ? gifts.filter((gift) => [gift.name, gift.album, `${gift.album} ${gift.name}`].some((value) => normalizeMudaeIdentity(value).includes(query)))
          : []
        if (query && matches.length !== 1) {
          return conn.reply(m.chat, matches.length
            ? `Coinciden varios gifts: ${matches.map((gift) => `${gift.name} · ${gift.album}`).join(' · ')}.`
            : `No encontré ese gift. Disponibles: ${gifts.map((gift) => `${gift.name} · ${gift.album}`).join(' · ') || 'ninguno'}.`, m)
        }
        if (direction && query) {
          current.giftRollWeights ||= {}
          const gift = matches[0]
          const next = getGiftRollWeight(current, gift) + (direction === 'subir' ? MUDAE_CONFIG.GIFT_ROLL_WEIGHT_STEP : -MUDAE_CONFIG.GIFT_ROLL_WEIGHT_STEP)
          current.giftRollWeights[gift.id] = Math.max(0.1, Math.min(10, Math.round(next * 100) / 100))
        } else if (direction) {
          current.giftRollProbability = Math.max(0, Math.min(
            MUDAE_CONFIG.GIFT_ROLL_PROBABILITY_MAX,
            Number(current.giftRollProbability ?? MUDAE_CONFIG.GIFT_ROLL_PROBABILITY) +
              (direction === 'subir' ? MUDAE_CONFIG.GIFT_ROLL_PROBABILITY_STEP : -MUDAE_CONFIG.GIFT_ROLL_PROBABILITY_STEP)
          ))
        }
        if (direction) await saveState(current)
        const probability = getGiftRollProbability(gifts.length, current)
        const totalGiftWeight = gifts.reduce((total, gift) => total + getGiftRollWeight(current, gift), 0)
        const heading = direction
          ? `✅ Probabilidad ${query ? `de ${matches[0].name}` : 'de gifts'} ${direction === 'subir' ? 'subida' : 'bajada'}.`
          : '🎁 Probabilidad actual de los gifts:'
        const details = query
          ? `Probabilidad estimada de *${matches[0].name}*: *${(totalGiftWeight ? probability * getGiftRollWeight(current, matches[0]) / totalGiftWeight * 100 : 0).toFixed(4)}%* por RW. Peso relativo: *${getGiftRollWeight(current, matches[0]).toFixed(2)}*.`
          : `Probabilidad total de que salga un gift: *${(probability * 100).toFixed(2)}%* por RW.`
        const weights = query ? '' : `\nProbabilidad inicial: ${(MUDAE_CONFIG.GIFT_ROLL_PROBABILITY * 100).toFixed(2)}%; ${gifts.length} gift(s) disponible(s).`
        return conn.reply(m.chat, `${heading}\n${details}${weights}\n\nAjusta el total con *${usedPrefix}probabilidad gift + subir|bajar* o un gift con *${usedPrefix}probabilidad gift <nombre> + subir|bajar*.`, m)
      })
    }
    const parsed = input.match(/^hechizo(?:\s+(.+))?$/)
    if (!parsed) return conn.reply(m.chat, `Uso: ${usedPrefix}probabilidad hechizo [nombre] + subir|bajar\nSin nombre, ajusta todos los hechizos. Sin acción, muestra la probabilidad estimada.`, m)
    let query = String(parsed[1] || '').trim()
    let direction = ''
    if (query === 'subir' || query === 'bajar') {
      direction = query
      query = ''
    } else {
      const adjustment = query.match(/^(.*?)(?:\s*\+\s*|\s+)(subir|bajar)$/)
      if (adjustment) {
        query = adjustment[1].trim()
        direction = adjustment[2]
      }
    }
    if (direction && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede cambiar la probabilidad de los hechizos.', m)

    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const now = Date.now()
      const matches = query
        ? SPELL_CARDS.filter((spell) => [spell.name, spell.spell, spell.id].some((value) => normalizeMudaeIdentity(value).includes(query)))
        : SPELL_CARDS
      if (query && matches.length !== 1) {
        const options = matches.length
          ? `Coinciden varios: ${matches.map((spell) => spell.name).join(' · ')}.`
          : `No encontré ese hechizo. Disponibles: ${SPELL_CARDS.map((spell) => spell.name).join(' · ')}.`
        return conn.reply(m.chat, options, m)
      }
      if (direction) {
        const change = direction === 'subir' ? MUDAE_CONFIG.SPELL_ROLL_WEIGHT_STEP : -MUDAE_CONFIG.SPELL_ROLL_WEIGHT_STEP
        current.spellRollWeights ||= {}
        for (const spell of matches) {
          current.spellRollWeights[spell.id] = Math.min(MUDAE_CONFIG.SPELL_ROLL_WEIGHT_MAX, Math.max(
            MUDAE_CONFIG.SPELL_ROLL_WEIGHT_MIN,
            Math.round((getSpellRollWeight(current, spell) + change) * 100) / 100
          ))
        }
        await saveState(current)
      }

      const activeIds = new Set((current.activeRolls || []).filter((roll) => Number(roll.expiresAt) > now).map((roll) => roll.characterId))
      const spells = SPELL_CARDS.filter((spell) => !activeIds.has(spell.id) && !getActiveSpellHolder(current, spell.id, now))
      const rollableCharacters = current.characters.filter(isMudaeRollableCharacter)
      const ranked = rollableCharacters
        .filter((character) => !character.isGift && character.mediaType !== 'video')
        .sort((first, second) => Number(second.value || 0) - Number(first.value || 0))
      const rankById = new Map(ranked.map((character, rank) => [character.id, rank]))
      const unclaimedCount = rollableCharacters.filter((character) => !normalizeJid(character.owner)).length
      const unclaimedRatio = rollableCharacters.length ? unclaimedCount / rollableCharacters.length : 0
      const unclaimedBoost = unclaimedRatio <= 0.10 ? 1.55 : unclaimedRatio <= 0.30 ? 1.40 : unclaimedRatio <= 0.50 ? 1.20 : 1
      const radar = getActiveSpellHolder(current, 'spell-radar-deseo', now)
      const magnet = getActiveSpellHolder(current, 'spell-iman-album', now)
      const regularWeight = rollableCharacters
        .filter((character) => !activeIds.has(character.id) && !character.isGift && character.mediaType !== 'video')
        .reduce((total, character) => total + getRollWeight(rankById.get(character.id)) *
          (!normalizeJid(character.owner) ? unclaimedBoost : 1) *
          (radar?.jid === actor && current.users?.[actor]?.wishlist?.includes(character.id) ? 1.3 : 1) *
          (magnet?.jid === actor && normalizeMudaeIdentity(magnet.album) === normalizeMudaeIdentity(character.album) ? 5 : 1), 0)
      const spellWeight = spells.reduce((total, spell) => total + getSpellRollWeight(current, spell), 0)
      const giftCount = current.characters.filter((character) => !activeIds.has(character.id) && (character.isGift || character.mediaType === 'video')).length
      const estimatedChance = regularWeight + spellWeight > 0
        ? (1 - getGiftRollProbability(giftCount, current)) * spellWeight / (regularWeight + spellWeight)
        : 0
      const title = direction
        ? `✅ Probabilidad ${query ? `de ${matches[0].name}` : 'de todos los hechizos'} ${direction === 'subir' ? 'subida' : 'bajada'}.`
        : '✨ Probabilidad actual de los hechizos:'
      const currentWeights = [...new Set(SPELL_CARDS.map((spell) => getSpellRollWeight(current, spell)))]
      const weightSummary = query
        ? `Peso de ${matches[0].name}: *${getSpellRollWeight(current, matches[0]).toFixed(2)}*.`
        : currentWeights.length === 1
          ? `Peso actual por hechizo: *${currentWeights[0].toFixed(2)}* (cada carta se ajusta por igual).`
          : `Pesos actuales: ${SPELL_CARDS.map((spell) => `${spell.name} *${getSpellRollWeight(current, spell).toFixed(2)}*`).join(' · ')}.`
      return conn.reply(m.chat, `${title}\n${weightSummary}\nProbabilidad estimada de que salga algún hechizo en este grupo: *${(estimatedChance * 100).toFixed(2)}%* por RW.\n\nSubir o bajar cambia el peso en ${MUDAE_CONFIG.SPELL_ROLL_WEIGHT_STEP.toFixed(2)}; la probabilidad exacta depende de cuántos personajes haya disponibles y de sus pesos.`, m)
    })
  }

  if (action === 'buscarpjs') {
    const input = String(text || '').trim()
    const selection = /^(.*?)\s*\+\s*(\d+)\s*$/.exec(input)
    const query = selection ? selection[1].trim() : input
    const selectedIndex = selection ? Number(selection[2]) : null
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}buscarpjs <nombre de la serie>`, m)
    if (query.length > 100) return conn.reply(m.chat, 'El nombre de la serie no puede superar los 100 caracteres.', m)
    try {
      await m.react?.('🕒')
      const result = await searchAnimeCharacters(query, selectedIndex)
      if (result.matches) {
        const choices = result.matches.map((series, index) => `${index + 1}. ${series.name}`).join('\n')
        return conn.reply(
          m.chat,
          `Encontré ${result.matches.length} resultados para *${query}*. Elegí uno con *${usedPrefix}buscarpjs ${query} + <número>*:\n\n${choices}`,
          m
        )
      }
      const listed = result.characters.map((name, index) => `${index + 1}. ${name}`)
      const limitText = result.total > result.characters.length
        ? `Mostrando los primeros ${result.characters.length} de ${result.total}.`
        : `${result.characters.length} personaje(s).`
      await conn.reply(
        m.chat,
        `🎴 *PERSONAJES DE ${result.name.toLocaleUpperCase('es')}*\nSERIE: ${result.name}\n${limitText}\n\n${listed.join('\n')}`,
        m
      )
      await m.react?.('✅')
    } catch (error) {
      console.error('[MUDAE] Falló la búsqueda de personajes:', error?.stack || error)
      await m.react?.('❌')
      return conn.reply(m.chat, `No pude buscar personajes con *${query}*.`, m)
    }
    return
  }

  if (action === 'nuevoalbum') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los owners del bot pueden crear álbumes desde una búsqueda.', m)
    let searchResult
    try {
      searchResult = parseCharacterSearchResult(getQuotedText(m))
    } catch (error) {
      return conn.reply(m.chat, `${error.message}\nUso: responde a la lista con ${usedPrefix}nuevoalbum [nombre del álbum].`, m)
    }

    const album = normalizeMudaeLabel(text) || normalizeMudaeLabel(searchResult.seriesName)
    if (!album) return conn.reply(m.chat, `Uso: responde a la lista con ${usedPrefix}nuevoalbum [nombre del álbum].`, m)
    await m.react?.('🕒')
    await conn.reply(m.chat, `⏳ Cargando ${searchResult.names.length} personajes sin imagen para *${album}*...`, m)
    try {
      const imported = await importSearchedCharacters({ album, names: searchResult.names, createAlbum: true })

      if (!imported.added) {
        await m.react?.('⚠️')
        return conn.reply(m.chat, `No se agregó ningún personaje: todos ya existen o fueron eliminados anteriormente. El álbum *${album}* no se creó.`, m)
      }
      await m.react?.('✅')
      return conn.reply(
        m.chat,
        `✅ *ÁLBUM CARGADO*\n📚 *${album}*\n🎴 ${imported.added}/${searchResult.names.length} personajes agregados sin imagen.\n${imported.renamed ? `✏️ ${imported.renamed} nombre(s) se diferenciaron por coincidir con personajes existentes.\n` : ''}${imported.skipped ? `⏭️ ${imported.skipped} omitido(s) por duplicados o eliminaciones anteriores.\n` : ''}Usa %pjsimg + ${album} para verlos y %imgp <nombre> para agregar imágenes.`,
        m
      )
    } catch (error) {
      console.error('[MUDAE] No se pudo crear el álbum desde la búsqueda:', error?.stack || error)
      await m.react?.('❌')
      return conn.reply(m.chat, `No se pudo crear el álbum *${album}*.\n> ${error.message}`, m)
    }
  }

  if (action === 'ingresarpjs') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los owners del bot pueden ingresar personajes al catálogo.', m)
    if (!actor) return conn.reply(m.chat, 'No pude identificarte para confirmar el ingreso de personajes.', m)
    const parsed = /^(.*?)\s*\+\s*(\d{1,3})\s*$/.exec(String(text || '').trim())
    if (!parsed || !parsed[1].trim()) {
      return conn.reply(m.chat, `Uso: responde a una lista de ${usedPrefix}buscarpjs con ${usedPrefix}ingresarpjs <álbum> + <cantidad 1-100>.`, m)
    }
    const album = normalizeMudaeLabel(parsed[1])
    const count = Number(parsed[2])
    if (count < 1 || count > SEARCH_CHARACTER_LIMIT) {
      return conn.reply(m.chat, `La cantidad debe ser un número entre 1 y ${SEARCH_CHARACTER_LIMIT}.`, m)
    }

    let searchResult
    try {
      searchResult = parseCharacterSearchResult(getQuotedText(m))
    } catch (error) {
      return conn.reply(m.chat, `${error.message}\nResponde a la lista de personajes con ${usedPrefix}ingresarpjs ${album} + ${count}.`, m)
    }
    if (count > searchResult.names.length) {
      return conn.reply(m.chat, `La lista citada contiene ${searchResult.names.length} personajes; no puedo agregar ${count}. Vuelve a buscar la serie y elige una cantidad disponible.`, m)
    }

    let catalog
    try {
      catalog = await loadCatalog()
    } catch (error) {
      console.error('[MUDAE] No se pudieron revisar los álbumes para ingresar personajes:', error?.stack || error)
      return conn.reply(m.chat, `No se pudieron revisar los álbumes del catálogo.\n> ${error.message}`, m)
    }
    const existingAlbum = catalog.albums.find((item) =>
      normalizeMudaeIdentity(item) === normalizeMudaeIdentity(album)
    )
    if (!existingAlbum) {
      for (const [key, pendingImport] of pendingSearchedCharacterImports) {
        if (pendingImport.expiresAt <= Date.now()) pendingSearchedCharacterImports.delete(key)
      }
      let prompt
      try {
        prompt = await conn.sendMessage(m.chat, {
          text: `⚠️ El álbum *${album}* no existe. Para crearlo y agregar los personajes, reacciona con ❤️ a este mensaje.`,
        }, { quoted: m })
      } catch (error) {
        console.error('[MUDAE] No se pudo enviar la confirmación para crear el álbum:', error?.stack || error)
        return conn.reply(m.chat, `No se pudo pedir confirmación para crear el álbum *${album}*.\n> ${error.message}`, m)
      }
      const messageId = prompt?.key?.id
      if (!messageId) {
        return conn.reply(m.chat, `No se pudo identificar el mensaje de confirmación para crear el álbum *${album}*.`, m)
      }
      pendingSearchedCharacterImports.set(`${m.chat}:${messageId}`, {
        requester: actor,
        album,
        names: searchResult.names.slice(0, count),
        expiresAt: Date.now() + 5 * 60 * 1000,
        processing: false,
      })
      return
    }

    await m.react?.('🕒')
    await conn.reply(m.chat, `⏳ Ingresando ${count} personajes de *${searchResult.seriesName}* al álbum *${album}*...`, m)
    try {
      const imported = await importSearchedCharacters({ album, names: searchResult.names.slice(0, count) })
      if (!imported.added) {
        await m.react?.('⚠️')
        return conn.reply(m.chat, `No se agregó ningún personaje a *${imported.album}*: todos ya estaban en ese álbum o fueron eliminados anteriormente.`, m)
      }
      await m.react?.('✅')
      return conn.reply(
        m.chat,
        `✅ *PERSONAJES INGRESADOS*\n📚 Álbum: *${imported.album}*\n🎴 ${imported.added} de ${count} agregados sin imagen.${imported.renamed ? `\n✏️ ${imported.renamed} nombre(s) se diferenciaron porque ya existían en otro álbum.` : ''}${imported.skipped ? `\n⏭️ ${imported.skipped} omitido(s) por duplicado en este álbum o por bajas anteriores.` : ''}\nUsa ${usedPrefix}pjsimg + ${imported.album} para verlos y ${usedPrefix}imgpj <nombre> para agregar imágenes.`,
        m
      )
    } catch (error) {
      console.error('[MUDAE] No se pudieron ingresar los personajes al álbum:', error?.stack || error)
      await m.react?.('❌')
      return conn.reply(m.chat, `No se pudieron ingresar los personajes en *${album}*.\n> ${error.message}`, m)
    }
  }

  if (action === 'edit') {
    if (/^canal(?:\s*\+|msg\b)/i.test(String(text || '').trim())) return
    if (/^tiempo\s+(?:impg|imgp)\b/i.test(String(text || '').trim())) {
      if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo admins y owners pueden cambiar la espera de imágenes.', m)
      const match = /^tiempo\s+(?:impg|imgp)\s*\+\s*(bajar|subir)$/i.exec(text.trim())
      if (!match) return conn.reply(m.chat, `Usá ${usedPrefix}edit tiempo impg + bajar o subir.`, m)
      return withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        const delta = match[1].toLowerCase() === 'subir' ? 10000 : -10000
        current.imageCooldownMs = Math.max(0, getImageCooldownMs(current) + delta)
        await saveState(current)
        return conn.reply(m.chat, `⏳ Espera de %imgp y %addimg en este grupo: ${current.imageCooldownMs / 1000} s.`, m)
      })
    }
    const resetTextEdit = /^mudae\s+reinicio\s*\+\s*([\s\S]+)$/i.exec(String(text || '').trim())
    if (String(text || '').trim().toLowerCase().startsWith('mudae reinicio') && !resetTextEdit) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}edit mudae reinicio + <texto>`, m)
    }
    if (resetTextEdit) {
      if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo admins y owners pueden cambiar el texto de reinicio de Mudae.', m)
      const customText = resetTextEdit[1].trim()
      if (!customText) return conn.reply(m.chat, `Uso: ${usedPrefix}edit mudae reinicio + <texto>`, m)
      if (customText.length > 200) return conn.reply(m.chat, 'El texto puede tener como máximo 200 caracteres.', m)
      return withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        current.resetMessage = ['predeterminado', 'default', 'reset'].includes(normalizeMudaeIdentity(customText)) ? '' : customText
        await saveState(current)
        return conn.reply(m.chat, current.resetMessage
          ? `✅ El texto de reinicio ahora es: ${current.resetMessage}`
          : '✅ Se restauró el texto predeterminado de reinicio.', m)
      })
    }
    const inactivityEdit = /^mudae\s+inactividad\s*\+\s*(\d{2,}:[0-5]\d)$/i.exec(String(text || '').trim())
    if (String(text || '').trim().toLowerCase().startsWith('mudae inactividad') && !inactivityEdit) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}edit mudae inactividad + HH:MM (por ejemplo, 01:30 o 00:15). El mínimo es 00:01.`, m)
    }
    if (inactivityEdit) {
      const delayMs = parseInactivityTime(inactivityEdit[1])
      if (!delayMs) return conn.reply(m.chat, 'El tiempo debe estar entre 00:01 y 8760:00, con minutos de 00 a 59.', m)
      if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo admins y owners pueden cambiar la inactividad de Mudae.', m)
      return withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        current.playerInactivityDelayMs = delayMs
        current.playerInactivityFirstReleasePending ||= {}
        current.playerActivityAt ||= {}
        current.playerInactivityNextAt ||= {}
        const owners = new Set(current.characters
          .filter((character) => character.owner && !dragonBallIdSet.has(character.id))
          .map((character) => normalizeJid(character.owner)))
        for (const owner of owners) {
          if (current.playerInactivityFirstReleasePending[owner] !== true) continue
          const activityAt = Number(current.playerActivityAt[owner]) || Date.now()
          current.playerActivityAt[owner] = activityAt
          const nextReleaseAt = activityAt + delayMs
          current.playerInactivityNextAt[owner] = nextReleaseAt
          if (current.enabled) schedulePlayerInactivityRelease(conn, m.chat, owner, nextReleaseAt)
        }
        await saveState(current)
        return conn.reply(m.chat, `✅ La liberación por inactividad ahora ocurre tras *${formatInactivityTime(delayMs)}* sin actividad. Si sigue inactivo, se libera otro personaje cada 12 horas; cualquier actividad en Mudae reinicia el tiempo.`, m)
      })
    }
    const currencyEdit = /^mudae\s+moneda\s+\+?\s*(.+?)\s*\+\s*(\S+)\s*$/i.exec(String(text || '').trim())
    if (!currencyEdit) return
    if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo admins y owners pueden cambiar la moneda de Mudae.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.currency = { name: currencyEdit[1].trim().slice(0, 24), emoji: currencyEdit[2].trim().slice(0, 32) }
      await saveState(current)
      return conn.reply(m.chat, `Moneda actualizada: ${current.currency.emoji} *${current.currency.name}*.`, m)
    })
  }

  if (action === 'muterw' || action === 'unmuterw') {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.mutedRw = current.mutedRw || {}
      if (action === 'muterw') current.mutedRw[actor] = true
      else delete current.mutedRw[actor]
      await saveState(current)
      return conn.reply(m.chat, action === 'muterw'
        ? '🔕 Listo. En los RW no te mencionaré cuando salga un personaje que ya reclamaste.'
        : '🔔 Listo. Se reactivaron las menciones de tus personajes reclamados.', m)
    })
  }

  if (action === 'list' && normalizeMudaeIdentity(text) === 'mudae hechizos') {
    const current = await loadState(m.chat)
    const now = Date.now()
    const rows = SPELL_CARDS.map((spell) => {
      const holder = getActiveSpellHolder(current, spell.id, now)
      return `${spell.name} — ${spell.effect}${holder ? `\n   En uso por @${holder.jid.split('@')[0]} hasta ${new Date(holder.expiresAt).toLocaleString('es-AR')}` : '\n   Disponible en RW'}`
    })
    return conn.sendMessage(m.chat, { text: `✨ *HECHIZOS DEL MUDAE*\n\n${rows.join('\n\n')}`, mentions: [...new Set(Object.values(current.spellHolders || {}).filter((holder) => Number(holder.expiresAt) > now).map((holder) => holder.jid))] }, { quoted: m })
  }

  if (action === 'excluiralb') {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const now = Date.now()
      const requestedAlbum = String(text || '').trim()
      if (!requestedAlbum) return conn.reply(m.chat, `Uso: ${usedPrefix}excluiralb <album> (76 monedas; hasta 3 albumes activos).`, m)
      const album = current.albums.find((candidate) => normalizeMudaeIdentity(candidate) === normalizeMudaeIdentity(requestedAlbum))
      if (!album) return conn.reply(m.chat, `No encontre el album *${requestedAlbum}*. Revisa %albumesp.`, m)
      const balance = Number(current.wallets?.[actor] || 0)
      if (balance < 76) return conn.reply(m.chat, `Necesitas 76 ${current.currency.name}; tienes ${balance}.`, m)
      current.excludedAlbumsByUser ||= {}
      const record = current.excludedAlbumsByUser[actor] || { albums: [], albumExpiresAt: {} }
      record.albumExpiresAt ||= {}
      const activeAlbums = (record.albums || []).filter((name) => Number(record.albumExpiresAt[name] || record.expiresAt || 0) > now)
      const alreadyActive = activeAlbums.some((name) => normalizeMudaeIdentity(name) === normalizeMudaeIdentity(album))
      if (!alreadyActive && activeAlbums.length >= 3) {
        return conn.reply(m.chat, 'Ya tienes 3 albumes excluidos activos. Espera a que venza uno para agregar otro.', m)
      }
      const key = activeAlbums.find((name) => normalizeMudaeIdentity(name) === normalizeMudaeIdentity(album)) || album
      record.albumExpiresAt[key] = Math.max(now, Number(record.albumExpiresAt[key] || 0)) + 24 * 60 * 60 * 1000
      record.albums = [...new Set([...activeAlbums.filter((name) => normalizeMudaeIdentity(name) !== normalizeMudaeIdentity(album)), key])]
      record.configuredAt = now
      record.expiresAt = Math.max(...record.albums.map((name) => Number(record.albumExpiresAt[name] || 0)))
      current.excludedAlbumsByUser[actor] = record
      current.wallets ||= {}
      current.wallets[actor] = balance - 76
      await saveState(current)
      const until = new Date(record.albumExpiresAt[key]).toLocaleString('es-AR')
      return conn.reply(m.chat, `\u{1F6AB} *ALBUM EXCLUIDO*\n\u{1F4DA} ${album}\n\u{1F4B0} Se cobraron 76 ${current.currency.name}.\n\u{23F3} La exclusion vence ${until}.`, m)
    })
  }

  if (['lastimarpj', 'sanarpj'].includes(action)) {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const spellId = action === 'lastimarpj' ? 'spell-lastimarp' : 'spell-sanar'
      const holder = getActiveSpellHolder(current, spellId)
      if (!holder || normalizeJid(holder.jid) !== actor) return conn.reply(m.chat, `Necesitás tener activo ${SPELL_BY_ID.get(spellId).name} para usar %${action === 'lastimarpj' ? 'lastimarp' : 'sanarp'}.`, m)
      const query = String(text || '').trim()
      if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}${action === 'lastimarpj' ? 'lastimarp' : 'sanarp'} <nombre exacto del personaje>`, m)
      const matches = current.characters.filter((character) => normalizeMudaeIdentity(character.name) === normalizeMudaeIdentity(query))
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      const character = matches[0]
      if (!character) return conn.reply(m.chat, 'No encontré un personaje con ese nombre exacto.', m)
      const delta = action === 'lastimarpj' ? -Math.min(450, Math.max(0, Number(character.value) || 0)) : 300
      await updateCatalogCharacterValue(current, character.id, delta)
      delete current.spellHolders[spellId]
      await saveState(current)
      return conn.reply(m.chat, action === 'lastimarpj'
        ? `🩸 *${character.name}* perdió ${Math.abs(delta)} de valor${delta === 0 ? ' (ya estaba en 0)' : ''}; no puede quedar en negativo. El hechizo se consumió.`
        : `💚 *${character.name}* ganó 300 de valor. El hechizo se consumió.`, m)
    })
  }

  if (action === 'mascotap') {
    const parts = parseMudaeParts(text, 2)
    if (!parts?.[0] || !parts?.[1]) return conn.reply(m.chat, `Uso: ${usedPrefix}mascotap <personaje> + <emoji>`, m)
    const emoji = parts[1].trim()
    const graphemes = [...new Intl.Segmenter('es', { granularity: 'grapheme' }).segment(emoji)]
    if (graphemes.length !== 1 || !/\p{Extended_Pictographic}/u.test(emoji)) return conn.reply(m.chat, 'Elegí un solo emoji para la mascota.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const matches = current.characters.filter((character) => normalizeMudaeIdentity(character.name) === normalizeMudaeIdentity(parts[0]))
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      const character = matches[0]
      if (!character) return conn.reply(m.chat, 'No encontré un personaje con ese nombre exacto.', m)
      if (normalizeJid(character.owner) !== actor) return conn.reply(m.chat, 'Solo podés elegir como mascota un personaje que tengas reclamado.', m)
      current.users ||= {}
      current.users[actor] ||= {}
      const user = current.users[actor]
      user.mascots = Array.isArray(user.mascots) ? user.mascots : []
      const existingIndex = user.mascots.findIndex((mascot) => mascot.characterId === character.id)
      const price = existingIndex >= 0 ? 0 : 1000 + 500 * getUserMascots(current, actor).length
      const balance = Number(current.wallets?.[actor] || 0)
      if (balance < price) return conn.reply(m.chat, `Necesitás ${price} ${current.currency.name}; tenés ${balance}.`, m)
      current.wallets[actor] = balance - price
      for (const [jid, user] of Object.entries(current.users)) {
        if (normalizeJid(jid) === actor || !Array.isArray(user?.mascots)) continue
        user.mascots = user.mascots.filter((mascot) => mascot.characterId !== character.id)
      }
      if (existingIndex >= 0) user.mascots[existingIndex].emoji = emoji
      else user.mascots.push({ characterId: character.id, emoji })
      await saveState(current)
      const currentCount = getUserMascots(current, actor).length
      const priceMessage = price ? `Se descontaron ${price} ${current.currency.name}.` : 'Actualicé su emoji sin volver a cobrarte.'
      return conn.reply(m.chat, `🐾 *${character.name} ${emoji}* ${price ? 'ahora es una de tus mascotas' : 'actualizó su emoji'}. Tenés ${currentCount} ${currentCount === 1 ? 'mascota' : 'mascotas'}. ${priceMessage}`, m)
    })
  }

  if (action === 'alimentarp') {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const mascots = getUserMascots(current, actor)
      if (!mascots.length) return conn.reply(m.chat, `Primero elegí una mascota con ${usedPrefix}mascotap <personaje> + <emoji>.`, m)
      const query = String(text || '').trim()
      let mascot
      if (query) {
        const result = findCharacter(current, query)
        if (result.matches.length > 1) return replyAmbiguous(conn, m, result.matches)
        mascot = result.character
        if (!mascot || !mascots.some((entry) => entry.character.id === mascot.id)) {
          return conn.reply(m.chat, `Elegí una de tus mascotas. Uso: ${usedPrefix}alimentarp <mascota>.`, m)
        }
      } else if (mascots.length === 1) {
        mascot = mascots[0].character
      } else {
        return conn.reply(m.chat, `Tenés varias mascotas. Indicá cuál alimentar: ${usedPrefix}alimentarp <mascota>\n${mascots.map(({ character, emoji }) => `• ${emoji} ${character.name}`).join('\n')}`, m)
      }
      const balance = Number(current.wallets?.[actor] || 0)
      if (balance < MASCOT_FEED_PRICE) {
        return conn.reply(m.chat, `Necesitas ${MASCOT_FEED_PRICE} ${current.currency.name}; tenes ${balance}.`, m)
      }
      const now = Date.now()
      const protectionUntil = Math.max(now, getMascotProtectionExpiry(current, mascot)) + MASCOT_PROTECTION_DURATION
      current.wallets[actor] = balance - MASCOT_FEED_PRICE
      current.protectedMascots[mascot.id] = protectionUntil
      delete current.marketplace[mascot.id]
      await saveState(current)
      return conn.reply(m.chat, `[MASCOTA] *${mascot.name}* quedó protegida hasta ${new Date(protectionUntil).toLocaleString('es-AR')}. Costo: ${MASCOT_FEED_PRICE} ${current.currency.name}; cada comida suma 3 días solo a esta mascota.`, m)
    })
  }

  if (['robarclaim', 'robarvalor', 'imanalb', 'robarmoneda', 'embrujar'].includes(action)) {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const spellIds = { robarclaim: 'spell-robarclaim', robarvalor: 'spell-robarvalor', imanalb: 'spell-iman-album', robarmoneda: 'spell-robarmoneda', embrujar: 'spell-embrujar' }
      const spellId = spellIds[action]
      const holder = getActiveSpellHolder(current, spellId)
      if (!holder || normalizeJid(holder.jid) !== actor) return conn.reply(m.chat, `Necesitás tener activo ${SPELL_BY_ID.get(spellId).name} para usar %${action}.`, m)
      const now = Date.now()
      if (action === 'imanalb') {
        const album = String(text || '').trim()
        const match = current.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(album))
        if (!match) return conn.reply(m.chat, `Uso: ${usedPrefix}imanalb <álbum existente>. Consultá %albumesp.`, m)
        holder.album = match
        await saveState(current)
        return conn.reply(m.chat, `🧲 *${match}* quedó imantado: probabilidad quintuplicada durante 1 día.`, m)
      }
      if (action === 'robarvalor') {
        const [sourceQuery, targetQuery] = String(text || '').split('+').map((part) => part.trim())
        if (!sourceQuery || !targetQuery) return conn.reply(m.chat, `Uso: ${usedPrefix}robarvalor <personaje origen> + <personaje tuyo>`, m)
        const sourceResult = findCharacter(current, sourceQuery)
        const targetResult = findCharacter(current, targetQuery)
        if (sourceResult.matches.length > 1 || targetResult.matches.length > 1) return conn.reply(m.chat, 'Hay nombres repetidos; indicá el álbum junto al nombre del personaje.', m)
        const source = sourceResult.character
        const target = targetResult.character
        if (!source || !target) return conn.reply(m.chat, 'No encontré ambos personajes en este grupo.', m)
        if (source.id === target.id) return conn.reply(m.chat, 'Elegí dos personajes distintos.', m)
        if (normalizeJid(source.owner) === actor) return conn.reply(m.chat, 'El personaje que pierde valor tiene que ser ajeno o estar libre.', m)
        if (normalizeJid(target.owner) !== actor) return conn.reply(m.chat, 'El personaje que recibe el valor tiene que ser tuyo.', m)
        if (Number(source.value) < 167) return conn.reply(m.chat, 'El personaje origen no tiene 167 de valor para transferir.', m)
        await updateCatalogCharacterValue(current, source.id, -167)
        await updateCatalogCharacterValue(current, target.id, 167)
        delete current.spellHolders[spellId]
        await saveState(current)
        return conn.reply(m.chat, `💎 Trasladé 167 de valor de *${source.name}* a *${target.name}*. El hechizo se consumió.`, m)
      }

      const target = await getMentionTarget(m, conn, text)
      if (!target || target === actor || target.endsWith('@g.us')) return conn.reply(m.chat, `Indicá a otra persona. Uso: ${usedPrefix}${action} @persona`, m)
      if (action === 'robarmoneda') {
        const balance = Number(current.wallets?.[target] || 0)
        if (balance < 45) return conn.reply(m.chat, 'Esa persona no tiene 45 monedas disponibles; el hechizo sigue listo para usar.', m)
        current.wallets[target] = balance - 45
        current.wallets[actor] = Number(current.wallets?.[actor] || 0) + 45
        delete current.spellHolders[spellId]
        await saveState(current)
        return conn.reply(m.chat, `🪙 Le robaste 45 ${current.currency.name} a @${target.split('@')[0]}. El hechizo se consumió.`, m, { mentions: [target] })
      }
      if (action === 'embrujar') {
        current.rwCurses[target] = { expiresAt: now + 60 * 60 * 1000, caster: actor }
        delete current.spellHolders[spellId]
        await saveState(current)
        return conn.reply(m.chat, `🌑 @${target.split('@')[0]} quedó sin poder tirar RW durante 1 hora. Sus personajes activos todavía se pueden reclamar.`, m, { mentions: [target] })
      }

      const claims = getAvailableBonusClaim(current, target, now)
      let transferred
      if (claims.availableSpell) {
        current.spellClaimCredits[target].splice(current.spellClaimCredits[target].indexOf(claims.availableSpell), 1)
        transferred = { availableAt: now, expiresAt: claims.availableSpell.expiresAt }
      } else if (claims.availableStolen) {
        current.stolenClaimCredits[target].splice(current.stolenClaimCredits[target].indexOf(claims.availableStolen), 1)
        transferred = { availableAt: now, expiresAt: claims.availableStolen.expiresAt }
      } else if (claims.regular) {
        current.bonusClaimCredits[target] = Math.max(0, Number(current.bonusClaimCredits[target]) - 1)
        if (!current.bonusClaimCredits[target]) delete current.bonusClaimCredits[target]
        transferred = { availableAt: now, expiresAt: now + SPELL_DURATION_DAY }
      } else {
        const cooldown = Number(current.claimCooldowns?.[target] || 0)
        const count = cooldown > 0 && cooldown <= now ? 0 : Number(current.claimCounts?.[target] || 0)
        if (cooldown > now || count >= MUDAE_CONFIG.CLAIM_LIMIT) return conn.reply(m.chat, 'Esa persona no tiene un reclamo disponible; el hechizo sigue listo para usar.', m)
        current.claimCounts[target] = count + 1
        if (current.claimCounts[target] >= MUDAE_CONFIG.CLAIM_LIMIT) current.claimCooldowns[target] = now + MUDAE_CONFIG.CLAIM_COOLDOWN
        transferred = { availableAt: now, expiresAt: now + SPELL_DURATION_DAY }
      }
      current.stolenClaimCredits[actor] ||= []
      current.stolenClaimCredits[actor].push(transferred)
      delete current.spellHolders[spellId]
      await saveState(current)
      return conn.reply(m.chat, `🗝️ Le robaste un reclamo disponible a @${target.split('@')[0]}. Tenés 1 día para usarlo; el hechizo se consumió.`, m, { mentions: [target] })
    })
  }

  if (action === 'banm') {
    const wallet = await getMudaeWalletInfo(m.chat, actor)
    return conn.reply(m.chat, `${wallet.currency.emoji} Saldo: *${Number(wallet.balance).toLocaleString('es-AR')} ${wallet.currency.name}*. Podes apostarlo con %retom o %casinom.`, m)
  }

  if (action === 'kiosko') {
    const current = await loadState(m.chat)
    const currency = current.currency
    const wallet = Number(current.wallets[actor] || 0)
    const kioskUser = current.users?.[actor]
    const wishlistSlots = Math.min(MUDAE_CONFIG.WISHLIST_MAX, Math.max(MUDAE_CONFIG.WISHLIST_LIMIT, Number(kioskUser?.wishlistLimit || MUDAE_CONFIG.WISHLIST_LIMIT)))
    const wishlistPrice = wishlistSlots < MUDAE_CONFIG.WISHLIST_MAX ? getWishlistUpgradePrice(wishlistSlots) : null
    const previousEnergy = JSON.stringify(current.diamondEnergy?.[actor] || {})
    const energy = formatDiamondEnergy(current, actor)
    if (JSON.stringify(current.diamondEnergy?.[actor] || {}) !== previousEnergy) await saveState(current)
    const ownedMascots = getUserMascots(current, actor)
    const mascotProtectionLine = ownedMascots.length
      ? `🐾 *Tus mascotas*\n${ownedMascots.map(({ character, emoji }) => {
        const protectionUntil = getMascotProtectionExpiry(current, character)
        return `• ${emoji} ${character.name}${protectionUntil > Date.now() ? ` · protegida hasta ${new Date(protectionUntil).toLocaleString('es-AR')}` : ' · sin protección activa'}`
      }).join('\n')}`
      : 'Todavía no elegiste una mascota.'
    const nextMascotPrice = 1000 + 500 * ownedMascots.length
    const listings = Object.entries(current.marketplace)
      .map(([id, listing]) => ({ character: current.characters.find((item) => item.id === id), listing }))
      .filter(({ character, listing }) => character && normalizeJid(character.owner) === normalizeJid(listing.seller))
    const forSale = listings.length
      ? listings.map(({ character, listing }) => `• *${character.name}* — ${listing.price} ${currency.name} · ${character.album}`).join('\n')
      : 'No hay personajes en venta.'
    const boughtCapacity = Math.min(MUDAE_CONFIG.ROLL_PURCHASE_LIMIT - MUDAE_CONFIG.ROLL_LIMIT, Math.max(0, Number(current.extraRollCapacity?.[actor]) || 0))
    return conn.reply(m.chat, `🏪 *KIOSKO* · Saldo: ${currency.emoji} *${wallet} ${currency.name}*\n🔋 ${energy}\n${mascotProtectionLine}\nRecarga: 🟠 +1/2h · 🟢 +1/4h · 🔵 +1/6h\n\n*Precios*\n• +1 RW permanente: ${MUDAE_CONFIG.KIOSK_PRICES.extraRolls} · %comprarrw permanente (tenés ${MUDAE_CONFIG.ROLL_LIMIT + boughtCapacity}/${MUDAE_CONFIG.ROLL_PURCHASE_LIMIT}; Boleto agrega +5)\n• +1 RW simple: ${MUDAE_CONFIG.KIOSK_PRICES.simpleRoll} · %comprarrw simple (un solo uso, vence en 24 h)\n• 1 reclamo extra: ${MUDAE_CONFIG.KIOSK_PRICES.extraClaim} (uno por día)\n• Wishlist: ${wishlistSlots}/16 lugares · ${wishlistPrice ? `próxima ampliación +2: ${wishlistPrice}` : 'ya está al máximo'}\n• Próxima mascota: ${nextMascotPrice} ${currency.name} · %mascotap <personaje> + <emoji> (sube 500 por mascota)\n• Alimentar una mascota: ${MASCOT_FEED_PRICE} ${currency.name} · %alimentarp <mascota> (protege solo esa mascota por 3 días)\n• Liberar personaje: recibís 50 ${currency.name}\n\nCompras: %comprarrw · %comprarclaim · %comprarwish\n\n*Personajes en venta*\n${forSale}`, m)
  }

  if (['comprarrw', 'comprarrwsimple', 'comprarclaim', 'comprarwish'].includes(action)) {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.wallets = current.wallets || {}
      const balance = Number(current.wallets[actor] || 0)
      const charge = (price) => {
        if (balance < price) return false
        current.wallets[actor] = balance - price
        return true
      }
      if (action === 'comprarrw' || action === 'comprarrwsimple') {
        const simplePurchase = action === 'comprarrwsimple' || normalizeMudaeIdentity(text) === 'simple'
        if (simplePurchase) {
          if (!charge(MUDAE_CONFIG.KIOSK_PRICES.simpleRoll)) return conn.reply(m.chat, `Necesitás ${MUDAE_CONFIG.KIOSK_PRICES.simpleRoll} ${current.currency.name}.`, m)
          current.bonusRollCredits ||= {}
          current.bonusRollExpirations ||= {}
          current.bonusRollCredits[actor] = Number(current.bonusRollCredits[actor] || 0) + 1
          current.bonusRollExpirations[actor] = Array.isArray(current.bonusRollExpirations[actor]) ? current.bonusRollExpirations[actor] : []
          current.bonusRollExpirations[actor].push(Date.now() + SPELL_DURATION_DAY)
          await saveState(current)
          return conn.reply(m.chat, `Compraste 1 RW simple por ${MUDAE_CONFIG.KIOSK_PRICES.simpleRoll} ${current.currency.name}. Es una tirada extra, no permanente, y vence en 24 horas.`, m)
        }
        const capacity = Math.min(MUDAE_CONFIG.ROLL_PURCHASE_LIMIT - MUDAE_CONFIG.ROLL_LIMIT, Math.max(0, Number(current.extraRollCapacity?.[actor]) || 0))
        if (MUDAE_CONFIG.ROLL_LIMIT + capacity >= MUDAE_CONFIG.ROLL_PURCHASE_LIMIT) return conn.reply(m.chat, `Ya tenes el maximo normal de ${MUDAE_CONFIG.ROLL_PURCHASE_LIMIT} RW por recarga. El Boleto de RW puede llevarte a 15 mientras esta activo.`, m)
        if (!charge(MUDAE_CONFIG.KIOSK_PRICES.extraRolls)) return conn.reply(m.chat, `Necesitas ${MUDAE_CONFIG.KIOSK_PRICES.extraRolls} ${current.currency.name}.`, m)
        current.extraRollCapacity ||= {}
        current.extraRollCapacity[actor] = capacity + 1
        await saveState(current)
        return conn.reply(m.chat, `Compraste +1 RW permanente por ${MUDAE_CONFIG.KIOSK_PRICES.extraRolls} ${current.currency.name}. Tu carga normal ahora es de ${MUDAE_CONFIG.ROLL_LIMIT + current.extraRollCapacity[actor]}/${MUDAE_CONFIG.ROLL_PURCHASE_LIMIT}.`, m)
      }
      if (action === 'comprarclaim') {
        const nextPurchase = Number(current.claimPurchaseCooldowns[actor] || 0)
        if (nextPurchase > Date.now()) return conn.reply(m.chat, 'Ya compraste un reclamo hoy; probá mañana.', m)
        if (!charge(MUDAE_CONFIG.KIOSK_PRICES.extraClaim)) return conn.reply(m.chat, `Necesitás ${MUDAE_CONFIG.KIOSK_PRICES.extraClaim} ${current.currency.name}.`, m)
        current.bonusClaimCredits[actor] = Number(current.bonusClaimCredits[actor] || 0) + 1
        current.claimPurchaseCooldowns[actor] = Date.now() + 24 * 60 * 60 * 1000
        await saveState(current)
        return conn.reply(m.chat, `Compraste 1 reclamo extra. Tenés ${current.bonusClaimCredits[actor]} disponible(s).`, m)
      }
      const user = current.users[actor] || (current.users[actor] = { wishlist: [] })
      const slots = Math.min(MUDAE_CONFIG.WISHLIST_MAX, Math.max(MUDAE_CONFIG.WISHLIST_LIMIT, Number(user.wishlistLimit || MUDAE_CONFIG.WISHLIST_LIMIT)))
      if (slots >= MUDAE_CONFIG.WISHLIST_MAX) return conn.reply(m.chat, 'Tu wishlist ya llegó al máximo de 16 lugares.', m)
      const price = getWishlistUpgradePrice(slots)
      if (!charge(price)) return conn.reply(m.chat, `Necesitás ${price} ${current.currency.name} para ampliar tu wishlist.`, m)
      user.wishlistLimit = Math.min(MUDAE_CONFIG.WISHLIST_MAX, slots + 2)
      await saveState(current)
      return conn.reply(m.chat, `Wishlist ampliada: ${user.wishlistLimit}/16 lugares. Pagaste ${price}; la próxima ampliación cuesta ${user.wishlistLimit < MUDAE_CONFIG.WISHLIST_MAX ? getWishlistUpgradePrice(user.wishlistLimit) : '—'} ${current.currency.name}.`, m)
    })
  }

  if (['venderpj', 'comprarpj', 'rventapj'].includes(action)) {
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}${action} <personaje>${action === 'venderpj' ? ' + <precio>' : ''}`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.marketplace = current.marketplace || {}
      const parts = action === 'venderpj' ? parseMudaeParts(query, 2) : [query]
      if (!parts) return conn.reply(m.chat, `Uso: ${usedPrefix}venderpj <personaje> + <precio>`, m)
      const name = parts[0]
      const { character, matches } = findCharacter(current, name)
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      if (!character) return conn.reply(m.chat, 'No encontré ese personaje.', m)
      if (isMascotProtected(current, character) && action !== 'rventapj') {
        return conn.reply(m.chat, `*${character.name}* tiene proteccion de mascota activa y no se puede vender ni transferir.`, m)
      }
      const listing = current.marketplace[character.id]
      if (action === 'venderpj') {
        const price = Number(String(parts[1]).replace(/[^\d]/g, ''))
        if (!Number.isSafeInteger(price) || price < 1) return conn.reply(m.chat, 'Indicá un precio válido mayor que 0.', m)
        if (dragonBallIdSet.has(character.id) && price < MIN_DRAGON_BALL_SALE_PRICE) {
          return conn.reply(m.chat, `Las esferas del dragón se venden por un mínimo de ${MIN_DRAGON_BALL_SALE_PRICE} ${current.currency.name}.`, m)
        }
        if (normalizeJid(character.owner) !== actor) return conn.reply(m.chat, 'Solo podés vender un personaje tuyo.', m)
        current.marketplace[character.id] = { seller: actor, price, listedAt: Date.now() }
        await saveState(current)
        return conn.reply(m.chat, `*${character.name}* está en venta por ${price} ${current.currency.name}.`, m)
      }
      if (!listing || normalizeJid(character.owner) !== normalizeJid(listing.seller)) return conn.reply(m.chat, 'Ese personaje no está en venta.', m)
      if (action === 'rventapj') {
        if (normalizeJid(listing.seller) !== actor) return conn.reply(m.chat, 'Solo quien lo publicó puede quitarlo de la venta.', m)
        delete current.marketplace[character.id]
        await saveState(current)
        return conn.reply(m.chat, `*${character.name}* ya no está en venta.`, m)
      }
      if (dragonBallIdSet.has(character.id) && Number(listing.price) < MIN_DRAGON_BALL_SALE_PRICE) {
        return conn.reply(m.chat, `Esta esfera tiene un precio de venta inválido. El vendedor debe publicarla por al menos ${MIN_DRAGON_BALL_SALE_PRICE} ${current.currency.name}.`, m)
      }
      if (normalizeJid(listing.seller) === actor) return conn.reply(m.chat, 'No podés comprar tu propio personaje.', m)
      const buyerBalance = Number(current.wallets[actor] || 0)
      if (buyerBalance < Number(listing.price)) return conn.reply(m.chat, `Necesitás ${listing.price} ${current.currency.name}.`, m)
      current.wallets[actor] = buyerBalance - Number(listing.price)
      current.wallets[listing.seller] = Number(current.wallets[listing.seller] || 0) + Number(listing.price)
      character.owner = actor
      character.claimedAt = Date.now()
      delete current.marketplace[character.id]
      current.activeRolls = current.activeRolls.filter((roll) => roll.characterId !== character.id)
      await saveState(current)
      return conn.reply(m.chat, `Compraste *${character.name}* por ${listing.price} ${current.currency.name}.`, m)
    })
  }

  if (action === 'info' && normalizeMudaeIdentity(text) !== 'mudae') return

  if (action === 'onmudae' || action === 'offmudae') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede activar o desactivar Mudae.', m)
    return withGroupLock(m.chat, async () => {
      const state = await loadState(m.chat)
      const wasEnabled = state.enabled
      state.enabled = action === 'onmudae'
      if (state.enabled && !wasEnabled) state.enabledAt = Date.now()
      if (!state.enabled) {
        state.activeRolls = []
        state.guessGame = null
        for (const [timerKey, timer] of playerInactivityTimers) {
          if (timerKey.startsWith(`${m.chat}:`)) {
            clearTimeout(timer)
            playerInactivityTimers.delete(timerKey)
          }
        }
      } else {
        const owners = new Set(state.characters
          .filter((character) => character.owner && !dragonBallIdSet.has(character.id))
          .map((character) => normalizeJid(character.owner)))
        for (const owner of owners) {
          if (!Number(state.playerInactivityNextAt?.[owner])) {
            markPlayerMudaeActivity(state, owner)
          }
          schedulePlayerInactivityRelease(conn, m.chat, owner, Number(state.playerInactivityNextAt[owner]))
        }
      }
      await saveState(state)
      return conn.reply(m.chat, `🎴 *MUDAE ${state.enabled ? 'ACTIVADO' : 'DESACTIVADO'}*\nEste grupo ${state.enabled ? 'ya puede jugar' : 'ya no puede jugar'}.`, m)
    })
  }

  if ((action === 'info' && normalizeMudaeIdentity(text) === 'mudae') || action === 'infomudae') {
    const current = await loadState(m.chat)
    const catalog = await loadCatalog()
    let claimed = 0
    for (const character of current.characters) {
      if (character.owner) claimed += 1
    }
    const withImage = catalog.characters.filter((character) => character.imageUrl || character.localMediaPath).length
    const withoutImage = catalog.pendingImageCharacters.length + catalog.characters.length - withImage
    const total = withImage + withoutImage
    const imagePercent = total ? ((withImage / total) * 100).toFixed(1) : '0.0'
    const remaining = current.characters.length - claimed
    const remainingPercent = current.characters.length ? ((remaining / current.characters.length) * 100).toFixed(1) : '0.0'
    const enabledAt = Number(current.enabledAt || current.createdAt) || 0
    const enabledDate = enabledAt
      ? `${new Date(enabledAt).toLocaleString('es-AR')}${current.enabledAt ? '' : ' (fecha aproximada)'}`
      : 'Sin registro'
    const status = current.enabled
      ? `Activado desde: *${enabledDate}*`
      : `Estado: *Desactivado*${enabledDate !== 'Sin registro' ? `\nÚltima activación: *${enabledDate}*` : ''}`
    const resetStatus = String(current.resetMessage || '').trim() || (remaining
      ? `Cuando se me cante o si llenan los albumes que tiene pocos con _%albumesp 1_ verán por pagina.`
      : 'Los personajes actuales ya están reclamados; listo para reiniciar.')

    return conn.reply(
      m.chat,
      `╭━━━〔 🎴 *ESTADO DE MUDAE* 〕━━━╮
${status}

Personajes con imagen: *${withImage.toLocaleString('es-AR')}* (${imagePercent}%)
Personajes sin imagen: *${withoutImage.toLocaleString('es-AR')}* (${total ? ((withoutImage / total) * 100).toFixed(1) : '0.0'}%)

📚 Álbumes: *${current.albums.length.toLocaleString('es-AR')}*
🎴 Personajes totales: *${total.toLocaleString('es-AR')}*
👑 Reclamados: *${claimed.toLocaleString('es-AR')}*
✨ Disponibles: *${remaining.toLocaleString('es-AR')}* (${remainingPercent}%)

🔄 Fecha de reinicio: *${resetStatus}*
╰━━━━━━━━━━━━━━━━━━━━╯`,
      m
    )
  }

  if (action === 'menumudae') {
  const current = await loadState(m.chat)
  const rollPackPrice = MUDAE_CONFIG.KIOSK_PRICES.extraRolls
  const claimPrice = MUDAE_CONFIG.KIOSK_PRICES.extraClaim
  const firstWishlistPrice = getWishlistUpgradePrice(MUDAE_CONFIG.WISHLIST_LIMIT)

  const dragonBallSection = `\n\n*ESFERAS DEL DRAGÓN*

▸ *%shenlong libertad <personaje>*
> Liberá un personaje que no pertenezca a alguien que reunió las esferas.
▸ *%shenlong admirar <nombre exacto>*
> Sumá 1767 de valor a un personaje.
▸ *%shenlong riqueza [@personas + @me]*
> Repartí 1500 monedas entre las personas elegidas.
▸ *%shenlong bendicion [@persona]*
> Sumá 17 de valor a cada personaje de esa persona.
▸ *%addimgdragon <1-7>*
> Respondé a una imagen para agregarla al álbum de las esferas (owner).
▸ *%addimgshen*
> Guardá la imagen que aparecerá al conceder un deseo (owner).`

  const adminSection = `\n\n*APUESTAS*

▸ *%bm · %banm · %bankm · %bancom*
> Consultá tu saldo y usalo para apostar con %retom o %casinom.
▸ *%casinom <cantidad>*
> Apostá hasta 500 ${current.currency.emoji} ${current.currency.name}.
▸ *%retom <cantidad>*
> Creá una apuesta de moneda entre participantes.
▸ *%apostarp <tu pj> + @persona: <pj1>, <pj2>*
> Apostá personajes; cada invitado puede apostar varios y aceptarlos todos a la vez.
▸ *%apostarp aceptar*
> Aceptá los personajes apostados a tu nombre.
▸ *%apostarp iniciar*
> Iniciá cuando todos hayan aceptado. Después del turno de números, el creador sortea.
▸ *%apostarp numero <n>*
> Elegí un número distinto; el rango puede ser del 1 al 10 o hasta el 20.` + (isAdmin || isOwner || isROwner
    ? `\n\n*ADMIN*

▸ *%mudae jugadores [página]*
> Consultá la lista de jugadores.
▸ *%edit mudae reinicio + <texto>*
> Personalizá el aviso de reinicio.
▸ *%edit mudae moneda <nombre> + <emoji>*
> Configurá el nombre y emoji de la moneda del grupo.
▸ *%edit mudae inactividad + HH:MM*
> Definí cuándo empieza la liberación automática (ej.: 01:30 o 00:15); después continúa cada 12 h.`
    : '') + dragonBallSection

  const imageSection = `\n\n*SUGERENCIAS*

▸ *%addalbum <nombre>*
> Proponé un álbum nuevo.
▸ *%addpj <album> + <nombre>*
> Proponé un personaje con imagen. Si se acepta, sumás 1 RW de aporte (hasta 10 guardados).

*IMÁGENES*

▸ *%pjsimg [página]*
> Consultá los personajes que todavía no tienen imagen.
▸ *%pjsimg + <álbum>*
> Filtrá los personajes sin imagen por álbum.
▸ *%imgpj [nombre] · %imgp*
> Buscá una imagen al azar o de un personaje sin foto. Espera actual de ${formatSpellWait(getImageCooldownMs(current))}.
▸ *%edit tiempo impg + bajar/subir*
> Ajustá la espera de imágenes en 10 segundos (admin u owner).
> Reaccioná 😂 para ver otra o ❤️ para guardar cualquiera de las imágenes mostradas durante 1 minuto.
▸ *%buscarpjs <serie>*
> Buscá hasta 100 personajes de una serie.
▸ *%buscarpjs <serie> + <número>*
> Elegí una serie cuando la búsqueda muestre varias coincidencias.
▸ *%ingresarpjs <álbum> + <cantidad>*
> Respondé a la lista para ingresar de 1 a 100 personajes (owner). Si el álbum no existe, reaccioná ❤️ para crearlo y agregarlos.
▸ *%nuevoalbum [nombre]*
> Respondé al resultado de %buscarpjs para crear un álbum con esos personajes sin imagen (owner).
▸ *%addimg <nombre>*
> Respondé a una imagen para agregarla. Cada 3 imágenes sumás 1 RW de aporte (hasta 10 guardados).`

  const ownerSection = await hasOwnerAccess()
    ? `\n\n*OWNER*

▸ *%onmudae*
> Activá el juego en este grupo.
▸ *%offmudae*
> Pausá el juego en este grupo.
▸ *%sugp*
> Revisá las propuestas de personajes.
▸ *%aprobarp · %aceptarp*
> Aprobá una propuesta de personaje.
▸ *%denegarp*
> Rechazá una propuesta de personaje.
▸ *%sugalb*
> Revisá las sugerencias de álbumes.
▸ *%aprobaralb*
> Aprobá una sugerencia de álbum.
▸ *%denegaralb*
> Rechazá una sugerencia de álbum.
▸ *%editp*
> Editá los datos de un personaje.
▸ *%editimgp*
> Modificá la imagen de un personaje.
▸ *%delp*
> Eliminá un personaje.
▸ *%delalbum*
> Eliminá un álbum.
▸ *%overp <personaje>*
> Consultá personajes especiales antes de que sean reclamados.
▸ *%borrarjugador*
> Quitá los reclamos de una persona.`
    : ''

  const menuText = `🎴 *MUDAE*
> Coleccioná personajes, intercambiá y competí dentro del grupo.

*JUGAR*

▸ *%rw*
> Hacé una tirada y reclamá al personaje con ❤️.
▸ *%votarp <nombre>*
> Votá por un personaje para aumentar su valor.
▸ *%cajam*
> Abrí la caja si tenés al menos 50 ${current.currency.name}; una vez cada 4 h.
▸ *%cd*
> Consultá tus tiradas y reclamos.
▸ *%adivinarp*
> Adiviná al personaje en 4 min para ganar +1 voto; esperá 2 min al terminar.
▸ *%muterw*
> Ocultá las menciones de tus RW.
▸ *%unmuterw*
> Reactivá las menciones de tus RW.

*PERSONAJES*

▸ *%pjs · %inv [página]*
> Mirá tu colección o la de otra persona.
▸ *%pjs <persona> + <álbum>*
> Filtrá una colección por álbum.
▸ *%verlibres [página]*
> Explorá los personajes disponibles.
▸ *%albumesp [página] · %albumesp asc · %albumesp desc*
> Consultá los álbumes ordenados por cantidad; asc muestra primero los que tienen 0 personajes.
▸ *%ainfo <álbum> [página]*
> Mirá los personajes de un álbum.
▸ *%vp · %infop <nombre>*
> Consultá la imagen y los datos de un personaje.
▸ *%liberarp <nombre>*
> Liberá un personaje propio y recibí 50 ${current.currency.name}.
▸ *%regalarp <nombre> @usuario*
> Transferí un personaje a otro usuario.
▸ *%suertep <nombre>*
> Cambiá uno propio por uno libre al azar, de valor igual o menor (cada 12 h; no salen GIFs).

◈ *RANKINGS Y ESTADÍSTICAS*
▸ *%topp · %toppj*
> Consultá el ranking por valor total.
▸ *%topp + <álbum> · %toppj + <álbum>*
> Mirá quién tiene más valor y personajes de ese álbum y cuántos siguen libres.
▸ *%gpjs*
> Consultá el top 50 de personajes por valor.
▸ *%topk*
> Mirá el ranking por saldo de ${current.currency.name}.
▸ *%infomudae*
> Consultá las estadísticas generales del grupo.

*INTERCAMBIOS Y VENTAS*

▸ *%cambiarp · %tradepj <tu pj> + <pj ajeno>*
> Proponé un intercambio de personajes.
▸ *%cambiarp <cantidad> + <pj ajeno>*
> Ofrecé moneda por el personaje de otra persona.
▸ *%cambiarp <tu pj> + <cantidad> + @usuario*
> Ofrecé tu personaje a cambio de moneda.
▸ *%acambio*
> Aceptá una propuesta de intercambio.
▸ *%venderp <personaje> + <precio>*
> Publicá un personaje a la venta.
▸ *%comprarp <personaje>*
> Comprá un personaje publicado.
▸ *%rventap <personaje>*
> Retirá tu publicación de venta.

*WISHLIST Y KIOSKO*

◈ *MASCOTAS*
▸ *%mascotap <personaje> + <emoji>*
> Elegí una mascota. Podés tener varias: la primera cuesta 1000 monedas y cada una siguiente suma 500 al precio.
▸ *%alimentarp <mascota>*
> Alimentá a tu mascota por 200 monedas y protegela durante 3 días.

◈ *DESEADOS*
▸ *%wish <nombre>*
> Guardá un personaje deseado. Si lo reclamás al aparecer, ganás 50 ${current.currency.name} +25 por cada otra persona que lo deseaba.
▸ *%wishr <nombre>*
> Quitá un personaje de tu lista de deseados.
▸ *%wishl*
> Consultá tu wishlist.

◈ *TIENDA Y MEJORAS*
▸ *%kiosko*
> Consultá saldo, batería por color, precios y personajes en venta.
▸ *%comprarrw*
> Comprá +1 RW permanente por ${rollPackPrice}.
▸ *%comprarclaim*
> Comprá 1 reclamo por ${claimPrice} (uno por día).
▸ *%comprarwish*
> Sumá hasta 2 lugares en la wishlist. Empieza en ${firstWishlistPrice} y aumenta con cada compra (máximo 16).

*HECHIZOS TEMPORALES*

▸ *%list mudae hechizos*
> Consultá los efectos, dueños y vencimientos de las cartas. Reclamá una carta cuando salga en RW.
▸ *%robarclaim @persona*
> Robá un reclamo disponible.
▸ *%robarvalor <origen> + <personaje tuyo>*
> Transferí 167 de valor a tu personaje.
▸ *%imanalb <album>*
> Elegí el álbum para el imán.
▸ *%robarmoneda @persona*
> Robá 45 monedas.
▸ *%embrujar @persona*
> Bloqueá sus RW durante 1 h, sin impedir que reclame.
▸ *%lastimarp <personaje>*
> Quitá hasta 450 de valor a un personaje.
▸ *%sanarp <personaje>*
> Sumá 300 de valor a un personaje.
▸ *%excluiralb <album>*
> Excluí un álbum por 76 monedas al día. Máximo 3 activos; repetir el comando acumula tiempo.${imageSection}${adminSection}${ownerSection}`

  return conn.sendMessage(m.chat, { text: formatMudaeMenu(menuText) }, { quoted: m })
}


  if (action === 'verlibres') {
    const input = String(text || '').trim()
    const pageText = input
    const page = pageText ? Number(pageText) : 1
    if (!/^\d+$/.test(pageText || '1') || !Number.isInteger(page) || page < 1) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}verlibres [página]`, m)
    }
    const current = await loadState(m.chat)
    const rankEmojis = getCharacterRankEmojis(current)
    const freeCharacters = current.characters
      .filter((character) => isMudaeRollableCharacter(character) && !character.owner)
      .sort((first, second) =>
        first.album.localeCompare(second.album, 'es') || first.name.localeCompare(second.name, 'es')
      )
    if (!freeCharacters.length) return conn.reply(m.chat, '🎴 No hay personajes libres en este grupo.', m)

    const pageSize = 50
    const totalPages = Math.ceil(freeCharacters.length / pageSize)
    if (page > totalPages) {
      return conn.reply(m.chat, `Esa página no existe. Hay ${totalPages}; usa ${usedPrefix}verlibres 1 para empezar.`, m)
    }
    const pageCharacters = freeCharacters.slice((page - 1) * pageSize, page * pageSize)
    const lines = pageCharacters.map((character, index) => {
      const isLockedGift = character.isGift || character.mediaType === 'video'
      const label = isLockedGift ? '🔒 GIF especial oculto' : `*${formatCharacterDisplayName(current, character, rankEmojis)}*`
      return `${(page - 1) * pageSize + index + 1}. ${label} — ${character.album} · ${formatMoney(character.value)}`
    })
    const nextPageHint = page < totalPages ? `\n➡️ Siguiente página: ${usedPrefix}verlibres ${page + 1}` : ''
    return sendLongText(
      conn,
      m.chat,
      `✨ *PERSONAJES LIBRES*\n📄 Página ${page} de ${totalPages}\n\n${lines.join('\n')}\n\nLibres: ${freeCharacters.length}${nextPageHint}`,
      m
    )
  }

  if (action === 'cd') {
    const current = await loadState(m.chat)
    const now = Date.now()
    const formatWait = (time) => {
      const totalSeconds = Math.ceil(Math.max(0, time) / 1000)
      const minutes = Math.floor(totalSeconds / 60)
      const seconds = totalSeconds % 60
      return minutes ? `${minutes} min ${seconds} s` : `${seconds} s`
    }
    const rollCooldownAt = Number(current.rollCooldowns[actor] || 0)
    const rollCooldown = rollCooldownAt - now
    const claimCooldownAt = Number(current.claimCooldowns[actor] || 0)
    const claimCooldown = claimCooldownAt - now
    const voteCooldown = Number(current.voteCooldowns[actor] || 0) - now
    const boxCooldown = Number(current.luckyBoxCooldowns?.[actor] || 0) - now
    const luckCooldown = Number(current.tradeCooldowns?.[actor] || 0) - now
    const recordedRollCount = Number(current.rollCounts[actor] || 0)
    const rollCount = rollCooldownAt > 0 && rollCooldown <= 0 ? 0 : recordedRollCount
    const recordedClaimCount = Number(current.claimCounts[actor] || 0)
    const claimCount = claimCooldown > 0
      ? recordedClaimCount
      : claimCooldownAt > 0 || recordedClaimCount >= MUDAE_CONFIG.CLAIM_LIMIT
        ? 0
        : recordedClaimCount
    const bonusClaimCredits = Number(current.bonusClaimCredits[actor] || 0)
    const activeRolls = current.activeRolls.filter((roll) => roll.expiresAt > now)
    const activeCharacterIds = new Set(activeRolls.map((roll) => roll.characterId))
    const hasAvailableCharacter = [...current.characters, ...SPELL_CARDS].some((character) => !activeCharacterIds.has(character.id) && (!isSpellCard(character) || !getActiveSpellHolder(current, character.id, now)))
    const hasActiveVote = voteCooldown > 0
    const voteWait = voteCooldown >= 60 * 60 * 1000
      ? `${Math.ceil(voteCooldown / (60 * 60 * 1000))}h`
      : `${Math.max(1, Math.ceil(voteCooldown / (60 * 1000)))}min`
    const rollLimit = getRollLimitFor(current, actor, now)
    const remainingRolls = Math.max(0, rollLimit - rollCount)
    const waits = [
      `🎲 Tiradas RW: ${remainingRolls}/${rollLimit}${Number(current.contributionRollCredits?.[actor] || 0) ? ` +${Number(current.contributionRollCredits[actor])} de aportes (se gastan primero)` : ''}${!hasAvailableCharacter ? ' · no hay personajes para tirar' : !hasActiveVote ? ' · necesitás votar' : rollCooldown > 0 ? ` · disponibles en ${formatWait(rollCooldown)}` : ''}`,
      `❤️ Reclamos: ${Math.max(0, MUDAE_CONFIG.CLAIM_LIMIT - claimCount)}/${MUDAE_CONFIG.CLAIM_LIMIT}${bonusClaimCredits ? ` +${bonusClaimCredits} extra · se gastan primero` : ''}${claimCooldown > 0 ? ` · ${bonusClaimCredits ? 'los normales vuelven' : 'disponibles'} en ${formatWait(claimCooldown)}` : ''}`,
      `🗳️ Voto: ${voteCooldown > 0 ? `disponible en ${voteWait}` : 'disponible'}`,
    ]
    waits.push(`\u{1F4E6} Cajam: ${boxCooldown > 0 ? `disponible en ${formatWait(boxCooldown)}` : 'disponible'}`)
    waits.push(`\u{1F340} Suertep: ${luckCooldown > 0 ? `disponible en ${formatWait(luckCooldown)}` : 'disponible'}`)
    return conn.reply(m.chat, `⏳ *TUS ESPERAS*\n${waits.join('\n')}`, m)
  }

  const mudaeArgs = String(text || '').trim()
  const [mudaeSubcommand = '', ...mudaeRest] = mudaeArgs.split(/\s+/)
  if (action === 'mudae' && ['jugadores', 'fecha'].includes(normalizeMudaeIdentity(mudaeSubcommand))) {
    if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo admins y owners pueden usar la administración de Mudae.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const subcommand = normalizeMudaeIdentity(mudaeSubcommand)
      if (subcommand === 'fecha') {
        const customText = mudaeRest.join(' ').trim()
        if (!customText) return conn.reply(m.chat, `Uso: ${usedPrefix}mudae fecha <texto>\nPara volver al texto original: ${usedPrefix}mudae fecha predeterminado`, m)
        if (customText.length > 200) return conn.reply(m.chat, 'El texto puede tener como máximo 200 caracteres.', m)
        current.resetMessage = ['predeterminado', 'default', 'reset'].includes(normalizeMudaeIdentity(customText)) ? '' : customText
        await saveState(current)
        return conn.reply(m.chat, current.resetMessage
          ? `✅ El texto de Fecha de reinicio ahora es: ${current.resetMessage}`
          : '✅ Se restauró el texto predeterminado de Fecha de reinicio.', m)
      }

      const pageText = mudaeRest[0] || '1'
      const page = Number(pageText)
      if (!/^\d+$/.test(pageText) || !Number.isInteger(page) || page < 1) {
        return conn.reply(m.chat, `Uso: ${usedPrefix}mudae jugadores [página]`, m)
      }
      const counts = new Map()
      for (const character of current.characters) {
        const owner = normalizeJid(character.owner)
        if (owner) counts.set(owner, (counts.get(owner) || 0) + 1)
      }
      const owners = [...counts.keys()].sort((left, right) => left.localeCompare(right))
      const pageSize = 50
      const totalPages = Math.max(1, Math.ceil(owners.length / pageSize))
      if (page > totalPages) return conn.reply(m.chat, `Solo hay ${totalPages} página(s) de jugadores.`, m)
      const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
      const entries = await Promise.all(owners.slice((page - 1) * pageSize, page * pageSize).map(async (owner) => {
        const aliases = getIdentityAliases(current, owner, groupMetadata)
        const phone = [...aliases].map(getPhoneNumber).find(Boolean) || getPhoneNumber(owner)
        const { label } = await getUserDisplay(owner, phone)
        const mentionJid = phone ? `${phone}@s.whatsapp.net` : ''
        return {
          line: `${mentionJid ? `@${phone}` : label} · ${counts.get(owner)} personaje(s) · ID: ${owner}`,
          mentionJid,
        }
      }))
      const lines = entries.length ? entries.map(({ line }) => line) : ['Todavía no hay personajes reclamados.']
      return sendLongText(
        conn,
        m.chat,
        `👥 *JUGADORES DE MUDAE* · Página ${page}/${totalPages}\nTotal: ${owners.length}\n\n${lines.join('\n')}`,
        m,
        entries.map(({ mentionJid }) => mentionJid).filter(Boolean)
      )
    })
  }

  if (action === 'borrarjugador') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede borrar jugadores de Mudae.', m)
    const mentions = await getMentionedJids(m, conn, text)
    const identifier = mentions[0] || getUserIdentifier(text)
    if (!identifier || normalizeJid(identifier) === actor) {
      return conn.reply(m.chat, `Indica a quién borrar: ${usedPrefix}borrarjugador @usuario|número|ID`, m)
    }
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const candidates = new Set([
        ...current.characters.map((character) => normalizeJid(character.owner)),
        ...Object.keys(current.claimantAliases || {}),
        ...Object.keys(current.users || {}),
      ].filter(Boolean))
      const targetAliases = getIdentityAliases(current, identifier, groupMetadata)
      const matches = [...candidates].filter((candidate) =>
        [...getIdentityAliases(current, candidate, groupMetadata)].some((alias) => targetAliases.has(alias))
      )
      if (!matches.length) return conn.reply(m.chat, 'No encontré a esa persona entre los datos de Mudae de este grupo.', m)
      if (matches.length > 1) return conn.reply(m.chat, 'Ese número o ID coincide con más de un jugador; usa su ID exacto de %mudae jugadores.', m)
      const [owner] = matches
      const aliases = getIdentityAliases(current, owner, groupMetadata)
      const protectedMascot = current.characters.find((character) =>
        aliases.has(normalizeJid(character.owner)) && isMascotProtected(current, character)
      )
      if (protectedMascot) {
        return conn.reply(m.chat, `No puedo borrar a ese jugador mientras *${protectedMascot.name}* siga protegido como mascota.`, m)
      }
      let removed = 0
      for (const character of current.characters) {
        if (aliases.has(normalizeJid(character.owner))) {
          character.owner = null
          delete character.claimedAt
          removed += 1
        }
      }
      for (const key of [
        'rollCounts', 'rollCooldowns', 'claimCounts', 'claimCooldowns', 'tradeCooldowns',
        'voteCooldowns', 'pendingVotes', 'guessVoteCredits', 'acceptedCharacterAdds', 'acceptedImageAdds', 'bonusClaimCredits',
        'luckyBoxCooldowns', 'claimPenalties', 'bonusRollCredits', 'bonusRollExpirations',
        'contributionRollCredits', 'contributionImageProgress', 'excludedAlbumsByUser',
      ]) {
        for (const identity of Object.keys(current[key] || {})) {
          if (aliases.has(normalizeJid(identity))) delete current[key][identity]
        }
      }
      for (const identity of Object.keys(current.users || {})) {
        if (aliases.has(normalizeJid(identity))) delete current.users[identity]
      }
      for (const identity of Object.keys(current.claimantAliases || {})) {
        if (aliases.has(normalizeJid(identity)) || (current.claimantAliases[identity] || []).some((alias) => aliases.has(normalizeUserAlias(alias)))) {
          delete current.claimantAliases[identity]
        }
      }
      await saveState(current)
      return conn.reply(m.chat, `✅ Se borró al jugador ${owner} de este grupo y se liberaron ${removed} personaje(s).`, m)
    })
  }

  const state = await ensureEnabled(m, conn)
  if (!state) return

  if (action === 'sugpj') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede ver las sugerencias pendientes.', m)
    const suggestions = [...(state.pendingCharacterSuggestions || [])]
      .sort((left, right) => Number(left.suggestedAt || 0) - Number(right.suggestedAt || 0))
    if (!suggestions.length) return conn.reply(m.chat, 'No hay sugerencias de personajes pendientes en este grupo.', m)
    const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
    const entries = await Promise.all(suggestions.map(async (item, index) => {
      const suggester = normalizeJid(item.suggestedBy)
      const { label: suggesterName, mentionJid } = await getUserDisplay(suggester)
      const date = new Date(Number(item.suggestedAt || Date.now())).toLocaleString('es-AR')
      const taggedSuggester = mentionJid ? `@${mentionJid.split('@')[0]} (${suggesterName})` : suggesterName
      return {
        line: `${index + 1}. *${item.name}*\n   Album: ${item.album}\n   Sugirio: ${taggedSuggester}\n   Fecha: ${date}`,
        mentionJid,
      }
    }))
    return sendLongText(
      conn,
      m.chat,
      `SUGERENCIAS PENDIENTES (${suggestions.length})\n\n${entries.map(({ line }) => line).join('\n\n')}\n\nAprueba con *${usedPrefix}aprobarpj <nombre>* o deniega con *${usedPrefix}denegarpj <nombre>*.`,
      m,
      [...new Set(entries.map(({ mentionJid }) => mentionJid).filter(Boolean))]
    )
  }

  if (action === 'sugalb') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los owners pueden revisar sugerencias de álbumes.', m)
    const suggestions = [...(state.pendingAlbumSuggestions || [])]
      .sort((left, right) => Number(left.suggestedAt || 0) - Number(right.suggestedAt || 0))
    if (!suggestions.length) return conn.reply(m.chat, 'No hay sugerencias de álbumes pendientes en este grupo.', m)
    const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
    const entries = await Promise.all(suggestions.map(async (item, index) => {
      const suggester = normalizeJid(item.suggestedBy)
      const { label, mentionJid } = await getUserDisplay(suggester)
      const who = mentionJid ? `@${mentionJid.split('@')[0]} (${label})` : label
      const date = new Date(Number(item.suggestedAt || Date.now())).toLocaleString('es-AR')
      return { line: `${index + 1}. *${item.name}*\n   Sugirió: ${who}\n   Fecha: ${date}`, mentionJid }
    }))
    return sendLongText(conn, m.chat,
      `SUGERENCIAS DE ÁLBUMES (${suggestions.length})\n\n${entries.map(({ line }) => line).join('\n\n')}\n\nAprueba con *${usedPrefix}aprobaralb <nombre>* o deniega con *${usedPrefix}denegaralb <nombre>*; también puedes usar *${usedPrefix}addalbum <nombre>* para sugerir uno.`,
      m,
      [...new Set(entries.map(({ mentionJid }) => mentionJid).filter(Boolean))]
    )
  }

  if (action === 'aprobaralb') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los owners pueden aprobar sugerencias de álbumes.', m)
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}aprobaralb <nombre>`, m)
    const matches = findPendingAlbumSuggestions(state, query)
    if (matches.length > 1) return conn.reply(m.chat, `Coincide con varias sugerencias:\n${matches.map((item) => `• ${item.name}`).join('\n')}\nEscribe el nombre completo.`, m)
    if (!matches.length) return conn.reply(m.chat, 'No encontré una sugerencia pendiente con ese nombre.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const freshMatches = findPendingAlbumSuggestions(current, query)
      if (freshMatches.length > 1) return conn.reply(m.chat, `Coincide con varias sugerencias:\n${freshMatches.map((item) => `• ${item.name}`).join('\n')}\nEscribe el nombre completo.`, m)
      const suggestion = freshMatches[0]
      if (!suggestion) return conn.reply(m.chat, 'Esa sugerencia ya no está pendiente.', m)
      let created = false
      await withCatalogLock(async () => {
        const catalog = await loadCatalog()
        created = !catalog.albums.some((album) => normalizeMudaeIdentity(album) === normalizeMudaeIdentity(suggestion.name))
        if (created) addCatalogAlbum(catalog, suggestion.name, { restore: true })
        if (created) await saveCatalog(catalog)
        syncStateWithCatalog(current, catalog)
      })
      current.pendingAlbumSuggestions = current.pendingAlbumSuggestions.filter((item) => item.id !== suggestion.id)
      await saveState(current)
      return conn.reply(m.chat, created
        ? `✅ Álbum *${suggestion.name}* aprobado y agregado al catálogo global.`
        : `✅ *${suggestion.name}* ya existía en el catálogo; quité la sugerencia pendiente.`, m)
    })
  }

  if (action === 'denegaralb') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los owners pueden denegar sugerencias de álbumes.', m)
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}denegaralb <nombre>`, m)
    const matches = findPendingAlbumSuggestions(state, query)
    if (matches.length > 1) return conn.reply(m.chat, `Coincide con varias sugerencias:\n${matches.map((item) => `• ${item.name}`).join('\n')}\nEscribe el nombre completo.`, m)
    if (!matches.length) return conn.reply(m.chat, 'No encontré una sugerencia pendiente con ese nombre.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const freshMatches = findPendingAlbumSuggestions(current, query)
      if (freshMatches.length > 1) return conn.reply(m.chat, `Coincide con varias sugerencias:\n${freshMatches.map((item) => `• ${item.name}`).join('\n')}\nEscribe el nombre completo.`, m)
      const suggestion = freshMatches[0]
      if (!suggestion) return conn.reply(m.chat, 'Esa sugerencia ya no está pendiente.', m)
      current.pendingAlbumSuggestions = current.pendingAlbumSuggestions.filter((item) => item.id !== suggestion.id)
      await saveState(current)
      return conn.reply(m.chat, `🗑️ Sugerencia de álbum *${suggestion.name}* denegada.`, m)
    })
  }

  if (action === 'aceptarpj') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede aceptar sugerencias.', m)
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}aceptarpj <nombre>`, m)
    const pendingMatches = findPendingCharacterSuggestions(state, query)
    if (pendingMatches.length > 1) return replyAmbiguous(conn, m, pendingMatches)
    if (!pendingMatches.length) return conn.reply(m.chat, 'No encontre una sugerencia pendiente con ese nombre.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.pendingCharacterSuggestions = Array.isArray(current.pendingCharacterSuggestions) ? current.pendingCharacterSuggestions : []
      const freshMatches = findPendingCharacterSuggestions(current, query)
      if (freshMatches.length > 1) return replyAmbiguous(conn, m, freshMatches)
      const suggestion = freshMatches[0]
      if (!suggestion) return conn.reply(m.chat, 'Esa sugerencia ya no esta pendiente.', m)
      const suggester = normalizeJid(suggestion.suggestedBy)
      const recordedSuggester = await resolvePhoneJid(conn, m.chat, suggester) || suggester
      const acceptedAt = Date.now()
      const accepted = {
        ...suggestion,
        owner: null,
        addedBy: recordedSuggester,
        addedAt: acceptedAt,
      }
      const identity = normalizeMudaeIdentity(accepted.name)
      let alreadyAdded = false
      await withCatalogLock(async () => {
        const catalog = await loadCatalog()
        if (catalog.characters.some((item) => normalizeMudaeIdentity(item.name) === identity)) {
          alreadyAdded = true
          return
        }
        catalog.characters.push(normalizeCatalogCharacter(accepted))
        addCatalogAlbum(catalog, accepted.album, { restore: true })
        await saveCatalog(catalog)
        syncStateWithCatalog(current, catalog)
      })
      current.pendingCharacterSuggestions = current.pendingCharacterSuggestions.filter((item) => item.id !== suggestion.id)
      if (alreadyAdded) {
        await saveState(current)
        await deleteCloudinaryMedia(suggestion.cloudinaryPublicId, suggestion.mediaType || 'image').catch((error) => {
          console.error('[MUDAE] No se pudo borrar el medio de una sugerencia ya agregada:', error?.stack || error)
        })
        await removeLocalMudaeMedia(suggestion.localMediaPath)
        return conn.reply(m.chat, `*${suggestion.name}* ya estaba en el catálogo; quité la sugerencia pendiente sin duplicarlo.`, m)
      }
      const contribution = recordAcceptedCharacterContribution(current, suggester)
      const bonusCharacter = await adjustInventoryValue(current, suggester, 69, false)
      await saveState(current)
      const reward = bonusCharacter
        ? `\n\n*${bonusCharacter.name}* subio +${formatMoney(69)} y ahora vale *${formatMoney(bonusCharacter.value)}*. Felicitaciones!`
        : '\n\nNo se pudo aplicar el aumento porque todavia no tiene personajes reclamados.'
      return conn.sendMessage(m.chat, withNewsletterForwardContext({
        text: `SUGERENCIA ACEPTADA\n\n*${accepted.name}*\nAlbum: ${accepted.album}${reward}${formatContributionReward(contribution, suggester)}\n\n@${suggester.split('@')[0]}, tu personaje fue aceptado.`,
        mentions: suggester ? [suggester] : [],
      }), { quoted: m })
    }).catch(async (error) => {
      console.error('[MUDAE] No se pudo aceptar una sugerencia:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo aceptar la sugerencia.\n> ${error.message}`, m)
    })
  }

  if (action === 'denegarpj') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede denegar sugerencias.', m)
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}denegarpj <nombre>`, m)
    const pendingMatches = findPendingCharacterSuggestions(state, query)
    if (pendingMatches.length > 1) return replyAmbiguous(conn, m, pendingMatches)
    if (!pendingMatches.length) return conn.reply(m.chat, 'No encontre una sugerencia pendiente con ese nombre.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.pendingCharacterSuggestions = Array.isArray(current.pendingCharacterSuggestions) ? current.pendingCharacterSuggestions : []
      const freshMatches = findPendingCharacterSuggestions(current, query)
      if (freshMatches.length > 1) return replyAmbiguous(conn, m, freshMatches)
      const suggestion = freshMatches[0]
      if (!suggestion) return conn.reply(m.chat, 'Esa sugerencia ya no esta pendiente.', m)
      current.pendingCharacterSuggestions = current.pendingCharacterSuggestions.filter((item) => item.id !== suggestion.id)
      const suggester = normalizeJid(suggestion.suggestedBy)
      const affectedCharacter = await adjustInventoryValue(current, suggester, -69, false)
      await saveState(current)
      try {
        await deleteCloudinaryMedia(suggestion.cloudinaryPublicId, suggestion.mediaType || 'image')
      } catch (error) {
        console.error('[MUDAE] Se rechazo la sugerencia, pero no se pudo borrar su imagen:', error?.stack || error)
      }
      const consequence = affectedCharacter
        ? `\n\n*${affectedCharacter.name}* bajo ${formatMoney(69)} y ahora vale *${formatMoney(affectedCharacter.value)}*.`
        : '\n\nNo se pudo aplicar la baja porque todavia no tiene personajes reclamados.'
      return conn.sendMessage(m.chat, withNewsletterForwardContext({
        text: `SUGERENCIA DENEGADA\n\n*${suggestion.name}* no fue agregado al album *${suggestion.album}*.\n@${suggester.split('@')[0]}, tu sugerencia fue denegada.${consequence}`,
        mentions: suggester ? [suggester] : [],
      }), { quoted: m })
    }).catch(async (error) => {
      console.error('[MUDAE] No se pudo denegar una sugerencia:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo denegar la sugerencia.\n> ${error.message}`, m)
    })
  }

  if (action === 'adivinarpj') {
    const execution = beginCommandExecution(m, 'adivinarpj')
    if (!execution) return
    try {
      await m.react?.('⏳')
      if (normalizeMudaeIdentity(text) === 'terminar') {
        await withGroupLock(m.chat, async () => {
          const current = await loadState(m.chat)
          if (!current.guessGame) return conn.reply(m.chat, 'No hay una ronda de adivinar activa.', m)
          return revealGuessGame(conn, current, current.guessGame)
        })
      } else {
        await startGuessGame(m, conn, await loadState(m.chat))
      }
      await m.react?.('✅')
    } catch (error) {
      await m.react?.('❌')
      await withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        if (current.guessGame?.preparing) {
          current.guessGame = null
          await saveState(current)
        }
      })
      console.error('[MUDAE] No se pudo iniciar adivinarpj:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo iniciar la ronda.\n> ${error.message}`, m)
    } finally {
      execution.finish()
    }
  }

  if (action === 'addalbum') {
    const album = normalizeMudaeLabel(text)
    if (!album) return conn.reply(m.chat, `Uso: ${usedPrefix}addalbum <nombre>`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const catalog = await loadCatalog()
      if (catalog.albums.some((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(album))) {
        return conn.reply(m.chat, 'Ese álbum ya existe en el catálogo global.', m)
      }
      if (await hasOwnerAccess()) {
        await withCatalogLock(async () => {
          const lockedCatalog = await loadCatalog()
          if (!lockedCatalog.albums.some((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(album))) {
            addCatalogAlbum(lockedCatalog, album, { restore: true })
            await saveCatalog(lockedCatalog)
          }
          syncStateWithCatalog(current, lockedCatalog)
        })
        current.pendingAlbumSuggestions = (current.pendingAlbumSuggestions || [])
          .filter((item) => normalizeMudaeIdentity(item.name) !== normalizeMudaeIdentity(album))
        await saveState(current)
        return conn.reply(m.chat, `📚 Álbum *${album}* agregado directamente al catálogo global.`, m)
      }
      current.pendingAlbumSuggestions = Array.isArray(current.pendingAlbumSuggestions) ? current.pendingAlbumSuggestions : []
      if (current.pendingAlbumSuggestions.some((item) => normalizeMudaeIdentity(item.name) === normalizeMudaeIdentity(album))) {
        return conn.reply(m.chat, 'Ese álbum ya tiene una sugerencia pendiente en este grupo.', m)
      }
      current.pendingAlbumSuggestions.push({
        id: crypto.randomUUID(),
        name: album,
        suggestedBy: actor,
        suggestedAt: Date.now(),
      })
      await saveState(current)
      return conn.reply(m.chat, `📚 *SUGERENCIA DE ÁLBUM ENVIADA*\n${album}\nUn owner puede revisarla con ${usedPrefix}sugalb.`, m)
    })
  }

  if (action === 'pjsimg') {
    const catalog = await loadCatalog()
    const inputText = String(text || '').trim()
    let page = 1
    let albumQuery = ''
    if (inputText.startsWith('+')) {
      const match = /^\+\s*(.+?)(?:\s+(\d+))?$/.exec(inputText)
      if (!match) return conn.reply(m.chat, `Uso: ${usedPrefix}pjsimg + <álbum> [página]`, m)
      albumQuery = normalizeMudaeIdentity(match[1])
      page = Number(match[2] || 1)
    } else if (inputText) {
      if (!/^\d+$/.test(inputText)) return conn.reply(m.chat, `Uso: ${usedPrefix}pjsimg [página] o ${usedPrefix}pjsimg + <álbum> [página]`, m)
      page = Number(inputText)
    }
    if (!Number.isInteger(page) || page < 1) return conn.reply(m.chat, `Uso: ${usedPrefix}pjsimg [página]`, m)
    const album = albumQuery
      ? catalog.albums.find((item) => normalizeMudaeIdentity(item) === albumQuery)
      : null
    if (albumQuery && !album) return conn.reply(m.chat, `No encontré el álbum "${String(inputText).replace(/^\+\s*/, '').replace(/\s+\d+$/, '')}".`, m)
    const pending = [
      ...catalog.pendingImageCharacters,
      ...catalog.characters.filter((character) =>
        dragonBallIdSet.has(character.id) && !character.imageUrl && !character.localMediaPath
      ),
    ]
      .filter((character) => !album || normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(album))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    if (!pending.length) return conn.reply(m.chat, album ? `📚 *${album}* no tiene personajes sin imagen.` : 'No hay personajes pendientes de imagen.', m)
    const pageSize = 50
    const totalPages = Math.ceil(pending.length / pageSize)
    if (page > totalPages) return conn.reply(m.chat, `Esa página no existe. Hay ${totalPages}; usa ${usedPrefix}pjsimg${album ? ` + ${album}` : ''} 1.`, m)
    const rows = pending.slice((page - 1) * pageSize, page * pageSize)
      .map((character, index) => `${(page - 1) * pageSize + index + 1}. *${formatCharacterDisplayName(state, character)}* · ${character.album}`)
    return sendLongText(conn, m.chat, `🖼️ *PERSONAJES SIN IMAGEN*${album ? ` · ${album}` : ''}\nPágina ${page}/${totalPages} · ${pending.length} pendientes\n\n${rows.join('\n')}`, m)
  }

  if (action === 'penelizar' || action === 'delpena') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede administrar penalizaciones RW.', m)
    const mentions = await getMentionedJids(m, conn, text)
    const target = mentions[0]
    if (!target) return conn.reply(m.chat, `Uso: ${usedPrefix}${action} @usuario${action === 'penelizar' ? ' + razón' : ''}`, m)
    if (target === actor) return conn.reply(m.chat, 'No podés penalizarte a vos mismo.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      current.rwPenalties ||= {}
      if (action === 'delpena') {
        if (!current.rwPenalties[target]) return conn.reply(m.chat, 'Ese usuario no tiene una penalización RW activa.', m)
        delete current.rwPenalties[target]
        await saveState(current)
        return conn.sendMessage(m.chat, { text: `✅ Se quitó la penalización RW de @${target.split('@')[0]}.`, mentions: [target] }, { quoted: m })
      }
      const reason = String(text || '').split('+').slice(1).join('+').trim().slice(0, 300)
      if (!reason) return conn.reply(m.chat, `Indica la razón. Uso: ${usedPrefix}penelizar @usuario + razón`, m)
      const now = Date.now()
      current.rwPenalties[target] = { expiresAt: now + MUDAE_CONFIG.RW_PENALTY_DURATION, reason, issuer: actor }
      await saveState(current)
      return conn.sendMessage(m.chat, {
        text: `⛔ @${target.split('@')[0]} no podrá tirar %rw durante 50 minutos.\nRazón: ${reason}`,
        mentions: [target],
      }, { quoted: m })
    })
  }

  if (action === 'imgpj' || action === 'imgp') {
    if (!actor) return conn.reply(m.chat, 'No pude identificarte para registrar quién agrega la imagen.', m)
    const now = Date.now()
    const cooldownRemaining = getImageCooldownRemaining(state, actor, now)
    if (cooldownRemaining > 0) {
      await m.react?.('⏳')
      return conn.reply(m.chat, `⏳ Ya usaste %imgp recientemente. Esperá ${formatSpellWait(cooldownRemaining)} para volver a buscar una imagen.`, m)
    }
    imageSearchCooldowns.set(imageCooldownKey(state, actor), now)
    const catalog = await loadCatalog()
    const input = String(text || '').trim()
    let pending
    if (!input) {
      const candidates = catalog.pendingImageCharacters
      if (!candidates.length) {
        imageSearchCooldowns.delete(imageCooldownKey(state, actor))
        return conn.reply(m.chat, 'No hay personajes pendientes de imagen.', m)
      }
      pending = candidates[Math.floor(Math.random() * candidates.length)]
    } else {
      const parts = input.split('+').map((part) => part.trim()).filter(Boolean)
      const matches = parts.length === 2
        ? catalog.pendingImageCharacters.filter((character) =>
          makeCharacterIdentity(character.album, character.name) === makeCharacterIdentity(parts[0], parts[1])
        )
        : catalog.pendingImageCharacters.filter((character) =>
          normalizeUnparenthesizedName(character.name) === normalizeUnparenthesizedName(input)
        )
      if (matches.length > 1) {
        imageSearchCooldowns.delete(imageCooldownKey(state, actor))
        return replyAmbiguous(conn, m, matches)
      }
      pending = matches[0]
      if (!pending) {
        const alreadyAdded = catalog.characters.find((character) =>
          normalizeUnparenthesizedName(character.name) === normalizeUnparenthesizedName(input)
        )
        imageSearchCooldowns.delete(imageCooldownKey(state, actor))
        return conn.reply(m.chat, alreadyAdded
          ? `*${alreadyAdded.name}* ya tiene una imagen.`
          : 'No encontré ese personaje entre los que no tienen imagen. Revisa %pjsimg.', m)
      }
    }

    const query = `${pending.album} ${pending.name}`
    try {
      const results = await searchPinterestImages(query)
      const images = results.filter((result) =>
        result?.image_large_url || result?.image_medium_url || result?.image_small_url
      )
      if (!images.length) {
        imageSearchCooldowns.delete(imageCooldownKey(state, actor))
        return conn.reply(m.chat, `No encontré imágenes para *${query}* en Pinterest.`, m)
      }
      const session = {
        groupId: m.chat,
        requester: actor,
        characterId: pending.id,
        name: pending.name,
        album: pending.album,
        query,
        images,
        index: 0,
      }
      await sendImageSearchResult(conn, session, m)
    } catch (error) {
      imageSearchCooldowns.delete(imageCooldownKey(state, actor))
      console.error('[MUDAE] No se pudo buscar una imagen en Pinterest:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo buscar una imagen.\n> ${error.message}`, m)
    }
    return
  }

  if (action === 'addimg') {
    const query = normalizeMudaeLabel(text)
    if (!query) return conn.reply(m.chat, `Uso: responde a una imagen con ${usedPrefix}addimg <nombre>.`, m)
    const imageMessage = getMudaeImage(m)
    if (!imageMessage) return conn.reply(m.chat, `No detecté una imagen. Responde a una imagen o envíala con ${usedPrefix}addimg <nombre>.`, m)
    if (!actor) return conn.reply(m.chat, 'No pude identificarte para aplicar el tiempo de espera de imágenes.', m)
    const cooldownRemaining = getImageCooldownRemaining(state, actor)
    if (cooldownRemaining > 0) {
      await m.react?.('⏳')
      return conn.reply(m.chat, `⏳ Esperá ${formatSpellWait(cooldownRemaining)} antes de volver a usar %addimg o %imgp.`, m)
    }
    try {
      return await withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        const catalog = await loadCatalog()
        const identity = normalizeUnparenthesizedName(query)
        const matches = catalog.pendingImageCharacters.filter((character) =>
          normalizeUnparenthesizedName(character.name) === identity
        )
        if (matches.length > 1) {
          return conn.reply(m.chat, `Ese nombre coincide con varios pendientes:\n${matches.map((character) => `• ${character.name} · ${character.album}`).join('\n')}\nEscribe un nombre único o resuelve el duplicado en la importación.`, m)
        }
        const pending = matches[0]
        if (!pending) {
          const alreadyAdded = catalog.characters.find((character) => normalizeUnparenthesizedName(character.name) === identity)
          return conn.reply(m.chat, alreadyAdded
            ? `*${alreadyAdded.name}* ya tiene una imagen en el catálogo.`
            : 'No encontré ese nombre entre los personajes sin imagen. Usa %pjsimg para ver la lista.', m)
        }
        const media = typeof imageMessage.download === 'function'
          ? await imageMessage.download()
          : await conn.downloadM(imageMessage.media, 'image')
        if (!Buffer.isBuffer(media) || !media.length) throw new Error('No se pudo descargar la imagen.')
        getCloudinaryCredentials()
        const mimeType = imageMessage.media?.mimetype || 'image/jpeg'
        const uploaded = await uploadCharacterImage(media, mimeType)
        await savePendingCharacterImage(current, pending.id, uploaded, actor)
        const contribution = recordAcceptedImageContribution(current, actor)
        await saveState(current)
        imageSearchCooldowns.set(imageCooldownKey(current, actor), Date.now())
        return conn.sendMessage(m.chat, withNewsletterForwardContext({
          text: `✅ *IMAGEN AGREGADA*\n🎴 *${pending.name}* · ${pending.album}\nYa aparece en el catálogo y puede salir en los rolls. Esperá ${formatSpellWait(getImageCooldownMs(current))} para volver a usar %addimg o %imgp.${formatImageContributionReward(contribution, actor)}`,
          mentions: actor ? [actor] : [],
        }), { quoted: m })
      })
    } catch (error) {
      console.error('[MUDAE] No se pudo agregar la imagen:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo agregar la imagen.\n> ${error.message}`, m)
    }
  }

  if (action === 'addpj' || action === 'addchar') {
    const parts = parseMudaeParts(text, 2)
    if (!parts) return conn.reply(m.chat, `Uso: ${usedPrefix}addpj <album> + <nombre>\nResponde a una imagen o, como owner, a un GIF/video para agregar un gift.`, m)
    const quotedImage = getMudaeImage(m)
    const quotedVideo = getMudaeVideo(m)
    const isGift = Boolean(quotedVideo)
    const quotedMedia = isGift ? quotedVideo : quotedImage
    if (!quotedMedia) return conn.reply(m.chat, 'No detecte una imagen o video. Los gifts solo puede agregarlos el owner respondiendo a un GIF/video.', m)
    const isMudaeOwner = await hasOwnerAccess()
    if (isGift && !isMudaeOwner) {
      return conn.reply(m.chat, 'Solo el owner puede agregar personajes gift. Responde a un GIF/video con %addp <album> + <nombre>.', m)
    }
    if (isGift) {
      const phoneJid = await resolvePhoneJid(conn, m.chat, actor)
      if (getPhoneNumber(phoneJid || actor) !== '5493513117202') {
        return conn.reply(m.chat, 'Solo el owner principal +5493513117202 puede agregar personajes gift.', m)
      }
    }
    try {
      const mediaType = isGift ? 'video' : 'image'
      return await withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        const catalog = await loadCatalog()
        const album = catalog.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(parts[0]))
        if (!album) return conn.reply(m.chat, `No existe el álbum "${parts[0]}". Sugiérelo con %addalbum y espera a que un owner lo apruebe.`, m)
        const identity = normalizeMudaeIdentity(parts[1])
        if (catalog.characters.some((item) => normalizeMudaeIdentity(item.name) === identity)) {
          return conn.reply(m.chat, 'Ya existe un personaje con ese nombre en el catalogo global. Los nombres deben ser unicos.', m)
        }
        current.pendingCharacterSuggestions = Array.isArray(current.pendingCharacterSuggestions) ? current.pendingCharacterSuggestions : []
        if (current.pendingCharacterSuggestions.some((item) => normalizeMudaeIdentity(item.name) === identity)) {
          return conn.reply(m.chat, 'Ya hay una sugerencia pendiente con ese nombre en este grupo.', m)
        }
        const now = Date.now()
        for (const [jid, availableAt] of addCharacterCooldowns) {
          if (availableAt <= now) addCharacterCooldowns.delete(jid)
        }
        const availableAt = addCharacterCooldowns.get(actor) || 0
        if (availableAt > now) {
          const remainingSeconds = Math.ceil((availableAt - now) / 1000)
          return conn.reply(m.chat, `⏳ Esperá ${remainingSeconds} segundos antes de volver a usar %addp.`, m)
        }
        if (actor) addCharacterCooldowns.set(actor, now + MUDAE_CONFIG.ADD_CHARACTER_COOLDOWN)
        const media = typeof quotedMedia.download === 'function'
          ? await quotedMedia.download()
          : await conn.downloadM(quotedMedia.media, mediaType)
        if (!Buffer.isBuffer(media) || !media.length) throw new Error('No se pudo descargar el medio citado.')
        getCloudinaryCredentials()
        const mimeType = quotedMedia.media.mimetype || (isGift ? 'video/mp4' : 'image/jpeg')
        const uploaded = isGift
          ? await uploadCharacterGif(media, mimeType)
          : await uploadCharacterImage(media, mimeType)
        const recordedAddedBy = isAdmin || isMudaeOwner
          ? await resolvePhoneJid(conn, m.chat, actor) || actor
          : actor
        const character = {
          id: crypto.randomUUID(),
          name: normalizeMudaeLabel(parts[1]),
          album,
          value: isGift ? MUDAE_CONFIG.GIFT_CHARACTER_VALUE : MUDAE_CONFIG.DEFAULT_CHARACTER_VALUE,
          imageUrl: uploaded.imageUrl,
          cloudinaryPublicId: uploaded.cloudinaryPublicId,
          localMediaPath: uploaded.localMediaPath,
          mediaType,
          isGift,
          owner: null,
          createdAt: Date.now(),
          addedAt: Date.now(),
          addedBy: recordedAddedBy,
        }
        if (!isAdmin && !isMudaeOwner) {
          current.pendingCharacterSuggestions.push({
            ...normalizeCatalogCharacter(character),
            suggestedBy: actor,
            suggestedAt: Date.now(),
          })
          await saveState(current)
          return conn.reply(m.chat, `SUGERENCIA ENVIADA\n\n*${character.name}*\nAlbum: ${album}\nEl owner la revisará; podes verla con *${usedPrefix}verpj ${character.name}*.\n🎴 Si el owner acepta este personaje, recibis 1 RW de aporte (se acumulan hasta 10 y se gastan primero). esta sugerencia contará solo si se acepta.`, m)
        }
        try {
          await withCatalogLock(async () => {
            const lockedCatalog = await loadCatalog()
            const pendingImage = lockedCatalog.pendingImageCharacters.find((item) =>
              makeCharacterIdentity(item.album, item.name) === makeCharacterIdentity(album, character.name)
            )
            if (lockedCatalog.characters.some((item) => normalizeMudaeIdentity(item.name) === identity)) {
              throw new Error('Ya existe un personaje con ese nombre en el catalogo global.')
            }
            if (pendingImage) {
              character.id = pendingImage.id
              lockedCatalog.pendingImageCharacters = lockedCatalog.pendingImageCharacters.filter((item) => item.id !== pendingImage.id)
            }
            lockedCatalog.characters.push(normalizeCatalogCharacter(character))
            addCatalogAlbum(lockedCatalog, album)
            await saveCatalog(lockedCatalog)
            syncStateWithCatalog(current, lockedCatalog)
          })
          await saveState(current)
        } catch (saveError) {
          await removeLocalMudaeMedia(uploaded.localMediaPath)
          try {
            await deleteCloudinaryMedia(uploaded.cloudinaryPublicId, mediaType)
          } catch (cleanupError) {
            console.error('[MUDAE] No se pudo limpiar de Cloudinary un medio sin registro:', cleanupError?.stack || cleanupError)
            throw new Error(`${saveError.message} El medio ${uploaded.cloudinaryPublicId} tambien debe eliminarse manualmente de Cloudinary.`)
          }
          throw saveError
        }
        const contribution = recordAcceptedCharacterContribution(current, actor)
        const bonusCharacter = await adjustInventoryValue(current, actor, 69, false)
        await saveState(current)
        const bonusText = bonusCharacter
          ? `\n\n*${bonusCharacter.name}* subio +${formatMoney(69)} y ahora vale *${formatMoney(bonusCharacter.value)}*. Felicitaciones!`
          : '\n\nTodavia no tenes personajes reclamados para aplicar el aumento.'
        return conn.sendMessage(m.chat, withNewsletterForwardContext({
          text: `PERSONAJE AGREGADO PARA TODOS LOS GRUPOS\n*${character.name}*\n${character.album}\n${formatMoney(character.value)}${bonusText}${formatContributionReward(contribution, actor)}`,
          mentions: actor ? [actor] : [],
        }), { quoted: m })
      })
    } catch (error) {
      console.error('[MUDAE] No se pudo agregar un personaje:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo agregar el personaje.\n> ${error.message}`, m)
    }
  }

  if (action === 'editpj' || action === 'editchar') {
    if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los administradores del grupo pueden editar personajes.', m)
    const parts = parseMudaeParts(text, String(text || '').split('+').length)
    if (!parts || ![2, 4].includes(parts.length)) return conn.reply(m.chat, `Uso: ${usedPrefix}editpj <álbum> + <nombre> + <álbum nuevo> + <nombre nuevo>\nO solo el nombre: ${usedPrefix}editpj <nombre exacto> + <nombre nuevo>.`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const catalog = await loadCatalog()
      const originalMatches = parts.length === 4
        ? catalog.characters.filter((item) => makeCharacterIdentity(item.album, item.name) === makeCharacterIdentity(parts[0], parts[1]))
        : catalog.characters.filter((item) => normalizeMudaeIdentity(item.name) === normalizeMudaeIdentity(parts[0]))
      if (originalMatches.length > 1) return conn.reply(m.chat, `Encontré ${originalMatches.length} personajes con ese nombre exacto. No edité ninguno para evitar cambiar el incorrecto; usa álbum + nombre para identificarlo.`, m)
      const original = originalMatches[0]
      if (dragonBallIdSet.has(original?.id)) {
        return conn.reply(m.chat, 'Las esferas forman parte del álbum de Mudae y no se pueden editar.', m)
      }
      if (!original) return conn.reply(m.chat, 'No encontré ese personaje en este grupo.', m)
      const requestedAlbum = parts.length === 4 ? parts[2] : original.album
      const requestedName = parts.length === 4 ? parts[3] : parts[1]
      const album = catalog.albums.find((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(requestedAlbum))
      if (!album) return conn.reply(m.chat, `No existe el álbum "${requestedAlbum}".`, m)
      if (catalog.characters.some((item) => item.id !== original.id && normalizeMudaeIdentity(item.name) === normalizeMudaeIdentity(requestedName))) {
        return conn.reply(m.chat, 'Ya existe un personaje con ese nombre en el catálogo global; no se realizaron cambios.', m)
      }
      const editResult = await withCatalogLock(async () => {
        const lockedCatalog = await loadCatalog()
        const lockedOriginal = lockedCatalog.characters.find((item) => item.id === original.id)
        if (parts.length === 2) {
          const exactNameMatches = lockedCatalog.characters.filter((item) => normalizeMudaeIdentity(item.name) === normalizeMudaeIdentity(parts[0]))
          if (exactNameMatches.length > 1) return { error: `Encontré ${exactNameMatches.length} personajes con ese nombre exacto. No edité ninguno; usa álbum + nombre para identificarlo.` }
        }
        if (lockedCatalog.characters.some((item) => item.id !== original.id && normalizeMudaeIdentity(item.name) === normalizeMudaeIdentity(requestedName))) {
          return { error: 'Ya existe un personaje con ese nombre en el catálogo global; no se realizaron cambios.' }
        }
        if (!lockedOriginal) throw new Error('El personaje ya no existe en el catálogo global.')
        lockedOriginal.album = album
        lockedOriginal.name = normalizeMudaeLabel(requestedName)
        addCatalogAlbum(lockedCatalog, album)
        await saveCatalog(lockedCatalog)
        syncStateWithCatalog(current, lockedCatalog)
        return { ok: true }
      })
      if (editResult?.error) return conn.reply(m.chat, editResult.error, m)
      await saveState(current)
      return conn.reply(m.chat, `✅ *PERSONAJE ACTUALIZADO*\n🎴 *${original.name}*\n📚 ${original.album}`, m)
    })
  }

  if (action === 'editimgpj' || action === 'editimpj') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede cambiar imágenes de personajes.', m)
    const parts = parseMudaeParts(text, 2)
    if (!parts) return conn.reply(m.chat, `Uso: ${usedPrefix}editimgpj <álbum> + <nombre>\nResponde a una imagen o envíala junto con el comando.`, m)
    const imageMessage = getMudaeImage(m)
    if (!imageMessage) return conn.reply(m.chat, `No detecté una imagen. Responde a una imagen o envíala con ${usedPrefix}editimgpj <álbum> + <nombre>.`, m)

    try {
      const media = typeof imageMessage.download === 'function'
        ? await imageMessage.download()
        : await conn.downloadM(imageMessage.media, 'image')
      if (!Buffer.isBuffer(media) || !media.length) throw new Error('No se pudo descargar la imagen nueva.')
      const mimeType = imageMessage.media?.mimetype || 'image/jpeg'
      getCloudinaryCredentials()

      return await withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        const catalog = await loadCatalog()
        const matches = catalog.characters.filter((item) =>
          makeCharacterIdentity(item.album, item.name) === makeCharacterIdentity(parts[0], parts[1])
        )
        if (matches.length !== 1) {
          return conn.reply(m.chat, matches.length ? 'Hay personajes duplicados con ese álbum y nombre; no cambié ninguna imagen.' : 'No encontré ese personaje en el catálogo.', m)
        }
        const original = matches[0]
        if (dragonBallIdSet.has(original.id)) {
          return conn.reply(m.chat, `Usa ${usedPrefix}addimgdragon para cambiar la imagen de una esfera.`, m)
        }
        if (original.isGift || original.mediaType === 'video') {
          return conn.reply(m.chat, 'Este comando solo cambia imágenes de personajes normales; los GIF especiales no se modificaron.', m)
        }

        const oldPublicId = original.cloudinaryPublicId
        const oldMediaType = original.mediaType
        const uploaded = await uploadCharacterImage(media, mimeType)
        let catalogSaved = false
        try {
          await withCatalogLock(async () => {
            const lockedCatalog = await loadCatalog()
            const lockedCharacter = lockedCatalog.characters.find((item) => item.id === original.id)
            if (!lockedCharacter) throw new Error('El personaje ya no existe en el catálogo global.')
            lockedCharacter.imageUrl = uploaded.imageUrl
            lockedCharacter.cloudinaryPublicId = uploaded.cloudinaryPublicId
            lockedCharacter.localMediaPath = uploaded.localMediaPath
            lockedCharacter.mediaType = 'image'
            lockedCharacter.isGift = false
            await saveCatalog(lockedCatalog)
            catalogSaved = true
            syncStateWithCatalog(current, lockedCatalog)
          })
          await saveState(current)
        } catch (error) {
          if (!catalogSaved) {
            await removeLocalMudaeMedia(uploaded.localMediaPath)
            try {
              await deleteCloudinaryMedia(uploaded.cloudinaryPublicId, 'image')
            } catch (cleanupError) {
              console.error('[MUDAE] No se pudo limpiar la nueva imagen de Cloudinary:', cleanupError?.stack || cleanupError)
              throw new Error(`${error.message} La nueva imagen ${uploaded.cloudinaryPublicId} también debe eliminarse manualmente de Cloudinary.`)
            }
          }
          throw error
        }

        try {
          await deleteCloudinaryMedia(oldPublicId, oldMediaType)
        } catch (error) {
          console.error('[MUDAE] La imagen nueva se guardó, pero no se pudo borrar la anterior de Cloudinary:', error?.stack || error)
          return conn.reply(m.chat, `La imagen de *${original.name}* ya se actualizó para todos los grupos, pero Cloudinary no pudo borrar la imagen anterior (${oldPublicId || 'sin public_id'}).\n> ${error.message}`, m)
        }
        return conn.reply(m.chat, `✅ *IMAGEN ACTUALIZADA*\n🎴 *${original.name}* — ${original.album}\nLa imagen anterior se eliminó de Cloudinary.`, m)
      })
    } catch (error) {
      console.error('[MUDAE] No se pudo cambiar la imagen de un personaje:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo cambiar la imagen del personaje.\n> ${error.message}`, m)
    }
  }

  if (action === 'delpj' || action === 'delchar') {
    if (!(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo el owner del bot puede eliminar personajes.', m)
    const parts = parseMudaeParts(text, 2)
    if (!parts) return conn.reply(m.chat, `Uso: ${usedPrefix}delpj <álbum> + <nombre>`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const catalog = await loadCatalog()
      const identity = makeCharacterIdentity(parts[0], parts[1])
      const matches = [
        ...catalog.characters.filter((item) => makeCharacterIdentity(item.album, item.name) === identity)
          .map((item) => ({ item, pending: false, hasImage: Boolean(item.imageUrl || item.localMediaPath) })),
        ...catalog.pendingImageCharacters.filter((item) => makeCharacterIdentity(item.album, item.name) === identity)
          .map((item) => ({ item, pending: true, hasImage: false })),
      ]
      if (!matches.length) return conn.reply(m.chat, 'No encontre ese personaje en este grupo.', m)
      const withoutImages = matches.filter((match) => !match.hasImage)
      let candidates = withoutImages.length ? withoutImages : matches
      if (!withoutImages.length) {
        const lowestValue = Math.min(...candidates.map(({ item }) => Number.isFinite(Number(item.value)) ? Number(item.value) : Infinity))
        candidates = candidates.filter(({ item }) => (Number.isFinite(Number(item.value)) ? Number(item.value) : Infinity) === lowestValue)
      }
      const dated = candidates.map((match) => ({ ...match, timestamp: Number(match.item.addedAt || match.item.createdAt || 0) }))
      const knownTimes = dated.filter((match) => match.timestamp > 0)
      if (knownTimes.length && knownTimes.length === dated.length) {
        const latest = Math.max(...knownTimes.map((match) => match.timestamp))
        candidates = knownTimes.filter((match) => match.timestamp === latest)
      }
      const selected = candidates[Math.floor(Math.random() * candidates.length)]
      const pending = selected.pending ? selected.item : null
      if (pending) {
        await withCatalogLock(async () => {
          const lockedCatalog = await loadCatalog()
          lockedCatalog.pendingImageCharacters = lockedCatalog.pendingImageCharacters.filter((item) => item.id !== pending.id)
          await saveCatalog(lockedCatalog)
          syncStateWithCatalog(current, lockedCatalog)
        })
        await saveState(current)
        return conn.reply(m.chat, `🗑️ *PERSONAJE ELIMINADO DEL CATÁLOGO GLOBAL*\n🎴 *${pending.name}* — ${pending.album} (sin imagen)`, m)
      }
      const character = selected.item
      if (isMascotProtected(current, current.characters.find((item) => item.id === character.id))) {
        return conn.reply(m.chat, `*${character.name}* es una mascota protegida y no se puede eliminar hasta que venza la proteccion.`, m)
      }
      if (dragonBallIdSet.has(character.id)) {
        return conn.reply(m.chat, 'Las esferas del dragón forman parte del álbum de Mudae y no se pueden eliminar.', m)
      }
      await deleteCloudinaryMedia(character.cloudinaryPublicId, character.mediaType)
      await withCatalogLock(async () => {
        const lockedCatalog = await loadCatalog()
        const lockedIndex = lockedCatalog.characters.findIndex((item) => item.id === character.id)
        if (lockedIndex >= 0) lockedCatalog.characters.splice(lockedIndex, 1)
        if (!lockedCatalog.deletedCharacterIds.includes(character.id)) lockedCatalog.deletedCharacterIds.push(character.id)
        await saveCatalog(lockedCatalog)
        syncStateWithCatalog(current, lockedCatalog)
      })
      await saveState(current)
      return conn.reply(m.chat, `🗑️ *PERSONAJE ELIMINADO DEL CATÁLOGO GLOBAL*\n🎴 *${character.name}* — ${character.album}`, m)
    }).catch((error) => {
      console.error('[MUDAE] No se pudo eliminar un personaje:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo eliminar el personaje.\n> ${error.message}`, m)
    })
  }

  if (action === 'editalbum') {
    if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los administradores del grupo pueden editar álbumes.', m)
    const parts = parseMudaeParts(text, 2)
    if (!parts) return conn.reply(m.chat, `Uso: ${usedPrefix}editalbum <nombre actual> + <nombre nuevo>`, m)
    if (normalizeMudaeIdentity(parts[0]) === normalizeMudaeIdentity(dragonBallCharacters[0].album)) {
      return conn.reply(m.chat, 'El álbum de las esferas del dragón forma parte de Mudae y no se puede renombrar.', m)
    }
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const renamed = await renameMudaeAdminAlbum(parts[0], parts[1])
      const catalog = await loadCatalog()
      syncStateWithCatalog(current, catalog)
      await saveState(current)
      return conn.reply(m.chat, `✏️ *ÁLBUM RENOMBRADO*\n📚 *${renamed.previousName}* → *${renamed.album}*\n🎴 ${renamed.count} personajes actualizados.`, m)
    }).catch((error) => {
      console.error('[MUDAE] No se pudo renombrar un álbum:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo renombrar el álbum.\n> ${error.message}`, m)
    })
  }

  if (action === 'delalbum') {
    if (!isAdmin && !(await hasOwnerAccess())) return conn.reply(m.chat, 'Solo los administradores del grupo pueden eliminar álbumes.', m)
    const album = normalizeMudaeLabel(text)
    if (!album) return conn.reply(m.chat, `Uso: ${usedPrefix}delalbum <nombre>`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const catalog = await loadCatalog()
      const index = catalog.albums.findIndex((item) => normalizeMudaeIdentity(item) === normalizeMudaeIdentity(album))
      if (index < 0) return conn.reply(m.chat, 'No encontré ese álbum en este grupo.', m)
      if (normalizeMudaeIdentity(catalog.albums[index]) === normalizeMudaeIdentity(dragonBallCharacters[0].album)) {
        return conn.reply(m.chat, 'El álbum de las esferas del dragón forma parte de Mudae y no se puede eliminar.', m)
      }
      if (catalog.characters.some((character) => normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(catalog.albums[index]))) {
        return conn.reply(m.chat, 'No se puede eliminar un álbum que todavía tiene personajes. Eliminá o mové esos personajes primero.', m)
      }
      if (catalog.pendingImageCharacters.some((character) => normalizeMudaeIdentity(character.album) === normalizeMudaeIdentity(catalog.albums[index]))) {
        return conn.reply(m.chat, 'No se puede eliminar un álbum con personajes pendientes de imagen. Resuélvelos o muévelos primero.', m)
      }
      const [deletedAlbum] = catalog.albums.splice(index, 1)
      catalog.deletedAlbumIdentities = Array.isArray(catalog.deletedAlbumIdentities) ? catalog.deletedAlbumIdentities : []
      const deletedIdentity = normalizeMudaeIdentity(deletedAlbum)
      if (!catalog.deletedAlbumIdentities.includes(deletedIdentity)) catalog.deletedAlbumIdentities.push(deletedIdentity)
      await saveCatalog(catalog)
      syncStateWithCatalog(current, catalog)
      await saveState(current)
      return conn.reply(m.chat, `🗑️ *ÁLBUM ELIMINADO DEL CATÁLOGO GLOBAL*\n${deletedAlbum}`, m)
    })
  }

  if (action === 'albumespj') {
    if (!state.albums.length) return conn.reply(m.chat, '📚 Todavía no hay álbumes en este grupo.', m)
    const input = String(text || '').trim()
    const sortMatch = /^(asc|desc)(?:\s+(\d+))?$/i.exec(input)
    const sortOrder = sortMatch ? sortMatch[1].toLowerCase() : ''
    const pageText = sortMatch ? (sortMatch[2] || '1') : input
    const page = pageText ? Number(pageText) : 1
    if (!/^\d+$/.test(pageText || '1') || !Number.isInteger(page) || page < 1) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}albumesp [p\u00e1gina], ${usedPrefix}albumesp asc [p\u00e1gina] o ${usedPrefix}albumesp desc [p\u00e1gina]`, m)
    }
    const characterCounts = new Map()
    for (const character of state.characters) {
      const albumKey = normalizeMudaeIdentity(character.album)
      characterCounts.set(albumKey, (characterCounts.get(albumKey) || 0) + 1)
    }
    const entries = state.albums.map((album) => ({
      album,
      count: characterCounts.get(normalizeMudaeIdentity(album)) || 0,
    }))
    entries.sort((first, second) => {
      if (sortOrder === 'desc' && first.count !== second.count) return second.count - first.count
      if (sortOrder === 'asc' && first.count !== second.count) return first.count - second.count
      return first.album.localeCompare(second.album, 'es')
    })
    const lines = entries.map(({ album, count }) =>
      `\u{1F4DA} *${album}* \u2014 ${count} ${count === 1 ? 'personaje' : 'personajes'}`
    )
    const pageSize = 40
    const totalPages = Math.ceil(lines.length / pageSize)
    if (page > totalPages) {
      return conn.reply(m.chat, `Esa página no existe. Hay ${totalPages}; usa ${usedPrefix}albumespj 1 para empezar.`, m)
    }
    const pageLines = lines.slice((page - 1) * pageSize, page * pageSize)
    const nextPageHint = page < totalPages ? `\n\u27a1\ufe0f Siguiente p\u00e1gina: ${usedPrefix}albumesp${sortOrder ? ` ${sortOrder}` : ''} ${page + 1}` : ''
    return sendLongText(
      conn,
      m.chat,
      `📚 *ÁLBUMES DE PERSONAJES*\n📄 Página ${page} de ${totalPages}\n\n${pageLines.join('\n')}\n\nÁlbumes: ${lines.length} · Personajes: ${state.characters.length}${nextPageHint}`,
      m
    )
  }

  if (action === 'quitarpj' || action === 'liberarpj' || action === 'regalarpj') {
    const gifting = action === 'regalarpj'
    const parts = parseMudaeParts(text, gifting ? 2 : 1)
    const mentions = gifting ? await getMentionedJids(m, conn, text) : []
    if (!parts && !gifting) {
      return conn.reply(m.chat, `Uso: ${usedPrefix}liberarpj <nombre>`, m)
    }

    const textualMention = /@(\d{7,16})/.exec(String(text || ''))?.[1]
    const recipient = mentions[0] || (textualMention ? `${textualMention}@s.whatsapp.net` : '')
    const characterName = gifting
      ? parts
        ? (parts[0].includes('@') ? parts[1] : parts[0])
        : String(text || '').replace(/@\d{7,16}/g, '').replace(/\+/g, ' ').trim()
      : parts[0]
    if (!characterName) return conn.reply(m.chat, `Uso: ${usedPrefix}regalarpj <nombre> @usuario`, m)
    if (gifting && !recipient) return conn.reply(m.chat, 'Mencioná a la persona que va a recibir el personaje.', m)
    if (gifting && recipient === actor) return conn.reply(m.chat, 'No podés regalarte un personaje a vos mismo.', m)

    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const { character, matches } = findCharacter(current, characterName)
      if (matches.length > 1) return conn.reply(m.chat, 'Hay personajes con ese nombre repetido en los datos anteriores; no cambié ningún propietario.', m)
      if (!character) return conn.reply(m.chat, 'No encontré ese personaje en este grupo.', m)
      if (!actor || !character.owner || normalizeJid(character.owner) !== actor) {
        return conn.reply(m.chat, 'Solo quien tiene el personaje puede liberarlo o regalarlo.', m)
      }
      if (isMascotProtected(current, character)) {
        return conn.reply(m.chat, `*${character.name}* esta protegido como mascota y no se puede liberar ni transferir hasta que venza la proteccion.`, m)
      }

      if (gifting) {
        if (dragonBallIdSet.has(character.id)) return conn.reply(m.chat, dragonBallSaleInstructions(usedPrefix), m)
        character.owner = recipient
        character.claimedAt = Date.now()
        const inactivityReleaseAt = markPlayerMudaeActivity(current, recipient)
        delete current.marketplace[character.id]
        current.activeRolls = current.activeRolls.filter((roll) => roll.characterId !== character.id)
        await saveState(current)
        if (inactivityReleaseAt) schedulePlayerInactivityRelease(conn, m.chat, recipient, inactivityReleaseAt)
        return conn.sendMessage(m.chat, {
          text: `🎁 *PERSONAJE REGALADO*\n🎴 *${character.name}* — ${character.album}\n👑 Ahora pertenece a @${recipient.split('@')[0]}.`,
          mentions: [recipient],
        }, { quoted: m })
      }

      character.owner = null
      delete character.claimedAt
      delete current.marketplace[character.id]
      current.activeRolls = current.activeRolls.filter((roll) => roll.characterId !== character.id)
      const liberationBonus = Object.values(current.spellHolders || {}).some((holder) =>
        holder?.spellId === 'liberacion-generosa' && Number(holder.expiresAt) > Date.now() && normalizeJid(holder.jid) === actor
      ) ? 15 : 0
      const liberationReward = 50 + liberationBonus
      current.wallets[actor] = Number(current.wallets[actor] || 0) + liberationReward
      await saveState(current)
      return conn.reply(m.chat, `🔓 *PERSONAJE LIBERADO*\n🎴 *${character.name}* · ${character.album}\n+${liberationReward} ${current.currency.name}${liberationBonus ? ' (incluye +15 del hechizo Bendición del desapego)' : ''}.`, m)
    }).catch((error) => {
      console.error(`[MUDAE] No se pudo ${gifting ? 'regalar' : 'liberar'} un personaje:`, error?.stack || error)
      return conn.reply(m.chat, `No se pudo ${gifting ? 'regalar' : 'liberar'} el personaje.\n> ${error.message}`, m)
    })
  }

  if (action === 'apostarpj') {
    const parts = String(text || '').trim().split(/\s+/)
    const subcommand = String(parts[0] || '').toLowerCase()
    const mentionIn = async (value) => {
      const parsed = typeof conn.parseMention === 'function' ? conn.parseMention(value) : []
      const fromText = normalizeJid(parsed?.[0] || '')
      if (fromText) return fromText
      const directValue = await m.mentionedJid
      const direct = Array.isArray(directValue) ? directValue : directValue ? [directValue] : []
      return direct.length === 1 ? normalizeJid(direct[0]) : ''
    }
    const usage = `Uso:\n${usedPrefix}apostarpj <tu personaje> + @persona: <personaje 1>, <personaje 2> + @otra: <personaje>\n${usedPrefix}apostarpj aceptar\n${usedPrefix}apostarpj iniciar\n${usedPrefix}apostarpj numero <1-10 o 1-${Math.max(10, 20)}>`

    if (!subcommand || !['aceptar', 'iniciar', 'numero', 'cancelar'].includes(subcommand)) {
      const stakeParts = String(text || '').split('+').map((part) => part.trim()).filter(Boolean)
      if (!stakeParts.length) return conn.reply(m.chat, usage, m)
      return withGroupLock(m.chat, async () => {
        const current = await loadState(m.chat)
        const now = Date.now()
        const activeBet = current.pendingCharacterBet &&
          (current.pendingCharacterBet.phase !== 'lobby' || current.pendingCharacterBet.expiresAt > now)
        if (activeBet) {
          return conn.reply(m.chat, 'Ya hay una apuesta de personajes pendiente en este grupo.', m)
        }
        if (current.pendingCharacterBet) current.pendingCharacterBet = null
        const players = {}
        const pledged = new Set()
        const addStake = (jid, names) => {
          jid = normalizeJid(jid)
          if (!jid) throw new Error('No pude identificar a una persona mencionada en la apuesta.')
          players[jid] ||= { jid, characterIds: [], accepted: jid === actor, number: null }
          for (const name of names) {
            const { character, matches } = findCharacter(current, name)
            if (matches.length > 1) throw new Error(`El nombre *${name}* coincide con varios personajes; agregá el álbum usando «álbum + personaje».`)
            if (!character) throw new Error(`No encontré el personaje *${name}*.`)
            if (dragonBallIdSet.has(character.id)) throw new Error(dragonBallSaleInstructions(usedPrefix))
            if (normalizeJid(character.owner) !== jid) throw new Error(`*${character.name}* no pertenece a la persona que lo está apostando.`)
            if (pledged.has(character.id)) throw new Error(`*${character.name}* ya está incluido en esta apuesta.`)
            if (isMascotProtected(current, character)) throw new Error(`*${character.name}* tiene proteccion de mascota activa y no se puede apostar.`)
            pledged.add(character.id)
            players[jid].characterIds.push(character.id)
          }
        }
        try {
          addStake(actor, [stakeParts[0]])
          for (const part of stakeParts.slice(1)) {
            const colon = part.indexOf(':')
            const mentionedJid = await mentionIn(colon >= 0 ? part.slice(0, colon) : part)
            if (mentionedJid) {
              const names = (colon >= 0 ? part.slice(colon + 1) : '')
                .split(',').map((name) => name.trim()).filter(Boolean)
              if (!names.length) throw new Error(`Escribí los personajes después de la mención, por ejemplo: @persona: personaje 1, personaje 2.`)
              addStake(mentionedJid, names)
            } else {
              addStake(actor, [part])
            }
          }
        } catch (error) {
          return conn.reply(m.chat, `${error.message}\n\n${usage}`, m)
        }
        const playerJids = Object.keys(players)
        if (playerJids.length < 2) return conn.reply(m.chat, `La apuesta necesita al menos otra persona.\n${usage}`, m)
        if (playerJids.length > 20) return conn.reply(m.chat, 'Una apuesta admite como máximo 20 participantes, contando a quien la crea.', m)
        const pending = {
          creatorJid: actor,
          players,
          phase: 'lobby',
          createdAt: now,
          expiresAt: now + 10 * 60 * 1000,
          round: 0,
          drawnNumbers: [],
        }
        current.pendingCharacterBet = pending
        await saveState(current)
        const invited = playerJids.filter((jid) => jid !== actor)
        const stakeLines = playerJids.map((jid) => {
          const names = players[jid].characterIds.map((id) => current.characters.find((character) => character.id === id)?.name || id)
          return `• @${jid.split('@')[0]}: ${names.map((name) => `*${name}*`).join(', ')}${jid === actor ? ' (creador)' : ''}`
        }).join('\n')
        return conn.sendMessage(m.chat, {
          text: `🎴 *APUESTA DE PERSONAJES*\n\n${stakeLines}\n\n${invited.map((jid) => `@${jid.split('@')[0]}, aceptá todos los personajes que pusieron a tu nombre con *${usedPrefix}apostarpj aceptar* antes de 10 minutos. Cuando acepten todos, @${actor.split('@')[0]} puede usar *${usedPrefix}apostarpj iniciar*.`,).join('\n')}\n\nCada persona apuesta todos los personajes que aparecen en su línea.`,
          mentions: playerJids,
        }, { quoted: m })
      }).catch((error) => {
        console.error('[MUDAE] No se pudo crear la apuesta de personajes:', error?.stack || error)
        return conn.reply(m.chat, `No se pudo crear la apuesta.\n> ${error.message}`, m)
      })
    }

    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const pending = current.pendingCharacterBet
      const now = Date.now()
      if (!pending || pending.phase === 'lobby' && pending.expiresAt <= now) {
        if (pending) {
          current.pendingCharacterBet = null
          await saveState(current)
        }
        return conn.reply(m.chat, 'No hay una apuesta de personajes vigente en este grupo.', m)
      }
      const players = pending.players || {}
      const playerJids = Object.keys(players)
      const allCharacterIds = playerJids.flatMap((jid) => players[jid].characterIds || [])
      if (allCharacterIds.some((id) => dragonBallIdSet.has(id))) {
        current.pendingCharacterBet = null
        await saveState(current)
        return conn.reply(m.chat, dragonBallSaleInstructions(usedPrefix), m)
      }
      const validOwnership = allCharacterIds.every((id) => {
        const owner = playerJids.find((jid) => players[jid].characterIds.includes(id))
        const character = current.characters.find((entry) => entry.id === id)
        return Boolean(character && normalizeJid(character.owner) === owner)
      })
      if (!validOwnership) {
        current.pendingCharacterBet = null
        await saveState(current)
        return conn.reply(m.chat, 'Se canceló la apuesta porque cambió el dueño de uno de los personajes.', m)
      }

      const protectedStakedCharacter = current.characters.find((character) =>
        allCharacterIds.includes(character.id) && isMascotProtected(current, character)
      )
      if (protectedStakedCharacter) {
        current.pendingCharacterBet = null
        await saveState(current)
        return conn.reply(m.chat, `Se cancelo la apuesta porque *${protectedStakedCharacter.name}* tiene proteccion activa como mascota.`, m)
      }
      if (subcommand === 'aceptar') {
        if (!players[actor] || actor === normalizeJid(pending.creatorJid)) return conn.reply(m.chat, 'Solo las personas invitadas pueden aceptar esta apuesta.', m)
        if (pending.phase !== 'lobby') return conn.reply(m.chat, 'La apuesta ya empezó y no se puede aceptar ahora.', m)
        players[actor].accepted = true
        await saveState(current)
        const names = players[actor].characterIds.map((id) => current.characters.find((character) => character.id === id)?.name || id)
        return conn.reply(m.chat, `✅ Aceptaste apostar ${names.map((name) => `*${name}*`).join(', ')}.`, m)
      }

      if (subcommand === 'cancelar') {
        if (actor !== normalizeJid(pending.creatorJid)) return conn.reply(m.chat, 'Solo quien creó la apuesta puede cancelarla.', m)
        current.pendingCharacterBet = null
        await saveState(current)
        return conn.reply(m.chat, 'Apuesta de personajes cancelada. No se transfirió ningún personaje.', m)
      }

      if (subcommand === 'iniciar') {
        if (actor !== normalizeJid(pending.creatorJid)) return conn.reply(m.chat, 'Solo quien creó la apuesta puede iniciarla.', m)
        if (pending.phase === 'lobby') {
          const waiting = playerJids.filter((jid) => !players[jid].accepted)
          if (waiting.length) return conn.sendMessage(m.chat, { text: `Todavía falta que acepten: ${waiting.map((jid) => `@${jid.split('@')[0]}`).join(', ')}.`, mentions: waiting })
          pending.phase = 'choosing'
          pending.range = Math.max(10, playerJids.length)
          pending.turnOrder = playerJids.slice()
          for (let index = pending.turnOrder.length - 1; index > 0; index--) {
            const swapIndex = Math.floor(Math.random() * (index + 1))
            ;[pending.turnOrder[index], pending.turnOrder[swapIndex]] = [pending.turnOrder[swapIndex], pending.turnOrder[index]]
          }
          pending.round = 1
          for (const player of Object.values(players)) player.number = null
          await saveState(current)
          const first = pending.turnOrder[0]
          return conn.sendMessage(m.chat, {
            text: `🎲 *APUESTA INICIADA*\nHay ${playerJids.length} participantes. Elijan un número distinto del 1 al ${pending.range}, en este orden aleatorio:\n\nLe toca primero a @${first.split('@')[0]}: *${usedPrefix}apostarpj numero <n>*`,
            mentions: playerJids,
          }, { quoted: m })
        }
        if (pending.phase === 'choosing') {
          const missing = pending.turnOrder.filter((jid) => players[jid].number == null)
          if (missing.length) return conn.sendMessage(m.chat, { text: `Todavía falta que elijan: ${missing.map((jid) => `@${jid.split('@')[0]}`).join(', ')}.`, mentions: missing })
          pending.phase = 'drawing'
        } else if (pending.phase !== 'reroll') {
          return conn.reply(m.chat, 'Esta apuesta no está lista para iniciar el sorteo.', m)
        }
        const drawn = Math.floor(Math.random() * pending.range) + 1
        pending.drawnNumbers ||= []
        pending.drawnNumbers.push(drawn)
        const winnerJid = playerJids.find((jid) => Number(players[jid].number) === drawn)
        if (!winnerJid) {
          pending.phase = 'reroll'
          await saveState(current)
          return conn.reply(m.chat, `🎲 Salió el *${drawn}* y nadie lo eligió. ${usedPrefix}apostarpj iniciar vuelve a sortear con los mismos números.`, m)
        }
        for (const id of allCharacterIds) {
          const character = current.characters.find((entry) => entry.id === id)
          character.owner = winnerJid
          character.claimedAt = now
          delete current.marketplace[id]
        }
        const inactivityReleaseAt = markPlayerMudaeActivity(current, winnerJid, now)
        current.activeRolls = current.activeRolls.filter((roll) => !allCharacterIds.includes(roll.characterId))
        current.pendingCharacterBet = null
        await saveState(current)
        if (inactivityReleaseAt) schedulePlayerInactivityRelease(conn, m.chat, winnerJid, inactivityReleaseAt)
        const wonCharacters = allCharacterIds.map((id) => current.characters.find((character) => character.id === id))
        return conn.sendMessage(m.chat, {
          text: `🏆 *APUESTA RESUELTA*\nSalió el número *${drawn}* y lo eligió @${winnerJid.split('@')[0]}. Se lleva los ${wonCharacters.length} personajes apostados:\n${wonCharacters.map((character) => `• *${character.name}* — ${character.album}`).join('\n')}`,
          mentions: playerJids,
        }, { quoted: m })
      }

      if (subcommand === 'numero') {
        if (pending.phase !== 'choosing') return conn.reply(m.chat, 'Todavía no se están eligiendo números.', m)
        if (!players[actor]) return conn.reply(m.chat, 'No participás en esta apuesta.', m)
        if (pending.turnOrder.find((jid) => players[jid].number == null) !== actor) return conn.reply(m.chat, 'Todavía no es tu turno para elegir.', m)
        const number = Number(parts[1])
        if (!Number.isInteger(number) || number < 1 || number > pending.range) return conn.reply(m.chat, `Elegí un número del 1 al ${pending.range}: ${usedPrefix}apostarpj numero <n>.`, m)
        if (playerJids.some((jid) => Number(players[jid].number) === number)) return conn.reply(m.chat, 'Ese número ya fue elegido; cada participante necesita uno distinto.', m)
        players[actor].number = number
        await saveState(current)
        const next = pending.turnOrder.find((jid) => players[jid].number == null)
        if (next) return conn.sendMessage(m.chat, { text: `🔢 @${actor.split('@')[0]} eligió *${number}*. Ahora le toca a @${next.split('@')[0]}.`, mentions: [actor, next] })
        return conn.sendMessage(m.chat, { text: `🔢 Todos eligieron. @${actor.split('@')[0]} eligió *${number}*. @${normalizeJid(pending.creatorJid).split('@')[0]}, usá *${usedPrefix}apostarpj iniciar* para sortear.`, mentions: playerJids })
      }
    }).catch((error) => {
      console.error('[MUDAE] Error en la apuesta de personajes:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo procesar la apuesta.\n> ${error.message}`, m)
    })
  }

  if (action === 'cambiarpj') {
    const tradeParts = String(text || '').split('+').map((part) => part.trim())
    let mode = ''
    let amount = 0
    let offeredName = ''
    let requestedName = ''
    let recipient = ''
    if (tradeParts.length === 2 && tradeParts.every(Boolean) && /^\d+$/.test(tradeParts[0])) {
      amount = Number(tradeParts[0])
      requestedName = tradeParts[1]
      mode = 'currency-for-character'
    } else if (tradeParts.length === 3 && tradeParts.every(Boolean) && /^\d+$/.test(tradeParts[1])) {
      amount = Number(tradeParts[1])
      offeredName = tradeParts[0]
      recipient = (await getMentionedJids(m, conn, text))[0] || ''
      mode = 'character-for-currency'
    } else if (tradeParts.length === 2 && tradeParts.every(Boolean)) {
      offeredName = tradeParts[0]
      requestedName = tradeParts[1]
      mode = 'character-exchange'
    }
    const validAmount = mode === 'character-exchange' || (Number.isSafeInteger(amount) && amount > 0)
    if (!mode || !validAmount) {
      return conn.reply(m.chat, `Uso:\n${usedPrefix}cambiarpj <tu personaje> + <personaje ajeno>\n${usedPrefix}cambiarpj <cantidad> + <personaje ajeno> (tu moneda por su personaje)\n${usedPrefix}cambiarpj <tu personaje> + <cantidad> + @usuario (tu personaje por su moneda)`, m)
    }
    if (mode === 'character-for-currency' && !recipient) {
      return conn.reply(m.chat, `Mencioná a quién le ofrecés el personaje: ${usedPrefix}cambiarpj <tu personaje> + <cantidad> + @usuario.`, m)
    }
    if (!actor) return conn.reply(m.chat, 'No pude identificar tu usuario para proponer el cambio.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const now = Date.now()
      const pending = current.pendingTrade
      if (pending?.expiresAt > now) {
        return conn.reply(m.chat, '⏳ Ya hay un intercambio pendiente en este grupo. Esperen a que lo acepten o venza.', m)
      }
      if (pending) current.pendingTrade = null

      let offered = null
      let requested = null
      if (offeredName) {
        const result = findCharacter(current, offeredName)
        if (result.matches.length > 1) return replyAmbiguous(conn, m, result.matches)
        offered = result.character
      }
      if (requestedName) {
        const result = findCharacter(current, requestedName)
        if (result.matches.length > 1) return replyAmbiguous(conn, m, result.matches)
        requested = result.character
      }
      if ((offeredName && !offered) || (requestedName && !requested)) {
        return conn.reply(m.chat, 'No encontré uno de los personajes en este grupo.', m)
      }
      const offeredDragonBall = Boolean(offered && dragonBallIdSet.has(offered.id))
      const requestedDragonBall = Boolean(requested && dragonBallIdSet.has(requested.id))
      if ((offeredDragonBall || requestedDragonBall) && mode === 'character-exchange') {
        return conn.reply(m.chat, dragonBallSaleInstructions(usedPrefix), m)
      }
      if ((offeredDragonBall || requestedDragonBall) && amount < MIN_DRAGON_BALL_SALE_PRICE) {
        return conn.reply(m.chat, `Las esferas del dragón se venden por un mínimo de ${MIN_DRAGON_BALL_SALE_PRICE} ${current.currency.name}.\n${dragonBallSaleInstructions(usedPrefix)}`, m)
      }
      if (offered && normalizeJid(offered.owner) !== actor) {
        return conn.reply(m.chat, 'El primer personaje tiene que pertenecerte.', m)
      }
      if (mode === 'character-exchange' && offered.id === requested.id) {
        return conn.reply(m.chat, 'Elegí dos personajes distintos para el intercambio.', m)
      }
      if (requested) {
        const requestedOwner = normalizeJid(requested.owner)
        if (!requestedOwner) return conn.reply(m.chat, 'El personaje solicitado no tiene dueño.', m)
        if (requestedOwner === actor) return conn.reply(m.chat, 'El personaje solicitado debe pertenecer a otra persona.', m)
        if (recipient && recipient !== requestedOwner) return conn.reply(m.chat, 'La persona mencionada no es dueña de ese personaje.', m)
        recipient = requestedOwner
      }
      if (recipient === actor) return conn.reply(m.chat, 'No podés hacer una propuesta a vos mismo.', m)

      if ((offered && isMascotProtected(current, offered)) || (requested && isMascotProtected(current, requested))) {
        return conn.reply(m.chat, 'Una mascota con proteccion activa no se puede transferir en un intercambio.', m)
      }
      const currencyTransfer = mode === 'currency-for-character'
        ? { amount, direction: 'offer' }
        : mode === 'character-for-currency'
          ? { amount, direction: 'request' }
          : null
      if (currencyTransfer) {
        current.wallets = current.wallets || {}
        const payer = currencyTransfer.direction === 'offer' ? actor : recipient
        const balance = Number(current.wallets[payer] || 0)
        if (balance < currencyTransfer.amount) {
          const payerLabel = payer === actor ? 'No tenés' : 'La otra persona no tiene'
          return conn.reply(m.chat, `${payerLabel} ${currencyTransfer.amount} ${current.currency.name} para este intercambio.`, m)
        }
      }

      current.pendingTrade = {
        proposer: actor,
        recipient,
        ...(offered ? { offeredCharacterId: offered.id } : {}),
        ...(requested ? { requestedCharacterId: requested.id } : {}),
        ...(currencyTransfer ? { currencyTransfer } : {}),
        expiresAt: now + 60 * 1000,
      }
      await saveState(current)
      const proposal = mode === 'character-exchange'
        ? `cambiar *${offered.name}* por *${requested.name}*`
        : mode === 'currency-for-character'
          ? `pagar ${amount} ${current.currency.name} por *${requested.name}*`
          : `cambiar *${offered.name}* por ${amount} ${current.currency.name}`
      return conn.sendMessage(m.chat, {
        text: `🔄 *PROPUESTA DE INTERCAMBIO*\n👤 @${actor.split('@')[0]} te propone ${proposal}.\n\n@${recipient.split('@')[0]}, respondé *${usedPrefix}acambio* dentro de 1 minuto para aceptar.`,
        mentions: [actor, recipient],
      }, { quoted: m })
    }).catch((error) => {
      console.error('[MUDAE] No se pudo proponer un intercambio:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo proponer el intercambio.\n> ${error.message}`, m)
    })
  }

  if (action === 'aceptarcambio' || action === 'acambio') {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const pending = current.pendingTrade
      if (!pending || pending.expiresAt <= Date.now()) {
        if (pending) {
          current.pendingTrade = null
          await saveState(current)
        }
        return conn.reply(m.chat, 'No hay una propuesta de intercambio vigente en este grupo.', m)
      }
      if (normalizeJid(pending.recipient) !== actor) return

      const offered = current.characters.find((character) => character.id === pending.offeredCharacterId)
      const requested = current.characters.find((character) => character.id === pending.requestedCharacterId)
      const currencyTransfer = pending.currencyTransfer
      const offeredDragonBall = Boolean(offered && dragonBallIdSet.has(offered.id))
      const requestedDragonBall = Boolean(requested && dragonBallIdSet.has(requested.id))
      const validDragonBallSale = currencyTransfer && (
        offeredDragonBall && !requestedDragonBall && currencyTransfer.direction === 'request' ||
        requestedDragonBall && !offeredDragonBall && currencyTransfer.direction === 'offer'
      )
      if ((offeredDragonBall || requestedDragonBall) &&
        (!validDragonBallSale || Number(currencyTransfer?.amount || 0) < MIN_DRAGON_BALL_SALE_PRICE)) {
        current.pendingTrade = null
        await saveState(current)
        return conn.reply(m.chat, dragonBallSaleInstructions(usedPrefix), m)
      }
      if (
        pending.offeredCharacterId && (!offered || normalizeJid(offered.owner) !== normalizeJid(pending.proposer)) ||
        pending.requestedCharacterId && (!requested || normalizeJid(requested.owner) !== normalizeJid(pending.recipient))
      ) {
        current.pendingTrade = null
        await saveState(current)
        return conn.reply(m.chat, 'La propuesta ya no es válida porque cambió la propiedad de uno de los personajes.', m)
      }

      if ((offered && isMascotProtected(current, offered)) || (requested && isMascotProtected(current, requested))) {
        current.pendingTrade = null
        await saveState(current)
        return conn.reply(m.chat, 'La propuesta se cancelo porque una mascota tiene proteccion activa.', m)
      }
      if (currencyTransfer) {
        current.wallets = current.wallets || {}
        const payer = currencyTransfer.direction === 'offer' ? normalizeJid(pending.proposer) : normalizeJid(pending.recipient)
        const receiver = payer === normalizeJid(pending.proposer) ? normalizeJid(pending.recipient) : normalizeJid(pending.proposer)
        const balance = Number(current.wallets[payer] || 0)
        if (balance < Number(currencyTransfer.amount || 0)) {
          current.pendingTrade = null
          await saveState(current)
          return conn.reply(m.chat, `Se canceló el intercambio: quien debía pagar ya no tiene ${currencyTransfer.amount} ${current.currency.name}.`, m)
        }
        current.wallets[payer] = balance - Number(currencyTransfer.amount)
        current.wallets[receiver] = Number(current.wallets[receiver] || 0) + Number(currencyTransfer.amount)
      }

      const now = Date.now()
      if (offered) {
        offered.owner = pending.recipient
        offered.claimedAt = now
        delete current.marketplace[offered.id]
      }
      if (requested) {
        requested.owner = pending.proposer
        requested.claimedAt = now
        delete current.marketplace[requested.id]
      }
      const recipientInactivityReleaseAt = offered ? markPlayerMudaeActivity(current, pending.recipient, now) : 0
      const proposerInactivityReleaseAt = requested ? markPlayerMudaeActivity(current, pending.proposer, now) : 0
      current.pendingTrade = null
      current.activeRolls = current.activeRolls.filter((roll) =>
        roll.characterId !== offered?.id && roll.characterId !== requested?.id
      )
      await saveState(current)
      if (recipientInactivityReleaseAt) schedulePlayerInactivityRelease(conn, m.chat, pending.recipient, recipientInactivityReleaseAt)
      if (proposerInactivityReleaseAt) schedulePlayerInactivityRelease(conn, m.chat, pending.proposer, proposerInactivityReleaseAt)
      const characterLines = [
        offered ? `🎴 *${offered.name}* ahora pertenece a @${pending.recipient.split('@')[0]}.` : '',
        requested ? `🎴 *${requested.name}* ahora pertenece a @${pending.proposer.split('@')[0]}.` : '',
      ].filter(Boolean).join('\n')
      const currencyLine = currencyTransfer
        ? `\n💰 ${currencyTransfer.amount} ${current.currency.name} pasaron a @${(currencyTransfer.direction === 'offer' ? pending.recipient : pending.proposer).split('@')[0]}.`
        : ''
      return conn.sendMessage(m.chat, {
        text: `✅ *INTERCAMBIO ACEPTADO*\n${characterLines}${currencyLine}`,
        mentions: [normalizeJid(pending.proposer), normalizeJid(pending.recipient)],
      }, { quoted: m })
    }).catch((error) => {
      console.error('[MUDAE] No se pudo aceptar un intercambio:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo aceptar el intercambio.\n> ${error.message}`, m)
    })
  }

  if (action === 'suertepj') {
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}suertepj <nombre>`, m)
    if (!actor) return conn.reply(m.chat, 'No pude identificar tu usuario para cambiar el personaje.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const now = Date.now()
      const availableAt = Number(current.tradeCooldowns[actor] || 0)
      if (availableAt > now) {
        const hours = Math.ceil((availableAt - now) / (60 * 60 * 1000))
        return conn.reply(m.chat, `⏳ Ya usaste la suerte hace poco. Podés volver a usar %suertep en aproximadamente ${hours} h.`, m)
      }

      const { character: unwanted, matches } = findCharacter(current, query)
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      if (!unwanted) return conn.reply(m.chat, 'No encontré ese personaje en este grupo.', m)
      if (normalizeJid(unwanted.owner) !== actor) {
        return conn.reply(m.chat, 'Solo podés cambiar un personaje que te pertenezca.', m)
      }
      if (dragonBallIdSet.has(unwanted.id)) return conn.reply(m.chat, dragonBallSaleInstructions(usedPrefix), m)

      if (isMascotProtected(current, unwanted)) return conn.reply(m.chat, 'Tu mascota tiene proteccion activa y no se puede liberar con suertep.', m)
      current.activeRolls = current.activeRolls.filter((roll) => roll.expiresAt > now)
      const activeCharacterIds = new Set(current.activeRolls.map((roll) => roll.characterId))
      const availableCharacters = current.characters.filter((character) =>
        isMudaeRollableCharacter(character) &&
        !isMascotProtected(current, character) &&
        !character.owner &&
        !dragonBallIdSet.has(character.id) &&
        !activeCharacterIds.has(character.id) &&
        !character.isGift &&
        character.mediaType !== 'video' &&
        Number(character.value || 0) <= Number(unwanted.value || 0)
      )
      if (!availableCharacters.length) {
        return conn.reply(m.chat, '🎴 No hay personajes libres sin GIF cuyo valor sea igual o menor al tuyo. Tu personaje no se modificó.', m)
      }

      const replacement = availableCharacters[Math.floor(Math.random() * availableCharacters.length)]
      unwanted.owner = null
      delete unwanted.claimedAt
      replacement.owner = actor
      replacement.claimedAt = now
      current.tradeCooldowns[actor] = now + MUDAE_CONFIG.TRADE_COOLDOWN
      await saveState(current)
      return conn.sendMessage(m.chat, withNewsletterForwardContext({
        image: await getCharacterMedia(replacement),
        caption: `🍀 *CAMBIO POR SUERTE*\n🎴 *${unwanted.name}* — ${unwanted.album} quedó libre.\n✨ Recibiste *${replacement.name}* — ${replacement.album} (${formatMoney(replacement.value)}).\n⏳ Podés volver a usar %suertep en 12 horas.`,
      }), { quoted: m })
    }).catch((error) => {
      console.error('[MUDAE] No se pudo cambiar un personaje:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo cambiar el personaje.\n> ${error.message}`, m)
    })
  }

  if (action === 'cajam') {
    if (!actor) return conn.reply(m.chat, 'No pude identificarte para abrir la caja misteriosa.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      if (!current.enabled) return conn.reply(m.chat, 'Mudae está desactivado en este grupo.', m)
      const now = Date.now()
      current.bonusLuckyBoxes ||= {}
      const hasBonusBox = Number(current.bonusLuckyBoxes[actor] || 0) > 0
      const availableAt = Number(current.luckyBoxCooldowns?.[actor] || 0)
      if (availableAt > now && !hasBonusBox) {
        return conn.reply(m.chat, `📦 Ya abriste la caja. Podés volver a usar %cajam en ${formatSpellWait(availableAt - now)}.`, m)
      }

      const balance = Number(current.wallets?.[actor] || 0)
      if (balance < MUDAE_CONFIG.LUCKY_BOX_COST) {
        return conn.reply(m.chat, `No te cobra nada, pero tenes que tener al menos ${MUDAE_CONFIG.LUCKY_BOX_COST} ${current.currency.emoji} ${current.currency.name} para abrir la caja.`, m)
      }

      pruneBonusRollCredits(current, actor, now)
      const rollAvailableAt = Number(current.rollCooldowns?.[actor] || 0)
      if (rollAvailableAt > 0 && rollAvailableAt <= now) {
        current.rollCounts[actor] = 0
        delete current.rollCooldowns[actor]
        const deferredPenalty = Math.max(0, Math.floor(Number(current.nextRollPenalties?.[actor] || 0)))
        if (deferredPenalty) {
          const limit = getRollLimitFor(current, actor, now)
          current.rollCounts[actor] = Math.min(limit, deferredPenalty)
          delete current.nextRollPenalties[actor]
        }
      }
      current.wallets ||= {}
      current.luckyBoxCooldowns ||= {}
      if (hasBonusBox) {
        current.bonusLuckyBoxes[actor] = Math.max(0, Number(current.bonusLuckyBoxes[actor] || 0) - 1)
        if (!current.bonusLuckyBoxes[actor]) delete current.bonusLuckyBoxes[actor]
      } else {
        current.luckyBoxCooldowns[actor] = now + MUDAE_CONFIG.LUCKY_BOX_COOLDOWN
      }
      const outcomes = [
        { type: 'currency', amount: 10 },
        { type: 'currency', amount: 50 },
        { type: 'currency', amount: 25 },
        { type: 'currency', amount: 75 },
        { type: 'currency', amount: 44 },
        { type: 'claim' },
        { type: 'rolls', amount: 5 },
        { type: 'rolls', amount: 2 },
        { type: 'rolls-claim-loss', amount: 20 },
        { type: 'claim-roll-loss' },
        { type: 'claim-fraction', amount: 0.5 },
        { type: 'claim-fraction', amount: 0.25 },
        { type: 'bonus-boxes', amount: 3 },
        { type: 'character-value', amount: 75 },
        { type: 'character-high-loss', amount: 200 },
        { type: 'character-low-value', amount: 150 },
        { type: 'character-high-value', amount: 100 },
        { type: 'vote-reset' },
        { type: 'currency-loss', amount: 10 },
        { type: 'currency-loss', amount: 30 },
        { type: 'currency-loss', amount: 50 },
        { type: 'currency-loss', amount: 15 },
        { type: 'currency-loss', amount: 33 },
        { type: 'rw-penalty' },
        { type: 'character-loss', amount: 60 },
        { type: 'claim-penalty' },
        { type: 'aura', amount: 100 },
        { type: 'aura-loss', amount: 20 },
        { type: 'aura', amount: 200 },
        { type: 'aura-loss', amount: 150 },
        { type: 'aura', amount: 400 },
        { type: 'aura-loss', amount: 1000 },
        { type: 'roll-loss' },
        { type: 'kiss' },
        { type: 'passion' },
        { type: 'group-distrust' },
        { type: 'nothing' },
      ]
      const outcome = outcomes[Math.floor(Math.random() * outcomes.length)]
      let result
      const resultMentions = []

      if (outcome.type === 'currency') {
        current.wallets[actor] += outcome.amount
        result = `🪙 ¡Ganaste *${outcome.amount} ${current.currency.name}*!`
      } else if (outcome.type === 'claim') {
        current.spellClaimCredits ||= {}
        current.spellClaimCredits[actor] ||= []
        current.spellClaimCredits[actor].push({
          availableAt: now,
          expiresAt: now + MUDAE_CONFIG.LUCKY_BOX_REWARD_DURATION,
          source: 'cajam',
        })
        const grantedCredit = getAvailableBonusClaim(current, actor, now).availableSpell
        if (!grantedCredit) throw new Error('No se pudo activar el reclamo extra de la caja.')
        result = '❤️ ¡Ganaste *1 reclamo extra*! Reacciona con ❤️ a un personaje de RW para reclamarlo; vence en 10 minutos.'
      } else if (outcome.type === 'claim-fraction') {
        current.cajamClaimProgress ||= {}
        const progress = Math.round((Math.max(0, Number(current.cajamClaimProgress[actor] || 0)) + outcome.amount) * 100) / 100
        const earned = Math.floor(progress + 1e-9)
        current.cajamClaimProgress[actor] = Math.round((progress - earned) * 100) / 100
        if (!current.cajamClaimProgress[actor]) delete current.cajamClaimProgress[actor]
        if (earned) {
          current.bonusClaimCredits ||= {}
          current.bonusClaimCredits[actor] = Number(current.bonusClaimCredits[actor] || 0) + earned
          result = `La fracción completó *${earned} claim*; ya está disponible. ${current.cajamClaimProgress[actor] ? `Progreso del siguiente: ${Math.round(current.cajamClaimProgress[actor] * 100)}%.` : ''}`.trim()
        } else {
          result = `Ganaste *${Math.round(outcome.amount * 100)}% de un claim*. Progreso acumulado de cajam: *${Math.round(current.cajamClaimProgress[actor] * 100)}%*; al completar el 100% recibís un claim extra.`
        }
      } else if (outcome.type === 'bonus-boxes') {
        current.bonusLuckyBoxes[actor] = Number(current.bonusLuckyBoxes[actor] || 0) + outcome.amount
        result = `Ganaste *2 cajam*: podés abrir la caja *${outcome.amount} veces más* sin esperar el cooldown.`
      } else if (outcome.type === 'rolls-claim-loss') {
        current.bonusRollCredits ||= {}
        current.bonusRollExpirations ||= {}
        current.bonusRollCredits[actor] = Number(current.bonusRollCredits[actor] || 0) + outcome.amount
        current.bonusRollExpirations[actor] = Array.isArray(current.bonusRollExpirations[actor]) ? current.bonusRollExpirations[actor] : []
        current.bonusRollExpirations[actor].push(...Array(outcome.amount).fill(now + MUDAE_CONFIG.LUCKY_BOX_RW_BONUS_DURATION))
        current.bonusClaimCredits ||= {}
        let claimLossText
        if (Number(current.bonusClaimCredits[actor] || 0) > 0) {
          current.bonusClaimCredits[actor] -= 1
          if (!current.bonusClaimCredits[actor]) delete current.bonusClaimCredits[actor]
          claimLossText = 'Perdiste 1 reclamo extra.'
        } else {
          const claimCooldown = Number(current.claimCooldowns?.[actor] || 0)
          if (claimCooldown > now) {
            current.claimCooldowns[actor] = claimCooldown + MUDAE_CONFIG.CLAIM_COOLDOWN
          } else {
            current.claimCounts ||= {}
            current.claimCounts[actor] = Math.min(MUDAE_CONFIG.CLAIM_LIMIT, Number(current.claimCounts[actor] || 0) + 1)
            if (current.claimCounts[actor] >= MUDAE_CONFIG.CLAIM_LIMIT) current.claimCooldowns[actor] = now + MUDAE_CONFIG.CLAIM_COOLDOWN
          }
          claimLossText = 'Perdiste 1 de tus reclamos disponibles.'
        }
        result = `Ganaste *${outcome.amount} RW temporales* (válidas por 30 minutos), pero ${claimLossText.toLowerCase()}`
      } else if (outcome.type === 'claim-roll-loss') {
        current.bonusClaimCredits ||= {}
        current.bonusClaimCredits[actor] = Number(current.bonusClaimCredits[actor] || 0) + 1
        const rollLimit = getRollLimitFor(current, actor, now)
        const usedRolls = Math.max(0, Number(current.rollCounts?.[actor] || 0))
        if (usedRolls < rollLimit) {
          current.rollCounts[actor] = usedRolls + 1
          result = 'Ganaste *1 claim extra*, pero perdiste *1 RW*.'
        } else {
          current.nextRollPenalties ||= {}
          current.nextRollPenalties[actor] = Math.max(1, Number(current.nextRollPenalties[actor] || 0) + 1)
          result = 'Ganaste *1 claim extra*, pero quedaste sin RW: la próxima recarga tendrás 1 tirada menos.'
        }
      } else if (outcome.type === 'rolls') {
        current.bonusRollCredits ||= {}
        current.bonusRollExpirations ||= {}
        current.bonusRollCredits[actor] = Number(current.bonusRollCredits[actor] || 0) + outcome.amount
        current.bonusRollExpirations[actor] = Array.isArray(current.bonusRollExpirations[actor])
          ? current.bonusRollExpirations[actor]
          : []
        current.bonusRollExpirations[actor].push(...Array(outcome.amount).fill(now + MUDAE_CONFIG.LUCKY_BOX_REWARD_DURATION))
        result = `🎲 ¡Ganaste *${outcome.amount} tiradas RW extra*! Usalas dentro de 10 minutos.`
      } else if (outcome.type === 'character-value' || outcome.type === 'character-loss') {
        const ownedCharacters = current.characters.filter((character) => normalizeJid(character.owner) === actor)
        if (!ownedCharacters.length) {
          result = '🎴 La caja quiso cambiar el valor de un personaje, pero todavía no tenés ninguno. ¡Esta vez no hubo efecto!'
        } else {
          const target = ownedCharacters[Math.floor(Math.random() * ownedCharacters.length)]
          const loss = outcome.type === 'character-loss'
            ? Math.min(outcome.amount, Math.max(0, Number(target.value || 0)))
            : 0
          const change = outcome.type === 'character-value' ? outcome.amount : -loss
          const updated = await updateCatalogCharacterValue(current, target.id, change)
          result = outcome.type === 'character-value'
            ? `✨ ¡*${updated.name}* ganó *${outcome.amount} de valor*! Ahora vale ${formatMoney(updated.value)}.`
            : loss
              ? `💥 *${updated.name}* perdió *${loss} de valor*. Ahora vale ${formatMoney(updated.value)}.`
              : `💥 *${updated.name}* ya no tenía valor para perder.`
        }
      } else if (['character-high-loss', 'character-low-value', 'character-high-value'].includes(outcome.type)) {
        const ownedCharacters = current.characters.filter((character) => normalizeJid(character.owner) === actor)
        if (!ownedCharacters.length) {
          result = 'La caja quiso cambiar el valor de uno de tus personajes, pero todavía no tenés ninguno. Esta vez no hubo efecto.'
        } else {
          const ordered = [...ownedCharacters].sort((a, b) => Number(a.value || 0) - Number(b.value || 0))
          const target = outcome.type === 'character-low-value' ? ordered[0] : ordered.at(-1)
          const delta = outcome.type === 'character-high-loss'
            ? -Math.min(outcome.amount, Math.max(0, Number(target.value || 0)))
            : outcome.amount
          const updated = await updateCatalogCharacterValue(current, target.id, delta)
          result = delta < 0
            ? `Tu personaje de mayor valor, *${updated.name}*, bajó *${Math.abs(delta)}* y ahora vale ${formatMoney(updated.value)}.`
            : `Tu personaje de ${outcome.type === 'character-low-value' ? 'menor' : 'mayor'} valor, *${updated.name}*, subió *${delta}* y ahora vale ${formatMoney(updated.value)}.`
        }
      } else if (outcome.type === 'vote-reset') {
        delete current.voteCooldowns[actor]
        delete current.pendingVotes[actor]
        result = '🗳️ ¡La caja te dio un voto nuevo! Usá %votarp para votar antes de volver a tirar RW.'
      } else if (outcome.type === 'currency-loss') {
        const loss = Math.min(outcome.amount, Number(current.wallets[actor] || 0))
        current.wallets[actor] -= loss
        result = loss
          ? `🪙 ¡Mala suerte! Perdiste *${loss} ${current.currency.name}*.`
          : `🪙 La caja quiso quitarte ${outcome.amount} ${current.currency.name}, pero protegí tu saldo para que no quede negativo.`
      } else if (outcome.type === 'aura' || outcome.type === 'aura-loss') {
        global.db.data.users ||= {}
        const auraUserKey = global.db.data.users[actor] ? actor : m.sender
        const auraUser = global.db.data.users[auraUserKey] || (global.db.data.users[auraUserKey] = {})
        const oldAura = Math.max(0, Number(auraUser.exp) || 0)
        const delta = outcome.type === 'aura' ? outcome.amount : -Math.min(outcome.amount, oldAura)
        auraUser.exp = Math.max(0, oldAura + delta)
        await global.db.write()
        result = outcome.type === 'aura-loss' && delta === 0
          ? `💫 La caja quiso quitarte ${outcome.amount} de aura, pero ya no tenés aura para perder.`
          : delta > 0
            ? `✨ ¡Ganaste *${delta} de aura*! Ahora tenés ${auraUser.exp.toLocaleString('es-AR')} aura.`
            : `💫 Perdiste *${Math.abs(delta)} de aura*. Ahora tenés ${auraUser.exp.toLocaleString('es-AR')} aura.`
      } else if (outcome.type === 'passion') {
        const ownedCharacters = current.characters.filter((character) => normalizeJid(character.owner) === actor)
        const beloved = ownedCharacters[Math.floor(Math.random() * ownedCharacters.length)]
        result = beloved
          ? `Ganaste una noche de pasión con *${beloved.name}*. La caja guarda el secreto.`
          : 'La caja prometió una noche de pasión, pero primero necesitás tener un personaje reclamado.'
      } else if (outcome.type === 'group-distrust') {
        result = 'Perdiste la confianza del grupo en que servís para algo. La caja no se hace responsable.'
      } else if (outcome.type === 'roll-loss') {
        const rollLimit = getRollLimitFor(current, actor, now)
        const usedRolls = Math.max(0, Number(current.rollCounts?.[actor] || 0))
        if (usedRolls < rollLimit) {
          current.rollCounts[actor] = usedRolls + 1
          result = '🎲 ¡Perdiste 1 RW! Te queda una tirada menos en esta recarga.'
        } else {
          current.nextRollPenalties ||= {}
          current.nextRollPenalties[actor] = Math.max(1, Number(current.nextRollPenalties[actor] || 0) + 1)
          result = '🎲 Perdiste 1 RW; como ya habías usado tus tiradas, la próxima recarga tendrás una menos. Después vuelve a la normalidad.'
        }
      } else if (outcome.type === 'kiss') {
        const botJid = normalizeJid(conn.user?.jid || conn.user?.id)
        const candidates = (groupMetadata?.participants || conn.chats?.[m.chat]?.metadata?.participants || [])
          .map((participant) => normalizeJid(participant.id || participant.jid || participant.lid))
          .filter((jid) => jid && jid !== actor && jid !== botJid && jid.includes('@'))
        const kissed = candidates[Math.floor(Math.random() * candidates.length)]
        if (kissed) {
          resultMentions.push(kissed)
          result = `💋 El destino te manda un beso de @${kissed.split('@')[0]}. Qué lindo detalle.`
        } else {
          result = '💋 La caja te dejó un beso lleno de cariño.'
        }
      } else if (outcome.type === 'rw-penalty') {
        const existingCurse = Number(current.rwCurses?.[actor]?.expiresAt || current.rwCurses?.[actor] || 0)
        const existingPenalty = Number(current.rwPenalties?.[actor]?.expiresAt || 0)
        const existingCooldown = Number(current.rollCooldowns?.[actor] || 0)
        const expiresAt = Math.max(now, existingCurse, existingPenalty, existingCooldown) + MUDAE_CONFIG.LUCKY_BOX_RW_PENALTY
        current.rwCurses ||= {}
        current.rwCurses[actor] = { expiresAt, source: 'cajam' }
        current.rollCooldowns[actor] = expiresAt
        result = '🌑 ¡Mala suerte! No podrás tirar RW durante 15 minutos; si ya tenías una espera, se sumó al final.'
      } else if (outcome.type === 'claim-penalty') {
        const existingPenalty = Number(current.claimPenalties?.[actor] || 0)
        const existingCooldown = Number(current.claimCooldowns?.[actor] || 0)
        const expiresAt = Math.max(now, existingPenalty, existingCooldown) + MUDAE_CONFIG.LUCKY_BOX_CLAIM_PENALTY
        current.claimPenalties ||= {}
        current.claimPenalties[actor] = expiresAt
        current.claimCooldowns[actor] = expiresAt
        result = '⛔ ¡Mala suerte! No podrás reclamar por 10 minutos; si ya tenías una espera, se sumó al final.'
      } else {
        result = '🍃 No apareció nada esta vez… ¡probá suerte de nuevo dentro de 4 horas!'
      }

      await saveState(current)
      return conn.sendMessage(m.chat, {
        text: `📦 *CAJA MISTERIOSA*\n\n${result}\n\n💰 Requiere tener: ${MUDAE_CONFIG.LUCKY_BOX_COST} ${current.currency.emoji} ${current.currency.name} · Saldo: ${current.wallets[actor]} ${current.currency.name}\n⏳ Próxima caja en 4 horas.`,
        mentions: resultMentions,
      }, { quoted: m })
    }).catch((error) => {
      console.error('[MUDAE] No se pudo abrir la caja misteriosa:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo abrir la caja misteriosa.\n> ${error.message}`, m)
    })
  }

  if (action === 'rw') {
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      if (!current.enabled) return conn.reply(m.chat, 'Mudae está desactivado en este grupo.', m)
      const now = Date.now()
      if (pruneBonusRollCredits(current, actor, now)) await saveState(current)
      const penalty = current.rwPenalties?.[actor]
      if (Number(penalty?.expiresAt || 0) > now) {
        return conn.reply(m.chat, `⛔ Tenés una penalización RW activa por ${formatSpellWait(Number(penalty.expiresAt) - now)}.${penalty.reason ? `\nRazón: ${penalty.reason}` : ''}`, m)
      }
      if (penalty) delete current.rwPenalties[actor]
      const curse = current.rwCurses?.[actor]
      if (Number(curse?.expiresAt || curse) > now) {
        const remaining = formatSpellWait(Number(curse.expiresAt || curse) - now)
        return conn.reply(m.chat, curse?.source === 'cajam'
          ? `📦 La caja te dejó sin tiradas RW por ${remaining}. Todavía podés reclamar personajes activos.`
          : `🌑 Estás embrujado: no podés tirar RW por ${remaining}. Todavía podés reclamar personajes activos.`, m)
      }
      if (curse) delete current.rwCurses[actor]
      if (Number(current.voteCooldowns[actor] || 0) <= now) {
        return conn.reply(m.chat, `🗳️ Para tirar *%rw*, primero tenés que votar por un personaje.\nUsá *${usedPrefix}votarpj <nombre>*; por ejemplo: *${usedPrefix}votarpj Goku*.`, m)
      }
      current.activeRolls = current.activeRolls.filter((roll) => roll.expiresAt > now)
      if (now < Number(current.lastRollAt || 0) + MUDAE_CONFIG.ROLL_COOLDOWN) return
      const rollLimit = getRollLimitFor(current, actor, now)
      const availableAt = Number(current.rollCooldowns[actor] || 0)
      const usingContributionRoll = Number(current.contributionRollCredits?.[actor] || 0) > 0
      let usingBonusRoll = usingContributionRoll || Number(current.bonusRollCredits[actor] || 0) > 0
      if (availableAt > now && Number(current.rollCounts[actor] || 0) >= rollLimit && !usingBonusRoll) {
        const seconds = Math.ceil((availableAt - now) / 1000)
        const minutes = Math.floor(seconds / 60)
        return conn.reply(
          m.chat,
          `⏳ Agotaste tus ${rollLimit} RW. Vuelve en ${minutes ? `${minutes} min ${seconds % 60} s` : `${seconds} s`}.`,
          m
        )
      }
      if (availableAt > 0 && availableAt <= now) {
        current.rollCounts[actor] = 0
        delete current.rollCooldowns[actor]
        const deferredPenalty = Math.max(0, Math.floor(Number(current.nextRollPenalties?.[actor] || 0)))
        if (deferredPenalty) {
          current.rollCounts[actor] = Math.min(rollLimit, deferredPenalty)
          delete current.nextRollPenalties[actor]
        }
      }
      const rollCount = Number(current.rollCounts[actor] || 0)
      if (rollCount >= rollLimit && !usingBonusRoll) {
        current.rollCooldowns[actor] = now + MUDAE_CONFIG.ROLL_EXHAUSTED_COOLDOWN
        await saveState(current)
        return conn.reply(
          m.chat,
          `⏳ Agotaste tus ${rollLimit} tiradas RW. Podés volver a tirar en 30 min.`,
          m
        )
      }
      const activeCharacterIds = new Set(current.activeRolls.map((roll) => roll.characterId))
      const availableSpells = SPELL_CARDS.filter((spell) =>
        !activeCharacterIds.has(spell.id) && !getActiveSpellHolder(current, spell.id, now)
      )
      const exclusion = current.excludedAlbumsByUser?.[actor]
      const excludedAlbums = new Set((Array.isArray(exclusion?.albums) ? exclusion.albums : [])
        .filter((album) => Number(exclusion.albumExpiresAt?.[album] || exclusion.expiresAt || 0) > now)
        .map(normalizeMudaeIdentity))
      if (exclusion && !excludedAlbums.size) delete current.excludedAlbumsByUser[actor]
      const availableCharacters = [...current.characters.filter(isMudaeRollableCharacter), ...availableSpells]
        .filter((character) => !activeCharacterIds.has(character.id) && !excludedAlbums.has(normalizeMudaeIdentity(character.album)))
      if (!availableCharacters.length) {
        await saveState(current)
        return conn.reply(m.chat, '🎴 *NO HAY PERSONAJES PARA TIRAR*\nProbá de nuevo cuando termine otro roll.', m)
      }
      const giftCharacters = availableCharacters.filter((character) => character.isGift || character.mediaType === 'video')
      const standardCharacters = availableCharacters.filter((character) => !character.isGift && character.mediaType !== 'video')
      const rankedCharacters = current.characters
        .filter((character) => isMudaeRollableCharacter(character) && !character.isGift && character.mediaType !== 'video')
        .sort((first, second) =>
        Number(second.value || 0) - Number(first.value || 0)
      )
      const rankById = new Map(rankedCharacters.map((character, rank) => [character.id, rank]))
      const rollableCharacters = current.characters.filter(isMudaeRollableCharacter)
      const unclaimedCount = rollableCharacters.filter((character) => !normalizeJid(character.owner)).length
      const unclaimedRatio = rollableCharacters.length ? unclaimedCount / rollableCharacters.length : 0
      const claimedRatio = 1 - unclaimedRatio
      const unclaimedClaimProgressMultiplier = claimedRatio >= 0.95 ? 5
        : claimedRatio >= 0.90 ? 4
          : claimedRatio >= 0.75 ? 3
            : claimedRatio >= 0.50 ? 2
              : 1
      const unclaimedWeightBoost = unclaimedRatio <= 0.10 ? 1.55 : unclaimedRatio <= 0.30 ? 1.40 : unclaimedRatio <= 0.50 ? 1.20 : 1
      const weightedCharacters = standardCharacters.map((character) => ({
        character,
        weight: (isSpellCard(character) ? getSpellRollWeight(current, character) : getRollWeight(rankById.get(character.id))) *
          (!isSpellCard(character) && !normalizeJid(character.owner) ? unclaimedWeightBoost * unclaimedClaimProgressMultiplier : 1),
      })).sort((first, second) =>
        (rankById.get(first.character.id) ?? Number.MAX_SAFE_INTEGER) -
        (rankById.get(second.character.id) ?? Number.MAX_SAFE_INTEGER)
      )
      const totalStandardWeight = weightedCharacters.reduce((total, item) => total + item.weight, 0)
        const giftRollProbability = getGiftRollProbability(giftCharacters.length, current)
      const availableDragonBalls = standardCharacters.filter((character) => dragonBallIdSet.has(character.id) && !character.owner)
      const radarHolder = getActiveSpellHolder(current, 'spell-radar-deseo', now)
      const magnetHolder = getActiveSpellHolder(current, 'spell-iman-album', now)
      const wantedCharacters = radarHolder?.jid === actor
        ? standardCharacters.filter((character) => current.users?.[actor]?.wishlist?.includes(character.id))
        : []
      const albumCharacters = magnetHolder?.jid === actor
        ? standardCharacters.filter((character) => normalizeMudaeIdentity(magnetHolder.album) === normalizeMudaeIdentity(character.album))
        : []
      const hasWishBoost = wantedCharacters.length > 0
      const hasAlbumBoost = albumCharacters.length > 0
      const wishChance = hasWishBoost ? 0.01 : 0
      const albumChance = hasAlbumBoost ? 0.005 : 0
      const specialRoll = Math.random()
      let character
      if (hasWishBoost && specialRoll < wishChance) {
        character = wantedCharacters[Math.floor(Math.random() * wantedCharacters.length)]
      } else if (hasAlbumBoost && specialRoll >= wishChance && specialRoll < wishChance + albumChance) {
        character = albumCharacters[Math.floor(Math.random() * albumCharacters.length)]
      } else if (availableDragonBalls.length && Math.random() < Number(current.dragonBallRollProbability ?? MUDAE_CONFIG.DRAGON_BALL_ROLL_PROBABILITY)) {
        character = availableDragonBalls[Math.floor(Math.random() * availableDragonBalls.length)]
      } else if (giftCharacters.length && Math.random() < giftRollProbability) {
        const weightedGifts = giftCharacters.map((gift) => ({ character: gift, weight: getGiftRollWeight(current, gift) }))
        const totalGiftWeight = weightedGifts.reduce((total, item) => total + item.weight, 0)
        let randomGiftWeight = Math.random() * totalGiftWeight
        character = weightedGifts.at(-1).character
        for (const item of weightedGifts) {
          randomGiftWeight -= item.weight
          if (randomGiftWeight < 0) {
            character = item.character
            break
          }
        }
      } else {
        if (!standardCharacters.length) {
          await saveState(current)
          return conn.reply(m.chat, '🎴 *NO HAY PERSONAJES PARA TIRAR*\nProbá de nuevo cuando termine otro roll.', m)
        }
        let randomWeight = Math.random() * totalStandardWeight
        character = weightedCharacters.at(-1).character
        for (const item of weightedCharacters) {
          randomWeight -= item.weight
          if (randomWeight < 0) {
            character = item.character
            break
          }
        }
      }
      const rollDuration = getRollDuration(current)
      const expiresAt = now + rollDuration
      const owner = normalizeJid(character.owner)
      let diamondDrop = null
      if (owner && Math.random() < MUDAE_CONFIG.DIAMOND_DROP_PROBABILITY) {
        const rollTier = Math.random()
        const tier = rollTier < 0.65 ? 'orange' : rollTier < 0.92 ? 'green' : 'blue'
        const amount = tier === 'orange' ? 10 : tier === 'green' ? 20 : 30
        diamondDrop = {
          tier,
          amount,
          color: MUDAE_CONFIG.DIAMOND_ENERGY[tier].emoji,
          emoji: current.currency.emoji,
          name: current.currency.name,
        }
      }
      const wishers = []
      const seenWisherAliases = new Set()
      for (const [jid, user] of Object.entries(current.users)) {
        if (!Array.isArray(user?.wishlist) || !user.wishlist.includes(character.id)) continue
        const normalized = normalizeJid(jid)
        const aliases = getIdentityAliases(current, normalized, groupMetadata)
        if ([...aliases].some((alias) => seenWisherAliases.has(alias))) continue
        wishers.push(normalized)
        for (const alias of aliases) seenWisherAliases.add(alias)
      }
      const ownerAliases = owner ? getIdentityAliases(current, owner, groupMetadata) : new Set()
      const mutedOwner = Boolean(owner && Object.entries(current.mutedRw || {}).some(([jid, muted]) =>
        muted && [...getIdentityAliases(current, jid, groupMetadata)].some((alias) => ownerAliases.has(alias))
      ))
      const ownerDisplay = owner
        ? await resolveCharacterOwner(conn, current, groupMetadata, owner)
        : null
      const isMutedOwnerAlias = (jid) => mutedOwner &&
        [...getIdentityAliases(current, jid, groupMetadata)].some((alias) => ownerAliases.has(alias))
      const visibleWishers = await Promise.all(wishers.map(async (jid) =>
        isMutedOwnerAlias(jid) ? ownerDisplay.label : `@${jid.split('@')[0]}`
      ))
      const wishLine = visibleWishers.length
        ? `\n✨💖 *Deseado por:* ${visibleWishers.join(' · ')} 💖✨`
        : ''
      const mentionOwner = !mutedOwner && ownerDisplay?.mentionJid
      const ownerLabel = mentionOwner ? `@${ownerDisplay.phoneNumber}` : ownerDisplay?.label
      const mascot = getCharacterMascot(current, character)
      const ownershipLine = owner
        ? `\n${mascot ? '🐾 Mascota de' : '👑 *Reclamado por:*'} ${ownerLabel}\n🚫 Personaje ya reclamado.`
        : '\nReaccioná con ❤️ para reclamarlo.'
      const mentions = [...new Set([...wishers.filter((jid) => !isMutedOwnerAlias(jid)), ...(mentionOwner ? [mentionOwner] : [])])]
      let sent
      try {
      const diamondLine = diamondDrop
        ? `\n\nAparecieron *${diamondDrop.amount} ${diamondDrop.name}* ${diamondDrop.color}. Reaccioná con ${diamondDrop.emoji} para reclamar.`
        : ''
      const isSpell = isSpellCard(character)
      const rankEmojis = getCharacterRankEmojis(current)
      const rollInfo = isSpell
        ? `✨ *${character.name}*\n📜 *Efecto:* ${character.effect}\n💰 *Reclamo:* ${MUDAE_CONFIG.SPELL_CLAIM_COST} ${current.currency.emoji} ${current.currency.name}\nReaccioná con ❤️ para reclamarlo.`
        : `🎴 *${formatCharacterDisplayName(current, character, rankEmojis)}*\n📚 *Álbum:* ${character.album}\n💰 *Valor:* ${formatMoney(character.value)}${wishLine}${ownershipLine}`
      const durationLabel = rollDuration >= 60 * 1000 ? '1 minuto' : `${Math.round(rollDuration / 1000)} segundos`
      const availabilityLine = isSpell || !owner ? `\n\n⏳ *Disponible por:* ${durationLabel}.` : ''
      const characterTitle = !isSpell && !owner && visibleWishers.length
        ? '✨💖 *PERSONAJE* 💖✨'
        : `✨ *${isSpell ? 'HECHIZO TEMPORAL' : 'PERSONAJE'}*`
      const caption = `${characterTitle}\n\n${rollInfo}${availabilityLine}${diamondLine}${rollCount + 1 >= rollLimit && !usingBonusRoll ? `\nAgotaste tus ${rollLimit} tiradas RW; volves a tirar en 30 minutos.` : ''}`
        if ((character.isGift || character.mediaType === 'video') && !owner) {
          await conn.sendMessage(m.chat, withNewsletterForwardContext({
            text: `🎁 *PERSONAJE CON IMAGEN OCULTA DESBLOQUEADO*\n\n🎴 *${formatCharacterDisplayName(current, character, rankEmojis)}* apareció...\n⏳ En 5 segundos revelamos su GIF. ¡Atentos!`,
            mentions: wishers,
          }), { quoted: m })
          await new Promise((resolve) => setTimeout(resolve, MUDAE_CONFIG.GIFT_REVEAL_DELAY))
          sent = await conn.sendMessage(m.chat, withNewsletterForwardContext({
          video: await getCharacterMedia(character),
            mimetype: 'video/mp4',
            gifPlayback: true,
            caption,
            mentions,
          }), { quoted: m })
        } else if (character.isGift || character.mediaType === 'video') {
          sent = await conn.sendMessage(m.chat, withNewsletterForwardContext({
          video: await getCharacterMedia(character),
            mimetype: 'video/mp4',
            gifPlayback: true,
            caption,
            mentions,
          }), { quoted: m })
        } else {
          sent = await conn.sendMessage(m.chat, withNewsletterForwardContext({
          image: await getCharacterMedia(character),
            caption,
            mentions,
          }), { quoted: m })
        }
        if (!sent?.key?.id) throw new Error('WhatsApp no devolvió el ID del mensaje del roll.')
        current.activeRolls.push({ messageId: sent.key.id, characterId: character.id, expiresAt, wishers: [...wishers], ...(diamondDrop ? { diamondDrop } : {}) })
        if (usingContributionRoll) {
          current.contributionRollCredits[actor] = Math.max(0, Number(current.contributionRollCredits[actor] || 0) - 1)
          if (!current.contributionRollCredits[actor]) delete current.contributionRollCredits[actor]
        } else if (usingBonusRoll) {
          current.bonusRollCredits[actor] = Math.max(0, Number(current.bonusRollCredits[actor] || 0) - 1)
          if (!current.bonusRollCredits[actor]) delete current.bonusRollCredits[actor]
          const expirations = current.bonusRollExpirations?.[actor]
          if (Array.isArray(expirations) && expirations.length) {
            expirations.shift()
            if (!expirations.length) delete current.bonusRollExpirations[actor]
          }
        } else {
          current.rollCounts[actor] = rollCount + 1
        }
        delete current.pendingVotes[actor]
        current.lastRollAt = now
        if (!usingBonusRoll && rollCount + 1 >= rollLimit) {
          current.rollCooldowns[actor] = now + MUDAE_CONFIG.ROLL_EXHAUSTED_COOLDOWN
        }
        await saveState(current)
        if (diamondDrop) {
          try { await conn.sendMessage(m.chat, { react: { text: current.currency.emoji, key: sent.key } }) } catch {}
        }
        return sent
      } catch (error) {
        current.activeRolls = current.activeRolls.filter((roll) => roll.messageId !== sent?.key?.id)
        await saveState(current)
        throw error
      }
    }).catch((error) => {
      console.error('[MUDAE] No se pudo generar un roll:', error?.stack || error)
      return conn.reply(m.chat, `⚠️ *NO SE PUDO GENERAR EL ROLL*\n> ${error.message}`, m)
    })
  }

  if (action === 'personajes' || action === 'pjs' || action === 'inv') {
    const rawText = String(text || '').trim()
    const pageMatch = /^(\d{1,3})(?:\s+|$)/.exec(rawText)
    const page = pageMatch ? Number(pageMatch[1]) : 1
    const queryText = pageMatch ? rawText.slice(pageMatch[0].length).trim() : rawText
    const albumSeparator = queryText.indexOf('+')
    const targetText = (albumSeparator >= 0 ? queryText.slice(0, albumSeparator) : queryText).trim()
    const albumText = albumSeparator >= 0 ? queryText.slice(albumSeparator + 1).trim() : ''
    if (albumSeparator >= 0 && !albumText) return conn.reply(m.chat, `Uso: ${usedPrefix}pjs [persona] + <álbum>`, m)
    const target = await getMentionTarget(m, conn, targetText)
    let resolvedTarget = target
    if (targetText && target === actor && !getUserIdentifier(targetText) && !(await getMentionedJids(m, conn, targetText)).length) {
      const nameQuery = normalizeMudaeIdentity(targetText.replace(/^@/, ''))
      const participants = Array.isArray(groupMetadata?.participants) ? groupMetadata.participants : []
      const nameMatches = participants.filter((participant) => {
        const names = [participant.name, participant.notify, participant.pushName, participant.vname, participant.verifiedName]
          .filter(Boolean).map(normalizeMudaeIdentity)
        return names.includes(nameQuery)
      })
      if (nameMatches.length === 1) resolvedTarget = nameMatches[0].id || nameMatches[0].jid || nameMatches[0].lid || actor
      else if (nameMatches.length > 1) return conn.reply(m.chat, 'Ese nombre coincide con varias personas; mencioná a quien buscás.', m)
      else return conn.reply(m.chat, 'No encontré a esa persona. Mencionala o usá %pjs + <álbum> para ver tus personajes.', m)
    }
    const selectedAlbumQuery = normalizeMudaeIdentity(albumText)
    const selectedAlbum = albumSeparator >= 0
      ? state.albums.find((item) => normalizeMudaeIdentity(item) === selectedAlbumQuery)
      : null
    if (albumSeparator >= 0 && !selectedAlbum) return conn.reply(m.chat, `No encontré el álbum "${albumText}".`, m)
    const matchedOwners = getClaimOwnerMatches(state, resolvedTarget, groupMetadata)
    const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
    const targetFallbackPhone = getPhoneNumber(targetText.match(/@(\+?[\d\s().-]{7,25})/)?.[1]) ||
      getPhoneNumber(targetText) ||
      getPhoneNumber(resolvedTarget)
    const targetDisplay = await getUserDisplay(resolvedTarget, targetFallbackPhone)
    const pushName = String(m.pushName || '').trim()
    const ownerName = resolvedTarget === actor && pushName && !isPhoneNumberLabel(pushName)
      ? pushName
      : targetDisplay.label
    const targetArgument = `${resolvedTarget === actor
      ? ''
      : ` @${targetDisplay.phoneNumber || (resolvedTarget.endsWith('@lid') ? 'usuario' : getPhoneNumber(resolvedTarget) || 'usuario')}`}${selectedAlbum ? ` + ${selectedAlbum}` : ''}`
    if (matchedOwners.length > 1) return conn.reply(m.chat, 'Ese número o ID coincide con más de un jugador; usa el ID exacto que muestra %mudae jugadores.', m)
    const ownerIds = new Set(matchedOwners)
    const collection = state.characters.filter((character) =>
      ownerIds.has(normalizeJid(character.owner)) && (!selectedAlbum || normalizeMudaeIdentity(character.album) === selectedAlbumQuery)
    )
    if (!collection.length) return conn.reply(m.chat, selectedAlbum
      ? `${ownerName} no tiene personajes del álbum *${selectedAlbum}*.`
      : `👑 *${ownerName} todavía no tiene personajes en este grupo.*`, m)
    const total = collection.reduce((sum, character) => sum + Number(character.value || 0), 0)
    const pageSize = 100
    const grouped = new Map()
    for (const character of collection) {
      const key = normalizeMudaeIdentity(character.album)
      const group = grouped.get(key) || { album: character.album, characters: [] }
      group.characters.push(character)
      grouped.set(key, group)
    }
    const pages = []
    let pageGroups = []
    let pageCharacterCount = 0
    for (const group of grouped.values()) {
      let offset = 0
      while (offset < group.characters.length) {
        const availableSlots = pageSize - pageCharacterCount
        const characters = group.characters.slice(offset, offset + availableSlots)
        pageGroups.push({ album: group.album, characters })
        pageCharacterCount += characters.length
        offset += characters.length
        if (pageCharacterCount === pageSize) {
          pages.push(pageGroups)
          pageGroups = []
          pageCharacterCount = 0
        }
      }
    }
    if (pageGroups.length) pages.push(pageGroups)
    const totalPages = pages.length
    if (!Number.isInteger(page) || page < 1 || page > totalPages) {
      return conn.reply(m.chat, `📄 Página no válida. ${ownerName} tiene ${totalPages} ${totalPages === 1 ? 'página' : 'páginas'}; usá ${usedPrefix}pjs 1${targetArgument}.`, m)
    }
    const currentPageGroups = pages[page - 1]
    const rankEmojis = getCharacterRankEmojis(state)
    let number = pages.slice(0, page - 1).reduce((sum, groups) =>
      sum + groups.reduce((count, group) => count + group.characters.length, 0), 0) + 1
    const currentPageCount = currentPageGroups.reduce((sum, group) => sum + group.characters.length, 0)
    const details = currentPageGroups.map(({ album, characters }) =>
      `📚 *${album}*\n${characters.map((character) => `${number++}. *${formatCharacterDisplayName(state, character, rankEmojis)}* — ${formatMoney(character.value)}`).join('\n')}`
    ).join('\n\n')
    const nextPageHint = page < totalPages
      ? `\n➡️ Siguiente parte: ${usedPrefix}pjs ${page + 1}${targetArgument}`
      : ''
    await conn.reply(
      m.chat,
      `👑 *PERSONAJES DE ${ownerName.toLocaleUpperCase('es')}*\n📄 Parte ${page} de ${totalPages} · ${currentPageCount} personajes\n\n${details}\n\n🎴 Personajes: ${collection.length}\n💰 Valor total: ${formatMoney(total)}${nextPageHint}`,
      m
    )
    if (commandName === 'pjs2') await sendCharacterValueCarousel(conn, m, state, collection, `Top de ${ownerName}`, groupMetadata)
    return
  }

  if (action === 'ainfo') {
    const catalog = await loadCatalog()
    const inputParts = String(text || '').trim().split(/\s+/).filter(Boolean)
    let page = 1
    if (inputParts.length > 1 && /^\d+$/.test(inputParts.at(-1))) page = Number(inputParts.pop())
    const albumQuery = normalizeMudaeIdentity(inputParts.join(' '))
    if (!albumQuery) return conn.reply(m.chat, `Uso: ${usedPrefix}ainfo <álbum> [página]`, m)
    const album = state.albums.find((item) => normalizeMudaeIdentity(item) === albumQuery)
    if (!album) return conn.reply(m.chat, `No encontré el álbum "${inputParts.join(' ')}".`, m)
    const isDragonBallAlbum = normalizeMudaeIdentity(album) === normalizeMudaeIdentity(dragonBallCharacters[0].album)
    let dragonBallStatusLine = ''
    if (isDragonBallAlbum) {
      await refreshDragonBallSetExpiry(conn, m.chat)
      const dragonBallState = await loadState(m.chat)
      const { claimed, complete } = getDragonBallSetStatus(dragonBallState)
      const expiresAt = Number(dragonBallState.dragonBallSet?.expiresAt || 0)
      dragonBallStatusLine = complete
        ? `🐉 Esferas reclamadas: *7/7 · todas*. Se liberan en *${formatDragonBallRemaining(expiresAt - Date.now())}*.`
        : `🐉 Esferas reclamadas: *${claimed}/7*. Cuando estén las siete, se liberan en *1 día y medio*.`
    }
    if (!Number.isInteger(page) || page < 1) return conn.reply(m.chat, `Uso: ${usedPrefix}ainfo <álbum> [página]`, m)
    const characters = state.characters
      .filter((character) => normalizeMudaeIdentity(character.album) === albumQuery)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    const missing = catalog.pendingImageCharacters
      .filter((character) => normalizeMudaeIdentity(character.album) === albumQuery)
      .sort((a, b) => a.name.localeCompare(b.name, 'es'))
    const totalEntries = characters.length + missing.length
    if (!totalEntries) return conn.reply(m.chat, `📚 *${album}* todavía no tiene personajes.`, m)
    const pageSize = 50
    const totalPages = Math.ceil(totalEntries / pageSize)
    if (page > totalPages) return conn.reply(m.chat, `Esa página no existe. Hay ${totalPages}; usa ${usedPrefix}ainfo ${album} 1 para empezar.`, m)
    const combined = [
      ...characters.map((character) => ({ type: 'character', character })),
      ...missing.map((character) => ({ type: 'missing', character })),
    ]
    const pageItems = combined.slice((page - 1) * pageSize, page * pageSize)
    const rankEmojis = getCharacterRankEmojis(state)
    const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
    const lines = await Promise.all(pageItems.map(async ({ type, character }, index) => {
      const number = (page - 1) * pageSize + index + 1
      if (type === 'missing') return `${number}. *${formatCharacterDisplayName(state, character, rankEmojis)}* — 🖼️ Sin imagen`
      if (!character.owner && (character.isGift || character.mediaType === 'video')) return `${number}. 🔒 *Bloqueado* — GIF oculto`
      const owner = character.owner ? await getUserDisplay(character.owner) : null
      return `${number}. *${formatCharacterDisplayName(state, character, rankEmojis)}* — ${formatMoney(character.value)}${owner ? ` · 👑 ${owner.label}` : ''}`
    }))
    await sendLongText(conn, m.chat, `📚 *PERSONAJES DE ${album.toLocaleUpperCase('es')}* (👑 = reclamado)\n${dragonBallStatusLine ? `${dragonBallStatusLine}\n` : ''}Página ${page}/${totalPages}\n${lines.join('\n')}\n🎴 Total: ${totalEntries} · Sin imagen: ${missing.length}`, m)
    if (commandName === 'ainfo2') {
      await sendCharacterValueCarousel(conn, m, state, characters.filter((character) => normalizeMudaeIdentity(character.album) === albumQuery), `Top del album ${album}`, groupMetadata)
    }
    return
  }
  if (action === 'toppj') {
    const albumQuery = String(text || '').replace(/^\s*\+\s*/, '').trim()
    if (albumQuery) {
      const albumIdentity = normalizeMudaeIdentity(albumQuery)
      const albumCharacters = state.characters.filter((character) => normalizeMudaeIdentity(character.album) === albumIdentity)
      if (!albumCharacters.length) {
        const albums = [...new Map(state.characters.map((character) => [normalizeMudaeIdentity(character.album), character.album])).values()]
        const suggestions = albums.filter((album) => normalizeMudaeIdentity(album).includes(albumIdentity)).slice(0, 8)
        return conn.reply(m.chat, `No encontré el álbum *${albumQuery}*.${suggestions.length ? ` Quizás quisiste decir: ${suggestions.join(', ')}.` : ''}`, m)
      }
      const ranking = new Map()
      for (const character of albumCharacters) {
        const owner = normalizeJid(character.owner)
        if (!owner) continue
        const current = ranking.get(owner) || { count: 0, value: 0 }
        current.count += 1
        current.value += Number(character.value || 0)
        ranking.set(owner, current)
      }
      const sorted = [...ranking].sort((first, second) =>
        second[1].value - first[1].value || second[1].count - first[1].count || first[0].localeCompare(second[0])
      )
      const getUserDisplay = createGroupUserDisplayResolver(conn, m.chat, groupMetadata)
      const top = sorted.slice(0, 10)
      const medals = ['🥇', '🥈', '🥉']
      const lines = await Promise.all(top.map(async ([jid, score], index) => {
        const user = await getUserDisplay(jid)
        return `${medals[index] || `${index + 1}.`} ${user.label} · ${score.count} personajes · ${formatMoney(score.value)}`
      }))
      const freeCount = albumCharacters.filter((character) => !normalizeJid(character.owner)).length
      const claimedCount = albumCharacters.length - freeCount
      const heading = `🏆 *TOP DEL ÁLBUM ${String(albumCharacters[0].album).toLocaleUpperCase('es')}*`
      const body = lines.length ? lines.join('\n') : 'Todavía nadie reclamó personajes de este álbum.'
      let leaders = ''
      if (sorted.length) {
        const mostByCount = [...sorted].sort((a, b) => b[1].count - a[1].count || b[1].value - a[1].value)[0]
        const [valueLeaderName, countLeaderName] = await Promise.all([
          getUserDisplay(sorted[0][0]).then((user) => user.label),
          getUserDisplay(mostByCount[0]).then((user) => user.label),
        ])
        leaders = `\n💰 Más valor: ${valueLeaderName} (${formatMoney(sorted[0][1].value)})\n🎴 Más cantidad: ${countLeaderName} (${mostByCount[1].count} personajes)`
      }
      return conn.reply(m.chat, `${heading}\n_Ranking por valor total; también muestra cuántos personajes tiene cada jugador._${leaders}\n\n${body}\n\n💰 Total reclamado: ${claimedCount}/${albumCharacters.length}\n✨ Libres todavía: ${freeCount}`, m)
    }
    const ranking = new Map()
    for (const character of state.characters) {
      if (!character.owner) continue
      const owner = normalizeJid(character.owner)
      const current = ranking.get(owner) || { count: 0, value: 0 }
      current.count += 1
      current.value += Number(character.value || 0)
      ranking.set(owner, current)
    }
    const sorted = [...ranking].sort((a, b) => b[1].value - a[1].value || b[1].count - a[1].count || a[0].localeCompare(b[0]))
    if (!sorted.length) return conn.reply(m.chat, '🏆 *TODAVÍA NO HAY RECLAMOS*\n¡Sé el primero en conseguir un personaje!', m)
    const medals = ['🥇', '🥈', '🥉']
    const top = sorted.slice(0, 10)
    const mostCharacters = Math.max(...sorted.map(([, score]) => score.count))
    const lines = await Promise.all(top.map(async ([jid, score], index) =>
      `${medals[index] || `*${index + 1}.*`}${score.count === mostCharacters ? ' 👑' : ''} @${jid.split('@')[0]}  ·  🎴 ${score.count}  ·  💰 ${formatMoney(score.value)}`
    ))
    return conn.sendMessage(m.chat, {
      text: `🏆 *TOP 10 JUGADORES*\n_Ranking por valor total · 👑 quien tiene más personajes_\n\n${lines.join('\n')}`,
      mentions: top.map(([jid]) => jid),
    }, { quoted: m })
  }

  if (action === 'topk') {
    const ranking = Object.entries(state.wallets || {})
      .map(([jid, balance]) => [normalizeJid(jid), Number(balance)])
      .filter(([jid, balance]) => jid && Number.isFinite(balance) && balance >= 0)
      .sort((first, second) => second[1] - first[1] || first[0].localeCompare(second[0]))
      .slice(0, 10)
    if (!ranking.length) return conn.reply(m.chat, `Todavía nadie tiene ${state.currency.name} en el kiosko.`, m)
    const medals = ['🥇', '🥈', '🥉']
    const lines = ranking.map(([jid, balance], index) =>
      `${medals[index] || `${index + 1}.`} @${jid.split('@')[0]} · ${state.currency.emoji} *${balance} ${state.currency.name}*`
    )
    return conn.sendMessage(m.chat, {
      text: `🏆 *TOP KIOSKO*\nMayores saldos de ${state.currency.name}:\n\n${lines.join('\n')}`,
      mentions: ranking.map(([jid]) => jid),
    }, { quoted: m })
  }

  if (action === 'gpjs') {
    const top = [...state.characters]
      .sort((a, b) => Number(b.value || 0) - Number(a.value || 0) || a.name.localeCompare(b.name, 'es'))
      .slice(0, 50)
    if (!top.length) return conn.reply(m.chat, '🎴 *TODAVÍA NO HAY PERSONAJES*', m)
    const lines = top.map((character, index) => {
      const isLockedGift = !character.owner && (character.isGift || character.mediaType === 'video')
      const label = isLockedGift ? '🔒 *Bloqueado*' : `*${formatCharacterDisplayName(state, character)}*`
      return `${index + 1}. ${label} · 💰 ${formatMoney(character.value)} · ${character.owner ? '🔒 Reclamado' : '✨ Disponible'}`
    })
    return conn.reply(m.chat, `🏆 *TOP 50 PERSONAJES POR VALOR*\n\n${lines.join('\n')}`, m, withNewsletterForwardOptions())
  }

  if (action === 'verhechizo') {
    const query = normalizeMudaeIdentity(text)
    const matches = query
      ? SPELL_CARDS.filter((spell) =>
        normalizeMudaeIdentity(spell.name).includes(query) ||
        normalizeMudaeIdentity(spell.spell).includes(query) ||
        normalizeMudaeIdentity(spell.id).includes(query)
      )
      : [SPELL_CARDS[0]]
    if (matches.length > 1) {
      return conn.reply(m.chat, `Hay varios hechizos que coinciden. Especificá uno:\n${matches.map((spell) => `• ${spell.name}`).join('\n')}\n\nHechizos: ${SPELL_CARDS.map((spell) => spell.name).join(' · ')}`, m)
    }
    const spell = matches[0]
    if (!spell) return conn.reply(m.chat, 'No encontré ese hechizo. Usá %verhechizo para ver la lista.', m)
    try {
      return await conn.sendMessage(m.chat, withNewsletterForwardContext({
        image: await getCharacterMedia(spell),
        caption: `✨ *HECHIZO TEMPORAL*\n\n✨ *${spell.name}*\n📜 *Efecto:* ${spell.effect}\n💰 *Reclamo:* ${MUDAE_CONFIG.SPELL_CLAIM_COST} ${state.currency.emoji} ${state.currency.name}\n⏳ En RW aparece por ${Math.round(getRollDuration(state) / 1000)} segundos.${query ? '' : `\n\nVista previa. Para ver otra carta: ${usedPrefix}verhechizo <nombre>.`}`,
      }), { quoted: m })
    } catch (error) {
      console.error('[MUDAE] No se pudo mostrar la carta del hechizo:', error?.stack || error)
      return conn.reply(m.chat, `No pude mostrar la imagen del hechizo *${spell.name}*.\n> ${error.message}`, m)
    }
  }

  if (action === 'verpj' || action === 'overpj') {
    const ownerView = action === 'overpj'
    if (ownerView && !(await hasOwnerAccess())) {
      return conn.reply(m.chat, 'Solo el owner del bot puede usar %overp para ver personajes especiales antes de reclamarlos.', m)
    }
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}${action} <personaje>`, m)
    const { character, matches } = findCharacter(state, query)
    if (matches.length > 1) return replyAmbiguous(conn, m, matches)
    if (!character && action === 'verpj') {
      const pending = findPendingCharacterSuggestions(state, query)
      if (pending.length > 1) return replyAmbiguous(conn, m, pending)
      if (pending.length === 1) {
        const suggestion = pending[0]
        const suggestedBy = normalizeJid(suggestion.suggestedBy)
        const suggestedName = await getDisplayName(conn, suggestedBy)
        return conn.sendMessage(m.chat, withNewsletterForwardContext({
          image: await getCharacterMedia(suggestion),
          caption: `PERSONAJE PENDIENTE DE APROBACION\n\n*${suggestion.name}*\nAlbum: ${suggestion.album}\nSugerido por: @${suggestedBy.split('@')[0]} (${suggestedName})\n\nTodavia no esta agregado al catalogo ni puede salir en tiradas o reclamarse.`,
          mentions: suggestedBy ? [suggestedBy] : [],
        }), { quoted: m })
      }
    }
    if (!character) return conn.reply(m.chat, 'No encontre ese personaje en este grupo.', m)
    const owner = character.owner && await resolveCharacterOwner(conn, state, groupMetadata, character.owner)
    const ownerLabel = owner?.mentionJid ? `@${owner.phoneNumber}` : owner?.label || 'Disponible'
    const info = buildCharacterInfo(character, state, ownerLabel)
    const mentions = owner?.mentionJid ? [owner.mentionJid] : []
    const isGift = character.isGift || character.mediaType === 'video'
    if (isGift && !character.owner && !ownerView) {
      return conn.reply(m.chat, `🎁 *PERSONAJE ESPECIAL*\n\n🎴 *${formatCharacterDisplayName(state, character)}*\n📚 *Álbum:* ${character.album}\n💰 *Valor:* ${formatMoney(character.value)}\n🔒 Su GIF está oculto hasta que alguien lo reclame.`, m, withNewsletterForwardOptions())
    }
    if (isGift) {
      return conn.sendMessage(m.chat, withNewsletterForwardContext({
        video: await getCharacterMedia(character),
        mimetype: 'video/mp4',
        gifPlayback: true,
        caption: info,
        mentions,
      }), { quoted: m })
    }
    const sent = await conn.sendMessage(m.chat, withNewsletterForwardContext({
      image: await getCharacterMedia(character),
      caption: info,
      mentions,
    }), { quoted: m })
    return sent
  }

  if (action === 'infopj') {
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}infopj <personaje>`, m)
    const { character, matches } = findCharacter(state, query)
    if (matches.length > 1) return replyAmbiguous(conn, m, matches)
    if (!character) {
      const pending = findPendingCharacterSuggestions(state, query)
      if (pending.length > 1) return replyAmbiguous(conn, m, pending)
      if (pending.length === 1) {
        const suggestion = pending[0]
        const suggestedBy = normalizeJid(suggestion.suggestedBy)
        const suggestedByPhone = suggestedBy
          ? await formatPhoneLabel(conn, m.chat, suggestedBy)
          : `+${getPhoneNumber(DEFAULT_CHARACTER_CREATOR)}`
        const suggestedAt = Number(suggestion.suggestedAt || 0)
        return conn.sendMessage(m.chat, {
          text: `🕓 *PERSONAJE PENDIENTE*\n\n🎴 *${suggestion.name}*\n📚 Álbum: ${suggestion.album}\n💰 Valor sugerido: ${formatMoney(suggestion.value)}\n🖼️ Medio: ${suggestion.mediaType === 'video' || suggestion.isGift ? 'GIF especial' : 'imagen'}\n✍️ Sugerido por: ${suggestedByPhone}\n📅 Fecha de sugerencia: ${suggestedAt ? new Date(suggestedAt).toLocaleString('es-AR') : 'No registrada'}\nEstado: esperando aprobación.`,
        }, { quoted: m })
      }
      return conn.reply(m.chat, 'No encontré ese personaje en este grupo ni entre las sugerencias pendientes.', m)
    }

    const addedBy = normalizeJid(character.addedBy) || DEFAULT_CHARACTER_CREATOR
    const addedAt = Number(character.addedAt || character.createdAt || 0)
    const imageAddedBy = normalizeJid(character.imageAddedBy)
    const claimedBy = normalizeJid(character.owner)
    const addedByPhone = await formatPhoneLabel(conn, m.chat, addedBy)
    const imageAddedByPhone = imageAddedBy ? await formatPhoneLabel(conn, m.chat, imageAddedBy) : ''
    const owner = claimedBy && await resolveCharacterOwner(conn, state, groupMetadata, claimedBy)
    const ownerLabel = owner?.mentionJid ? `@${owner.phoneNumber}` : owner?.label || 'Usuario'
    const mediaType = character.mediaType === 'video' || character.isGift ? 'GIF especial' : 'imagen'
    const mascot = getCharacterMascot(state, character)
    const lines = [
      `🎴 *${character.name}*`,
      `📚 Álbum: ${character.album}`,
      `💰 Valor: ${formatMoney(character.value)}`,
      mascot ? `🐾 Mascota de ${ownerLabel}` : `🔐 Estado: ${claimedBy ? `reclamado por ${ownerLabel}` : 'disponible'}`,
      `🖼️ Medio: ${mediaType}`,
      `✍️ Agregado por: ${addedByPhone}`,
      `📅 Fecha de alta: ${addedAt ? new Date(addedAt).toLocaleString('es-AR') : 'No registrada'}`,
    ]
    lines[0] = lines[0].replace(character.name, formatCharacterDisplayName(state, character))
    if (imageAddedBy) lines.splice(6, 0, 'Imagen agregada por: ' + imageAddedByPhone)
    return conn.sendMessage(m.chat, withNewsletterForwardContext({
      text: `ℹ️ *FICHA DEL PERSONAJE*\n\n${lines.join('\n')}`,
      mentions: owner?.mentionJid ? [owner.mentionJid] : [],
    }), { quoted: m })
  }

  if (action === 'votarpj') {
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}votarpj <nombre>`, m)
    if (!actor) return conn.reply(m.chat, 'No pude identificar tu usuario para registrar el voto.', m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const { character, matches } = findCharacter(current, query)
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      if (!character) return conn.reply(m.chat, 'No encontré ese personaje en este grupo.', m)
      const now = Date.now()
      const availableAt = Number(current.voteCooldowns?.[actor] || 0)
      const guessVoteCredits = current.guessVoteCredits && typeof current.guessVoteCredits === 'object' ? current.guessVoteCredits : (current.guessVoteCredits = {})
      const hasGuessVoteCredit = Number(guessVoteCredits[actor] || 0) > 0
      if (availableAt > now && current.pendingVotes[actor] && !hasGuessVoteCredit) {
        return conn.reply(m.chat, `Ya tenés un voto pendiente. Usá *${usedPrefix}rw* para tirar antes de volver a votar.`, m)
      }
      if (availableAt > now && !hasGuessVoteCredit) {
        const remainingHours = Math.ceil((availableAt - now) / (60 * 60 * 1000))
        return conn.reply(m.chat, `⏳ Ya votaste en las últimas 24 horas. Podés volver a votar en aproximadamente ${remainingHours} h.`, m)
      }
      if (hasGuessVoteCredit) {
        guessVoteCredits[actor] -= 1
        if (guessVoteCredits[actor] <= 0) delete guessVoteCredits[actor]
      }
      delete current.pendingVotes[actor]
      const increment = character.owner
        ? MUDAE_CONFIG.CLAIMED_VOTE_VALUE_INCREMENT
        : MUDAE_CONFIG.VOTE_VALUE_INCREMENT
      const updatedCharacter = await updateCatalogCharacterValue(current, character.id, increment)
      current.voteCooldowns[actor] = now + MUDAE_CONFIG.VOTE_COOLDOWN
      current.pendingVotes[actor] = true
      await saveState(current)
      return conn.reply(m.chat, `🗳️ *VOTO REGISTRADO*\n🎴 *${updatedCharacter.name}* ahora vale *${formatMoney(updatedCharacter.value)}* (+${formatMoney(increment)}${updatedCharacter.owner ? ', ya reclamado' : ''}).\nPodés tirar con *%rw* durante las próximas 24 horas y votar de nuevo después.`, m)
    })
  }

  if (action === 'wish') {
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}wish <personaje>`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const { character, matches } = findCharacter(current, query)
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      if (!character) return conn.reply(m.chat, 'No encontré ese personaje en este grupo.', m)
      if (dragonBallIdSet.has(character.id)) {
        return conn.reply(m.chat, `Las esferas del dragón no se pueden agregar a la wishlist.\n${dragonBallSaleInstructions(usedPrefix)}`, m)
      }
      const user = current.users[actor] || (current.users[actor] = { wishlist: [] })
      user.wishlist = Array.isArray(user.wishlist) ? user.wishlist : []
      if (user.wishlist.includes(character.id)) return conn.reply(m.chat, `✨ *${character.name}* ya está en tu wishlist.`, m)
      const wishlistLimit = Math.min(MUDAE_CONFIG.WISHLIST_MAX, Math.max(MUDAE_CONFIG.WISHLIST_LIMIT, Number(user.wishlistLimit || MUDAE_CONFIG.WISHLIST_LIMIT)))
      if (user.wishlist.length >= wishlistLimit) {
        return conn.reply(m.chat, `Tu wishlist está llena (${wishlistLimit}). Ampliá lugares en %kiosko o quitá uno con %wishremove.`, m)
      }
      user.wishlist.push(character.id)
      await saveState(current)
      return conn.reply(m.chat, `💖 *AGREGADO A TU WISHLIST*\n🎴 *${character.name}* — ${character.album}`, m)
    })
  }

  if (action === 'wishremove') {
    const query = String(text || '').trim()
    if (!query) return conn.reply(m.chat, `Uso: ${usedPrefix}wishremove <nombre>`, m)
    return withGroupLock(m.chat, async () => {
      const current = await loadState(m.chat)
      const user = current.users[actor]
      if (!Array.isArray(user?.wishlist) || !user.wishlist.length) {
        return conn.reply(m.chat, '💖 Tu wishlist está vacía.', m)
      }
      const { character, matches } = findCharacter(current, query)
      if (matches.length > 1) return replyAmbiguous(conn, m, matches)
      if (!character) return conn.reply(m.chat, 'No encontré ese personaje en este grupo.', m)
      if (!user.wishlist.includes(character.id)) {
        return conn.reply(m.chat, `*${character.name}* no está en tu wishlist.`, m)
      }
      user.wishlist = user.wishlist.filter((id) => id !== character.id)
      await saveState(current)
      return conn.reply(m.chat, `💔 *DESEADO ELIMINADO*\n🎴 *${character.name}* ya no está en tu wishlist.`, m)
    })
  }

  if (action === 'wishlist') {
    const user = state.users[actor]
    const wishlist = (user?.wishlist || []).map((id) => state.characters.find((character) => character.id === id)).filter(Boolean)
    if (!wishlist.length) return conn.reply(m.chat, '💖 *TU WISHLIST ESTÁ VACÍA*\nUsá %wish <personaje> para agregar uno.', m)
    const lines = wishlist.map((character, index) =>
      `${index + 1}. *${formatCharacterDisplayName(state, character)}* — ${character.album}${character.owner ? ' · 🔒 Reclamado' : ' · ✨ Disponible'}`
    )
    return sendLongText(conn, m.chat, `✨ *TU WISHLIST*\n\n${lines.join('\n')}`, m)
  }
}

handler.all = async function (m) {
  if (isGroupJid(m?.chat)) {
    registerReactionListener(this)
    await processGuessGameMessage(this, m)
  }
}

handler.init = (conn) => {
  registerReactionListener(conn)
  void restorePlayerInactivityTimers(conn)
}
handler.processReaction = processReaction
handler.hasQuotedImage = hasQuotedMudaeImage
handler.hasQuotedGif = hasQuotedMudaeGif
handler.help = [
  'onmudae', 'offmudae', 'mudae jugadores [página] (admin)', 'mudae fecha <texto> (admin)', 'edit tiempo impg + bajar/subir (admin)', 'edit mudae reinicio + <texto> (admin)', 'edit mudae inactividad + HH:MM (admin)', 'borrarjugador @usuario|número|ID (owner)',
  'menumudae', 'adivinarpj (responde a la imagen para adivinar)', 'adivinarpj terminar', 'addalbum <nombre>', 'addpj <álbum> + <nombre> (con imagen o respondiendo; 15 s por usuario; si se acepta, suma 1 RW de aporte hasta un maximo de 10 guardados)', 'buscarpjs <serie> (hasta 100 personajes; si hay varias series, elegir con + número)', 'ingresarpjs <álbum> + <cantidad> (owner; responde a la lista de buscarpjs; confirma álbum nuevo con ❤️)', 'nuevoalbum [nombre] (owner; responde al resultado de buscarpjs)', 'pjsimg [página] / pjsimg + <álbum> [página]', 'imgpj [nombre sin imagen] / imgp [nombre sin imagen] (al azar si se omite; 1,5 min tras agregar imagen)', 'addimg <nombre> (cada 3 imagenes agregadas suma 1 RW de aporte hasta un maximo de 10)',
  'sugpj (owner)', 'aprobarpj <nombre> (owner; alias: aceptarpj)', 'denegarpj <nombre> (owner)',
  'sugalb (owner)', 'aprobaralb <nombre> (owner)', 'denegaralb <nombre> (owner)',
  'editpj <álbum actual> + <nombre actual> + <álbum nuevo> + <nombre nuevo>',
  'editimgpj <álbum> + <nombre> (alias: editimpj; responde a una imagen nueva; owner)',
  'delpj <álbum> + <nombre>', 'editalbum <nombre actual> + <nombre nuevo> (admin)', 'delalbum <nombre>',
  'rw', 'cajam (requiere 50 monedas; una vez cada 4 h)', 'muterw / unmuterw (oculta/reactiva menciones de tus reclamos)', 'cd', 'liberarpj <nombre> (alias: quitarpj)', 'regalarpj <nombre> @usuario (no acepta esferas del dragón)',
  'cambiarpj / cambiarp <tu pj> + <pj ajeno> / <cantidad> + <pj ajeno> / <tu pj> + <cantidad> + @usuario (las esferas solo por moneda, mínimo 676)', 'acambio', 'excluiralb', 'suertepj <nombre>',
  'apostarpj <tu pj> + @persona: <pj1>, <pj2> / aceptar / iniciar / numero <n> / cancelar',
  'info mudae', 'infomudae', 'infopj <personaje>', 'topk', 'probabilidad hechizo [nombre] + subir|bajar / gift [nombre] + subir|bajar / esfera + subir|bajar (owner)', 'penelizar @usuario + razón / delpena @usuario (owner)',
  'juntaresf @persona (vota con una esfera; el umbral baja según las que ya tiene)',
  'shenlong libertad <personaje> / admirar <nombre exacto> / riqueza [@usuarios] / bendicion [@usuario] (usa las 7 esferas de Mudae)', 'addimgdragon <1-7> (owner; responde a una imagen)', 'addimgshen (owner; responde a una imagen)',
  'personajes [página] [@usuario|número|ID]', 'pjs / inv [página] [@usuario|número|ID]', 'verlibres [página]', 'albumesp [página] / albumesp asc|desc [página]', 'ainfo <álbum> [página]', 'ainfo2 <álbum> [página] (agrega carrusel con hasta 10 imágenes de mayor valor del álbum y muestra su dueño)', 'pjsimg [página] / pjsimg + <álbum> [página]', 'imgpj [nombre sin imagen] / imgp [nombre sin imagen] (al azar si se omite)', 'addimg <nombre> (responde a una imagen)', 'topp / toppj [+ <álbum>]', 'gpjs', 'verpj <personaje>', 'pjs2 [página] [@usuario|número|ID] (agrega carrusel con los 10 de mayor valor de la colección)', 'verhechizo <hechizo>', 'overpj <personaje>', 'votarpj <personaje>',
  'list mudae hechizos', 'lastimarp <personaje>', 'sanarp <personaje>', 'excluiralb <album> (76 monedas; hasta 3 albumes, acumula tiempo)', 'mascotap <personaje> + <emoji> (1000 la primera; cada mascota adicional suma 500)', 'alimentarp <mascota> (200 monedas; protege solo esa mascota por 3 días)', 'bm (alias: banm / bankm / bancom; saldo y apuestas)', 'robarclaim @persona', 'robarvalor <origen> + <personaje tuyo>', 'imanalb <album>', 'robarmoneda @persona', 'embrujar @persona',
  'wish <personaje> (no se pueden agregar esferas del dragón)', 'wishr <personaje> (alias: wishremove)', 'wishl (alias: wishlist)', 'wishremove <personaje>', 'wishlist', 'kiosko', 'bm', 'banm', 'bankm', 'bancom', 'alimentarp', 'comprarrw [simple|permanente]', 'comprarrwsimple', 'comprarclaim', 'comprarwish',
  'venderpj / venderp <personaje> + <precio> (esferas: mínimo 676 monedas)', 'comprarpj <personaje>', 'rventapj <personaje>', 'omoverpj <álbum> + <personaje> [@persona] (owner principal)',
]
handler.tags = ['mudae']
handler.command = [
  'onmudae', 'offmudae', 'menumudae', 'mudae', 'edit', 'borrarjugador', 'adivinarpj', 'addalbum', 'addpj', 'buscarpjs', 'ingresarpjs', 'nuevoalbum', 'sugpj', 'aprobarpj', 'aceptarpj', 'denegarpj', 'sugalb', 'aprobaralb', 'denegaralb', 'denegarb', 'editpj', 'editimgpj', 'editimpj', 'delpj',
  'addchar', 'editchar', 'delchar', 'editalbum', 'delalbum',
  'apostarpj', 'rw', 'shenlong', 'juntaresf', 'addimgdragon', 'addimgshen', 'cajam', 'muterw', 'unmuterw', 'cd', 'quitarpj', 'liberarpj', 'regalarpj', 'cambiarpj', 'aceptarcambio', 'acambio', 'excluiralb', 'suertepj',
  'info', 'infomudae', 'infopj',
  'personajes', 'pjs', 'inv', 'verlibres', 'albumespj', 'ainfo', 'pjsimg', 'imgpj', 'imgp', 'addimg', 'toppj', 'topk', 'gpjs', 'verpj', 'verhechizo', 'overpj', 'votarpj',
  'wish', 'wishr', 'wishremove', 'wishl', 'wishlist', 'kiosko', 'bm', 'banm', 'bankm', 'bancom', 'alimentarp', 'comprarrw', 'comprarrwsimple', 'comprarclaim', 'comprarwish', 'venderpj', 'comprarpj', 'rventapj',
  'list', 'lastimarpj', 'sanarpj', 'mascotap', 'robarclaim', 'robarvalor', 'imanalb', 'robarmoneda', 'embrujar', 'probabilidad', 'penelizar', 'delpena', 'omoverpj',
]
handler.command.push(
  ...handler.command.filter((name) => name.endsWith('pj')).map((name) => name.slice(0, -1)),
  'tradepj', 'vp', 'pjs2', 'ainfo2',
)
handler.group = true
handler.getEnabledState = async (groupId) => Boolean((await loadState(groupId)).enabled)

export default handler
