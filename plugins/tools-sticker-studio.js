import stickerStudio from '../lib/sticker-studio/index.cjs'
import { addExif, getStickerMetadata } from '../lib/sticker.js'
import { sendStickerWithAudio } from '../lib/sticker-audio.js'

const studioCommands = new Set(stickerStudio.commands)
const animatedCommands = new Set(['attp', 'sshake', 'spulse', 'stype', 'sspin', 'swave', 'sglitchv', 'sbounce', 'skaraoke'])
const photoCommands = new Set(stickerStudio.commands.filter((name) => /^(?:s|i)(?:cumple|buscado|payaso|rey|empleado|fifa|pareja|revista|carcel|licencia|diploma|angel|diablo|santo|presidente|premio|gigachad|avatar|polaroid|funeral)$/.test(name)))
const profilePhotoNames = new Set(['cumple', 'buscado', 'payaso', 'rey', 'empleado', 'fifa', 'pareja', 'revista', 'carcel', 'licencia', 'diploma', 'angel', 'diablo', 'santo', 'presidente', 'premio', 'gigachad', 'avatar', 'polaroid', 'funeral'])
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
const MAX_STUDIO_TEXT = 100
const MAX_REQUESTS_PER_MINUTE = 20
const requestWindows = new Map()
const cooldowns = new Map()
const audioCooldowns = new Map()
let animatedRenderActive = false

const scheduleMapCleanup = (map, key, expected, delay) => {
  const timer = setTimeout(() => {
    if (map.get(key) === expected) map.delete(key)
  }, delay)
  timer.unref?.()
}

const reserveRequest = (sender, command, isAnimated, isAudio, isOwner) => {
  const now = Date.now()
  const userId = String(sender || 'unknown').toLowerCase()
  const window = (requestWindows.get(userId) || []).filter((timestamp) => now - timestamp < 60_000)
  if (window.length >= MAX_REQUESTS_PER_MINUTE) return { error: 'Alcanzaste el limite de 20 generaciones por minuto. Espera un minuto.' }
  const cooldownKey = `${userId}:${command}`
  const cooldownUntil = Number(cooldowns.get(cooldownKey) || 0)
  if (cooldownUntil > now) return { error: `Espera ${Math.ceil((cooldownUntil - now) / 1000)} segundos antes de repetir ese comando.` }
  if (isAnimated && animatedRenderActive) return { error: 'Ya se esta generando un sticker animado. Intenta de nuevo en unos segundos.' }
  if (isAudio && !isOwner) {
    const audioUntil = Number(audioCooldowns.get(userId) || 0)
    if (audioUntil > now) return { error: `Espera ${Math.ceil((audioUntil - now) / 1000)} segundos para crear otro sticker con audio.` }
  }

  window.push(now)
  requestWindows.set(userId, window)
  scheduleMapCleanup(requestWindows, userId, window, 60_000)
  const cooldownMs = isAudio && !isOwner ? 2 * 60_000 : isAnimated ? 10_000 : 2_000
  cooldowns.set(cooldownKey, now + cooldownMs)
  scheduleMapCleanup(cooldowns, cooldownKey, now + cooldownMs, cooldownMs)
  if (isAudio && !isOwner) {
    audioCooldowns.set(userId, now + 2 * 60_000)
    scheduleMapCleanup(audioCooldowns, userId, now + 2 * 60_000, 2 * 60_000)
  }
  if (isAnimated) animatedRenderActive = true
  return { ok: true, isAnimated }
}

const checkImageSize = (source) => {
  const byteLength = Number(source?.msg?.fileLength || source?.mediaMessage?.imageMessage?.fileLength || 0)
  if (byteLength > MAX_IMAGE_BYTES) throw new Error('La imagen supera el limite de 8 MB.')
}

const downloadImage = async (source) => {
  checkImageSize(source)
  const buffer = await source.download()
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error('No pude descargar la imagen.')
  if (buffer.length > MAX_IMAGE_BYTES) throw new Error('La imagen supera el limite de 8 MB.')
  return buffer
}

const getProfilePhoto = async (conn, jid) => {
  if (!jid) throw new Error('No pude identificar al usuario para buscar su foto de perfil.')
  if (typeof conn.profilePictureUrl !== 'function') throw new Error('Este bot no puede consultar fotos de perfil.')
  const url = await conn.profilePictureUrl(jid, 'image').catch(() => '')
  if (!url) throw new Error('No hay una foto de perfil disponible para ese usuario.')
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (!response.ok) throw new Error('No pude descargar la foto de perfil; puede tener privacidad activada.')
  const contentLength = Number(response.headers.get('content-length') || 0)
  if (contentLength > MAX_IMAGE_BYTES) throw new Error('La foto de perfil supera el limite de 8 MB.')
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new Error('La foto de perfil esta vacia o supera el limite de 8 MB.')
  return buffer
}

