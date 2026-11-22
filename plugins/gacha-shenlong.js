import { mkdir, writeFile } from 'fs/promises'
import { join } from 'path'
import {
  clearDragonBalls,
  dragonBallIds,
  findCatalogCharacter,
  getDragonBallContributors,
  removeCharacterFromCollections,
  readShenlongImage
} from '../lib/dragon-balls.js'

const imageExtensionFromMime = (mime) => ({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp'
})[mime]

const parseDragonBallNumber = (value) => {
  const match = String(value || '').match(/\b([1-7])\b/)
  return match ? Number(match[1]) : null
}

const getName = async (conn, jid) => {
  const savedName = global.db.data.users?.[jid]?.name
  if (typeof savedName === 'string' && savedName.trim()) return savedName.trim()
  try {
    const name = await conn.getName(jid)
    if (typeof name === 'string' && name.trim()) return name.trim()
  } catch (error) {
    console.warn(`[SHENLONG] No se pudo obtener el nombre de ${jid}:`, error?.message || error)
  }
  return jid.split('@')[0]
}

const handler = async (m, { conn, args, command, usedPrefix, isOwner, isROwner }) => {
  if (command === 'addimgdragon') {
    if (!isOwner && !isROwner) {
      return conn.reply(m.chat, 'Solo el owner puede cambiar las imágenes de las esferas del dragón.', m)
    }
    const dragonBallNumber = parseDragonBallNumber(args.join(' '))
    if (!dragonBallNumber) {
      return conn.reply(m.chat, `Indica la estrella del 1 al 7.\n> Ejemplo: ${usedPrefix}addimgdragon 1`, m)
    }
    const quoted = m.quoted || m
    const mime = (quoted.msg || quoted).mimetype || ''
    const extension = imageExtensionFromMime(mime)
    if (!extension) {
      return conn.reply(m.chat, `Responde a una imagen PNG, JPG o WEBP con ${usedPrefix}addimgdragon ${dragonBallNumber}.`, m)
    }

    try {
      const buffer = await quoted.download()
      const imagePath = join(process.cwd(), 'img', `dragon-ball-${dragonBallNumber}.${extension}`)
      await mkdir(join(process.cwd(), 'img'), { recursive: true })
      await writeFile(imagePath, buffer)
      await writeFile(join(process.cwd(), 'img', `dragon-ball-${dragonBallNumber}.img`), buffer)
      return conn.reply(m.chat, `🐉 Imagen de la esfera de ${dragonBallNumber} estrella${dragonBallNumber === 1 ? '' : 's'} guardada.`, m)
    } catch (error) {
      console.error('[SHENLONG] No se pudo guardar la imagen de la esfera:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo guardar la imagen de la esfera.\n> ${error.message}`, m)
    }
  }

  if (command === 'addimgshen') {
    if (!isOwner && !isROwner) {
      return conn.reply(m.chat, 'Solo el owner puede cambiar la imagen de Shenlong.', m)
    }
    const quoted = m.quoted || m
    const mime = (quoted.msg || quoted).mimetype || ''
    const extension = imageExtensionFromMime(mime)
    if (!extension) {
      return conn.reply(m.chat, `Responde a una imagen PNG, JPG o WEBP con ${usedPrefix}addimgshen.`, m)
    }

    try {
      const buffer = await quoted.download()
      const imagePath = join(process.cwd(), 'img', 'shenlong.img')
      await mkdir(join(process.cwd(), 'img'), { recursive: true })
      await writeFile(imagePath, buffer)
      return conn.reply(m.chat, '🐉 Imagen de Shenlong guardada. Se usará en la próxima invocación.', m)
    } catch (error) {
      console.error('[SHENLONG] No se pudo guardar la imagen:', error?.stack || error)
      return conn.reply(m.chat, `No se pudo guardar la imagen de Shenlong.\n> ${error.message}`, m)
    }
  }

  if (String(args[0] || '').toLowerCase() !== 'libertad') {
    return conn.reply(m.chat, `Usa *${usedPrefix}shenlong libertad <personaje>* para pedir un deseo.`, m)
  }

  const targetName = args.slice(1).join(' ').replace(/^\+\s*/, '').trim()
  if (!targetName) {
    return conn.reply(m.chat, `Indica el personaje que quieres liberar.\n> Ejemplo: *${usedPrefix}shenlong libertad Nombre del personaje*`, m)
  }

  try {
    const data = global.db.data
    const collector = data.gacha?.[m.sender]
    const missingBalls = dragonBallIds.filter((id) =>
      data.characters?.[id]?.user !== m.sender ||
      !Array.isArray(collector?.characters) ||
      !collector.characters.includes(id)
    )
    if (missingBalls.length) {
      return conn.reply(m.chat, `🐉 Shenlong aún no puede ser invocado: te faltan *${missingBalls.length}* de las 7 esferas.`, m)
    }

    const target = await findCatalogCharacter(targetName)
    if (!target) return conn.reply(m.chat, `No encontré el personaje *${targetName}* en el álbum.`, m)
    const characterId = String(target.id)
    if (dragonBallIds.includes(characterId)) {
      return conn.reply(m.chat, 'Las esferas del dragón no pueden liberarse como deseo.', m)
    }

    const character = data.characters?.[characterId]
    if (!character?.user) {
      return conn.reply(m.chat, `*${character.name || target.name}* ya está libre; elige un personaje que tenga dueño.`, m)
    }

    const contributors = getDragonBallContributors(data)
    if (contributors.has(character.user)) {
      const helperName = await getName(conn, character.user)
      return conn.reply(
        m.chat,
        `🐉 Shenlong escucha tu deseo, pero no puede liberar a *${character.name || target.name}*.\n\n*${helperName}* ayudó a reunir las esferas del dragón. Elige un personaje de alguien que no haya colaborado.`,
        m
      )
    }

    const releasedName = character.name || target.name
    const releasedOwner = character.user
    const ownerName = await getName(conn, releasedOwner)
    const image = await readShenlongImage()

    const stillHasAllBalls = dragonBallIds.every((id) =>
      data.characters?.[id]?.user === m.sender &&
      Array.isArray(data.gacha?.[m.sender]?.characters) &&
      data.gacha[m.sender].characters.includes(id)
    )
    if (!stillHasAllBalls) {
      return conn.reply(m.chat, '🐉 Las esferas cambiaron de dueño mientras Shenlong atendía el deseo. Vuelve a reunirlas e inténtalo otra vez.', m)
    }
    if (character.user !== releasedOwner) {
      return conn.reply(m.chat, 'El dueño de ese personaje cambió mientras Shenlong atendía el deseo. Inténtalo otra vez.', m)
    }
    if (getDragonBallContributors(data).has(releasedOwner)) {
      const helperName = await getName(conn, releasedOwner)
      return conn.reply(
        m.chat,
        `🐉 Shenlong no puede liberar a *${releasedName}*: *${helperName}* ayudó a reunir las esferas. Elige otro personaje.`,
        m
      )
    }

    delete character.user
    delete character.claimedAt
    delete character.reservedBy
    delete character.reservedUntil
    delete character.expiresAt
    removeCharacterFromCollections(data, characterId)
    clearDragonBalls(data)
    await global.db.write()

    const caption = `🐉✨ ¡El deseo ha sido concedido! ✨🐉\n\n*${releasedName}* ha sido liberado del harem de *${ownerName}* y ahora podrá ser reclamado por cualquiera cuando vuelva a aparecer.\n\nLas siete esferas del dragón se han dispersado y podrán encontrarse de nuevo.`
    if (image) {
      try {
        await conn.sendMessage(m.chat, { image, caption }, { quoted: m })
        return
      } catch (error) {
        console.error('[SHENLONG] No se pudo enviar la imagen de presentación:', error?.stack || error)
        return conn.reply(m.chat, `${caption}\n\n> No pude enviar la imagen de Shenlong, pero el deseo sí fue concedido.`, m)
      }
    }
    return conn.reply(m.chat, caption, m)
  } catch (error) {
    console.error('[SHENLONG] No se pudo procesar el deseo:', error?.stack || error)
    return conn.reply(m.chat, `No se pudo procesar el deseo de Shenlong.\n> ${error.message}`, m)
  }
}

handler.help = ['shenlong libertad <personaje>', 'addimgshen', 'addimgdragon 1|2|3|4|5|6|7']
handler.tags = ['gacha']
handler.command = ['shenlong', 'addimgshen', 'addimgdragon']
handler.group = true

export default handler
