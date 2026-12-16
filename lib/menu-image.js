import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'

const getSocketId = (conn) => String(conn?.user?.jid || conn?.user?.id || '').trim()

const getImagePath = (conn) => {
  const socketId = getSocketId(conn)
  if (!socketId) return ''
  const fileName = `${createHash('sha256').update(socketId).digest('hex')}.jpg`
  return path.resolve('data', 'menu-images', fileName)
}

export async function saveMenuImage(conn, input) {
  const socketId = getSocketId(conn)
  const imagePath = getImagePath(conn)
  if (!socketId || !imagePath) throw new Error('No pude identificar este socket.')
  if (!Buffer.isBuffer(input) || !input.length) throw new Error('No recibí una imagen válida.')

  const image = await sharp(input, { failOn: 'error' })
    .rotate()
    .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toBuffer()
  await fs.mkdir(path.dirname(imagePath), { recursive: true })
  const tempPath = `${imagePath}.${process.pid}.tmp`
  try {
    await fs.writeFile(tempPath, image)
    await fs.rename(tempPath, imagePath)
    const settings = global.db.data.settings ||= {}
    const socketSettings = settings[socketId] ||= {}
    socketSettings.mimg = true
    await global.db.write()
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => {})
    throw error
  }
  return imagePath
}

export async function clearMenuImage(conn) {
  const socketId = getSocketId(conn)
  const imagePath = getImagePath(conn)
  if (!socketId) throw new Error('No pude identificar este socket.')
  const settings = global.db.data.settings ||= {}
  const socketSettings = settings[socketId] ||= {}
  socketSettings.mimg = false
  await global.db.write()
  if (imagePath) await fs.rm(imagePath, { force: true })
}

export async function getMenuImage(conn) {
  const socketId = getSocketId(conn)
  if (!socketId || global.db?.data?.settings?.[socketId]?.mimg !== true) return null
  try { return await fs.readFile(getImagePath(conn)) }
  catch { return null }
}

export async function sendMenuMessage(conn, chat, text, {
  quoted,
  mentions,
  contextInfo,
  options = {},
} = {}) {
  const { contextInfo: optionContextInfo, ...sendOptions } = options
  const messageContextInfo = contextInfo || optionContextInfo
  const menuText = String(text || '')
  const payload = { text: menuText }
  if (Array.isArray(mentions) && mentions.length) payload.mentions = mentions
  if (messageContextInfo) payload.contextInfo = messageContextInfo

  const image = await getMenuImage(conn)
  if (image) {
    const messageOptions = { ...sendOptions, ...(quoted ? { quoted } : {}) }
    if (menuText.length > 900) {
      await conn.sendMessage(chat, {
        image,
        mimetype: 'image/jpeg',
        caption: '✦ Menú de este socket',
        ...(messageContextInfo ? { contextInfo: messageContextInfo } : {}),
      }, messageOptions)
      return conn.sendMessage(chat, payload, messageOptions)
    }
    delete payload.text
    payload.image = image
    payload.caption = String(text || '')
    payload.mimetype = 'image/jpeg'
    if (messageContextInfo) payload.contextInfo = messageContextInfo
  }
  return conn.sendMessage(chat, payload, { ...sendOptions, ...(quoted ? { quoted } : {}) })
}