const cleanPhotoLabel = (text, mentionedJids) => {
  let label = String(text || '')
  for (const jid of mentionedJids) {
    const phone = String(jid).split('@')[0].replace(/:\d+$/, '')
    if (phone) label = label.replace(new RegExp(`@${phone.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'g'), ' ')
  }
  return label.replace(/@\d{5,}/g, ' ').replace(/\s+/g, ' ').trim()
}

const getPhotoInputs = async (m, conn, name, text) => {
  const mentionedJids = (await m.mentionedJid) || []
  const attachedImage = m.mtype === 'imageMessage'
    ? await downloadImage(m)
    : m.quoted?.mtype === 'imageMessage'
      ? await downloadImage(m.quoted)
      : null

  if (name === 'pareja') {
    let photos
    if (attachedImage) {
      const other = mentionedJids[0] || m.quoted?.sender
      if (!other) throw new Error('Para %spareja responde a una imagen y menciona a la otra persona, o menciona a dos usuarios.')
      photos = [attachedImage, await getProfilePhoto(conn, other)]
    } else if (mentionedJids.length >= 2) {
      photos = await Promise.all([getProfilePhoto(conn, mentionedJids[0]), getProfilePhoto(conn, mentionedJids[1])])
    } else {
      const other = mentionedJids[0] || m.quoted?.sender
      if (!other) throw new Error('Para %spareja menciona a dos usuarios o menciona a uno y responde a una imagen.')
      photos = await Promise.all([getProfilePhoto(conn, m.sender), getProfilePhoto(conn, other)])
    }
    return { photos, label: cleanPhotoLabel(text, mentionedJids) }
  }

  const target = mentionedJids[0] || m.quoted?.sender || m.sender
  const photo = attachedImage || await getProfilePhoto(conn, target)
  return { photos: [photo], label: cleanPhotoLabel(text, mentionedJids) }
}

const handler = async (m, { conn, text, command, usedPrefix, isOwner = false, isROwner = false }) => {
  if (!studioCommands.has(command)) return
  const isPhoto = photoCommands.has(command)
  const isAnimated = animatedCommands.has(command) || /(?:^|\s)--anim(?:\s|$)/i.test(String(text || ''))
  const voiceMatch = !isPhoto && /(?:^|\s)--(vozarg|loquendo2|loquendo)(?=\s|$)/i.exec(String(text || ''))
  const voice = voiceMatch?.[1]?.toLowerCase()
  const isAudio = Boolean(voice)
  const reservation = reserveRequest(m.sender, command, isAnimated, isAudio, isOwner || isROwner)
  if (reservation.error) return conn.reply(m.chat, reservation.error, m)

  try {
    const mentionedJids = (await m.mentionedJid) || []
    let designText = String(text || '')
    if (voiceMatch) designText = designText.replace(voiceMatch[0], ' ')
    designText = designText.replace(/(?:^|\s)--anim(?=\s|$)/ig, ' ').replace(/\s+/g, ' ').trim()

    let photos = []
    if (isPhoto) {
      const photoInput = await getPhotoInputs(m, conn, command.slice(1), designText)
      photos = photoInput.photos
      designText = photoInput.label
    } else if (!designText) {
      return conn.reply(m.chat, `Escribe el texto para *${usedPrefix}${command}*.`, m)
    }
    if (designText.length > MAX_STUDIO_TEXT) {
      return conn.reply(m.chat, `El texto puede tener hasta ${MAX_STUDIO_TEXT} caracteres.`, m)
    }

    if (isAnimated) await m.react('\u23f3')
    else await m.react('\u23f3')
    const result = await stickerStudio.render({ command, text: designText, photos, animated: isAnimated })
    if (!Buffer.isBuffer(result.buffer) || !result.buffer.length) throw new Error('El estudio no genero un archivo valido.')

    if (result.mimetype === 'image/png') {
      await conn.sendMessage(m.chat, { image: result.buffer, mimetype: 'image/png' }, { quoted: m })
    } else {
      const { packname, author } = await getStickerMetadata(m, conn)
      const stickerBuffer = await addExif(result.buffer, packname, author).catch(() => result.buffer)
      if (isAudio) {
        await sendStickerWithAudio(conn, m, designText, stickerBuffer, {
          voice,
          isAnimated: result.buffer.length > 0 && isAnimated,
          durationSeconds: 9,
          premium: false,
          legacyField26: true,
        })
      } else {
        await conn.sendMessage(m.chat, { sticker: stickerBuffer, isAnimated }, { quoted: m })
      }
    }
    await m.react('\u2705')
  } catch (error) {
    console.error(`[STICKER STUDIO] ${command}:`, error?.stack || error)
    await m.react('\u274c').catch(() => {})
    return conn.reply(m.chat, `No pude crear *${usedPrefix}${command}*. ${String(error?.message || error).slice(0, 350)}`, m)
  } finally {
    if (isAnimated) animatedRenderActive = false
  }
}

handler.help = [...stickerStudio.commands.map((command) => `${command}`), 'Texto con audio opcional: --vozarg, --loquendo o --loquendo2', 'Responde a una imagen o menciona usuarios en los diseños fotograficos']
handler.tags = ['sticker']
handler.command = [...stickerStudio.commands]

export default handler
