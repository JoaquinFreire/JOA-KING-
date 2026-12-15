import { readFileSync } from 'fs'
import { fileURLToPath } from 'url'
import { getMudaeProfileStats } from './mudae.js'
import { getAssignedGroupRole, getGroupRoleLabel } from '../lib/group-roles.js'
import { getGameLeaderboardBadges } from '../lib/game-leaderboard.js'

const fallbackProfilePicture = fileURLToPath(new URL('../img/profile-placeholder.png', import.meta.url))
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const getDigits = (value) => String(value || '').replace(/\D/g, '')
const formatNumber = (value) => Number(value || 0).toLocaleString('es')
const countryPrefixes = [
  ['81', 'Japón'],
  ['598', 'Uruguay'],
  ['595', 'Paraguay'],
  ['591', 'Bolivia'],
  ['593', 'Ecuador'],
  ['506', 'Costa Rica'],
  ['507', 'Panamá'],
  ['503', 'El Salvador'],
  ['502', 'Guatemala'],
  ['504', 'Honduras'],
  ['505', 'Nicaragua'],
  ['509', 'Haití'],
  ['54', 'Argentina'],
  ['51', 'Perú'],
  ['56', 'Chile'],
  ['55', 'Brasil'],
  ['52', 'México'],
  ['57', 'Colombia'],
  ['58', 'Venezuela'],
  ['53', 'Cuba'],
  ['34', 'España'],
  ['44', 'Reino Unido'],
  ['1', 'Estados Unidos / Canadá'],
].sort((first, second) => second[0].length - first[0].length)

const inferCountry = (phoneNumber) => {
  const value = String(phoneNumber || '').trim().toLowerCase()
  if (value.includes('@') && !value.endsWith('@s.whatsapp.net')) return 'No identificado'
  const digits = getDigits(phoneNumber)
  return countryPrefixes.find(([prefix]) => digits.startsWith(prefix))?.[1] || 'No identificado'
}

const getRole = (userId, participants, chat) => {
  const normalizedUserId = normalizeJid(userId)
  const participant = participants.find((entry) =>
    [entry.id, entry.jid, entry.lid, entry.phoneNumber].some((jid) => normalizeJid(jid) === normalizedUserId) ||
    (getDigits(entry.phoneNumber) && getDigits(entry.phoneNumber) === getDigits(userId))
  )
  const identities = [userId, participant?.id, participant?.jid, participant?.lid, participant?.phoneNumber]
  const ownerNumbers = new Set((Array.isArray(global.owner) ? global.owner : []).map(getDigits).filter(Boolean))
  const isOwner = identities.some((identity) => ownerNumbers.has(getDigits(identity)))
  const isAdmin = participant?.admin === true || ['admin', 'superadmin'].includes(participant?.admin)
  const internalRole = getAssignedGroupRole(chat, userId, participant)
  const botRole = internalRole ? getGroupRoleLabel(internalRole) : ''
  return [isOwner && 'Owner', isAdmin && 'Admin', botRole].filter(Boolean).join(' · ') || 'Miembro'
}

const getCivilStatus = (user, users, gender) => {
  if (user.marry) {
    const spouse = users[user.marry]
    const status = gender === 'hombre' ? 'Casado' : gender === 'mujer' ? 'Casada' : 'Casado/a'
    return `${status} con ${spouse?.name?.trim() || user.marry.split('@')[0]}`
  }
  if (gender === 'hombre') return 'Soltero, buscando alguna hembra'
  if (gender === 'mujer') return 'Soltera, esperando que la conquiste algún macho'
  return 'En la soledad...'
}

const handler = async (m, { conn, participants = [], usedPrefix, chat }) => {
  try {
    const mentionedUsers = await m.mentionedJid
    const userId = (Array.isArray(mentionedUsers) ? mentionedUsers[0] : '') || (m.quoted ? await m.quoted.sender : m.sender)
    const users = global.db.data.users
    const user = users[userId] || (users[userId] = {})
    const gender = String(user.genre || '').trim().toLowerCase()
    const genderLabel = gender === 'hombre' ? 'Macho' : gender === 'mujer' ? 'Hembra' : 'No binario'
    const participant = participants.find((entry) =>
      [entry.id, entry.jid, entry.lid].some((jid) => normalizeJid(jid) === normalizeJid(userId))
    )
    const name = user.name?.trim() || participant?.notify?.trim() || participant?.name?.trim() || userId.split('@')[0]
    const civilStatus = getCivilStatus(user, users, gender)
    const experience = Number(user.exp) || 0
    const level = Number(user.level) || 0
    const totalCoins = (Number(user.coin) || 0) + (Number(user.bank) || 0)
    const gameBadges = getGameLeaderboardBadges(userId)
    const gameBadgeLine = gameBadges.length
      ? gameBadges.map(({ title }) => `🏅 ${title}`).join(' · ')
      : 'Sin medallas Top 1 por ahora'
    const phoneNumber = participant?.phoneNumber || participant?.jid || userId
    const country = String(user.country || user.pais || '').trim() || inferCountry(phoneNumber)
    let mudaeStats
    try {
      mudaeStats = await getMudaeProfileStats(m.chat, userId)
    } catch (error) {
      console.error('[PROFILE] No se pudieron obtener los datos de Mudae:', error?.stack || error)
    }

    const text = `*PERFIL · ${name}*
${user.description || 'Sin descripción'}

🎂 Cumpleaños: *${user.birth || 'Sin especificar'}*
⚧ Género: *${genderLabel}*
🌎 País: *${country}*
♡ Estado civil: *${civilStatus}*
♜ Rol: *${getRole(userId, participants, chat)}*

*PROGRESO*
✨ Aura: *${formatNumber(experience)}*
⭐ Nivel: *${formatNumber(level)}*

*MUDAE · ESTE GRUPO*
🎴 Personajes: *${mudaeStats?.count ?? 'No disponible'}*
💰 Valor total: *${mudaeStats ? formatNumber(mudaeStats.value) : 'No disponible'}*

🪙 Coins: *${formatNumber(totalCoins)} ${global.currency || 'kingcoins'}*
⌨️ Comandos: *${formatNumber(user.commands)}*

*GAMES · TOP 1*
${gameBadgeLine}`

    let image
    try {
      const profilePictureUrl = await conn.profilePictureUrl(userId, 'image')
      if (profilePictureUrl) image = { url: profilePictureUrl }
    } catch (error) {
      console.warn(`[PROFILE] No se pudo obtener la foto de ${userId}; usaré la imagen de respaldo.`, error?.message || error)
    }
    if (!image) image = readFileSync(fallbackProfilePicture)

    try {
      return await conn.sendMessage(m.chat, { image, caption: text }, { quoted: m })
    } catch (error) {
      if (!image.url) throw error
      console.warn(`[PROFILE] No se pudo enviar la foto de ${userId}; usaré la imagen de respaldo.`, error?.message || error)
      return conn.sendMessage(m.chat, {
        image: readFileSync(fallbackProfilePicture),
        caption: text,
      }, { quoted: m })
    }
  } catch (error) {
    console.error('[PROFILE] No se pudo generar el perfil:', error?.stack || error)
    return m.reply(`⚠︎ No se pudo generar el perfil.\n> Usa *${usedPrefix}report* para informarlo.\n\n${error.message}`, m)
  }
}

handler.help = ['profile']
handler.tags = ['rg']
handler.command = ['profile', 'perfil', 'perfíl']
handler.group = true

export default handler
