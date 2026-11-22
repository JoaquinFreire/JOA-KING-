import { readFile } from 'fs/promises'
import { join } from 'path'

export const dragonBallIds = Array.from({ length: 7 }, (_, index) => `dragon-ball-${index + 1}`)

export const getDragonBallImagePath = (id) => {
  const match = String(id || '').match(/^dragon-ball-([1-7])$/)
  if (!match) return null
  return join(process.cwd(), 'img', `dragon-ball-${match[1]}.img`)
}

export const captureDragonBallClaim = (m, startedAt) => {
  const data = global.db?.data
  const botJid = String(m?.conn?.user?.jid || m?.conn?.user?.id || m?.conn?.jid || global.conn?.user?.jid || '').trim()
  const databaseKey = botJid ? `${botJid}::${m.chat}` : m.chat
  const chat = data?.chats?.[databaseKey] || data?.chats?.[m.chat]
  const id = String(chat?.lastRolledCharacter?.id || chat?.lastRolledId || '')
  if (!dragonBallIds.includes(id)) return false

  const character = data?.characters?.[id]
  const user = data?.gacha?.[m.sender]
  if (
    character?.user !== m.sender ||
    !Array.isArray(user?.characters) ||
    !user.characters.includes(id) ||
    typeof character.claimedAt !== 'number' ||
    character.claimedAt < startedAt
  ) return false

  if (!character.dragonBallClaimedBy) character.dragonBallClaimedBy = m.sender
  return true
}

export const findCatalogCharacter = async (input) => {
  const catalog = JSON.parse(await readFile('./lib/characters.json', 'utf8'))
  const normalized = String(input).trim().toLocaleLowerCase()
  const characters = Object.values(catalog).flatMap((series) =>
    Array.isArray(series?.characters) ? series.characters : []
  )

  return characters.find((character) =>
    String(character.id).toLocaleLowerCase() === normalized ||
    String(character.name).trim().toLocaleLowerCase() === normalized
  )
}

export const getDragonBallContributors = (data) => new Set(
  dragonBallIds
    .map((id) => data.characters?.[id]?.dragonBallClaimedBy)
    .filter((jid) => typeof jid === 'string' && jid)
)

export const removeCharacterFromCollections = (data, id) => {
  for (const user of Object.values(data.users || {})) {
    if (Array.isArray(user?.characters)) {
      user.characters = user.characters.filter((characterId) => characterId !== id)
    }
    if (user?.favorite === id) delete user.favorite
  }

  for (const user of Object.values(data.gacha || {})) {
    if (Array.isArray(user?.characters)) {
      user.characters = user.characters.filter((characterId) => characterId !== id)
    }
    if (user?.favorite === id) delete user.favorite
  }
}

export const clearDragonBalls = (data) => {
  for (const id of dragonBallIds) {
    const character = data.characters?.[id]
    if (character) {
      delete character.user
      delete character.claimedAt
      delete character.reservedBy
      delete character.reservedUntil
      delete character.expiresAt
      delete character.dragonBallClaimedBy
    }
    removeCharacterFromCollections(data, id)
  }
}

export const readShenlongImage = async () => {
  try {
    return await readFile(join(process.cwd(), 'img', 'shenlong.img'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return null
  }
}
