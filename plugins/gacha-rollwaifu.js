import { promises as fs } from 'fs'
import nodeFetch from 'node-fetch'
import { getDragonBallImagePath } from '../lib/dragon-balls.js'

const charactersFilePath = './lib/characters.json'

const loadCharacters = async () => {
  const raw = await fs.readFile(charactersFilePath, 'utf-8')
  return JSON.parse(raw)
}

const flattenCharacters = (catalog) =>
  Object.values(catalog).flatMap((series) => Array.isArray(series?.characters) ? series.characters : [])

const getSeriesNameByCharacter = (catalog, characterId) =>
  Object.entries(catalog).find(([, series]) =>
    Array.isArray(series?.characters) &&
    series.characters.some((character) => String(character.id) === String(characterId))
  )?.[1]?.name || 'Desconocido'

const formatTag = (tag) =>
  String(tag || '').trim().toLowerCase().replace(/\s+/g, '_')

const searchCharacterImage = async (tag) => {
  const formattedTag = formatTag(tag)
  const urls = [
    `https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&tags=${encodeURIComponent(formattedTag)}`,
    `https://danbooru.donmai.us/posts.json?tags=${encodeURIComponent(formattedTag)}`,
    `${global.APIs?.delirius?.url || ''}/search/gelbooru?query=${encodeURIComponent(formattedTag)}`,
  ].filter((url) => url)

  for (const url of urls) {
    try {
      const response = await nodeFetch(url, {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      })
      const contentType = response.headers.get('content-type') || ''
      if (!response.ok || !contentType.includes('application/json')) continue
      const payload = await response.json()
      const posts = Array.isArray(payload)
        ? payload
        : payload?.post || payload?.posts || payload?.data || []
      const found = posts
        .map((post) =>
          post?.file_url ||
          post?.large_file_url ||
          post?.url ||
          post?.media_asset?.variants?.[0]?.url
        )
        .filter((value) => typeof value === 'string' && /\.(jpe?g|png|webp)$/i.test(value))
      if (found.length) return found
    } catch {}
  }
  return []
}

const getBotChat = (conn, chatId) => {
  const chats = global.db?.data?.chats || {}
  const botJid = String(conn?.user?.jid || conn?.user?.id || conn?.jid || global.conn?.user?.jid || '').trim()
  const databaseKey = botJid ? `${botJid}::${chatId}` : chatId
  return chats[databaseKey] || chats[chatId] || {}
}

const handler = async (m, { conn, usedPrefix, command }) => {
  const chat = getBotChat(conn, m.chat)
  if (!chat.gacha && m.isGroup) {
    return m.reply(`ꕥ Los comandos de Gacha están desactivados en este grupo.\n\nUn administrador puede activarlos con:\n» *${usedPrefix}gacha on*`)
  }

  const user = global.db.data.users[m.sender]
  const now = Date.now()
  const cooldown = 15 * 60 * 1000
  if (user.lastRoll && now < user.lastRoll) {
    const seconds = Math.ceil((user.lastRoll - now) / 1000)
    const minutes = Math.floor(seconds / 60)
    const remainingSeconds = seconds % 60
    let wait = ''
    if (minutes > 0) wait += `${minutes} minuto${minutes !== 1 ? 's' : ''} `
    if (remainingSeconds > 0 || wait === '') wait += `${remainingSeconds} segundo${remainingSeconds !== 1 ? 's' : ''}`
    return m.reply(`ꕥ Debes esperar *${wait.trim()}* para usar *${usedPrefix}${command}*`)
  }

  try {
    const catalog = await loadCharacters()
    const characters = flattenCharacters(catalog)
    const selected = characters[Math.floor(Math.random() * characters.length)]
    const characterId = String(selected.id)
    const seriesName = getSeriesNameByCharacter(catalog, characterId)
    let image
    const localDragonBall = getDragonBallImagePath(characterId)

    if (localDragonBall) {
      try {
        await fs.access(localDragonBall)
        image = localDragonBall
      } catch {}
    }
    if (!image) {
      const tag = selected.tags?.[0] || ''
      const images = await searchCharacterImage(tag)
      image = images[Math.floor(Math.random() * images.length)]
    }
    if (!image) {
      return m.reply(`ꕥ No se encontró imágenes para el personaje *${selected.name}*.`)
    }

    global.db.data.characters ||= {}
    global.db.data.characters[characterId] ||= {}
    const character = global.db.data.characters[characterId]
    const preserved = global.db.data.characters[characterId] || {}
    character.name = preserved.name || selected.name
    character.value = typeof preserved.value === 'number' ? preserved.value : Number(selected.value || 100)
    character.votes = Number(preserved.votes || 0)
    character.reservedBy = m.sender
    character.reservedUntil = now + 20 * 1000
    character.expiresAt = now + 60 * 1000

    let ownerName = 'desconocido'
    if (typeof character.user === 'string' && character.user.trim()) {
      ownerName = global.db.data.users[character.user]?.name
      if (!ownerName) {
        try {
          ownerName = await conn.getName(character.user)
        } catch {}
      }
      if (typeof ownerName !== 'string' || !ownerName.trim()) ownerName = character.user.split('@')[0]
    }

    const status = character.user ? `Reclamado por *${ownerName}*` : 'Libre'
    const caption =
      `❀ Nombre » *${character.name}*\n` +
      `⚥ Género » *${selected.gender || 'Desconocido'}*\n` +
      `✰ Valor » *${character.value.toLocaleString()}*\n` +
      `♡ Estado » *${status}*\n` +
      `❖ Álbum » *${seriesName}*`

    const sent = await conn.sendFile(m.chat, image, `${character.name}.jpg`, caption, m)
    const botJid = String(conn?.user?.jid || conn?.user?.id || conn?.jid || global.conn?.user?.jid || '').trim()
    const databaseKey = botJid ? `${botJid}::${m.chat}` : m.chat
    if (!global.db.data.chats[databaseKey]) {
      global.db.data.chats[databaseKey] = databaseKey !== m.chat && global.db.data.chats[m.chat]
        ? global.db.data.chats[m.chat]
        : {}
    }
    Object.assign(global.db.data.chats[databaseKey], {
      lastRolledId: characterId,
      lastRolledMsgId: sent?.key?.id || null,
      lastRolledCharacter: { id: characterId, name: character.name, media: image },
    })
    user.lastRoll = now + cooldown
  } catch (error) {
    await conn.reply(m.chat, `⚠︎ Se produjo un problema.\n> Usa *${usedPrefix}${command}* de nuevo.\n\n${error.message}`, m)
  }
}

handler.help = ['rollwaifu', 'rw']
handler.tags = ['gacha']
handler.command = ['rollwaifu', 'rw']
handler.group = true

export default handler
