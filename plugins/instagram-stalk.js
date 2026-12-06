import { fetchInstagramProfile } from '../lib/instagram-profile.js'
const timeoutMs = Number(process.env.IGSTALK_TIMEOUT_MS) || 120000

const formatProfile = profile => [
  '*「INSTAGRAM PROFILE」*',
  '',
  `*Username:* @${profile.username}`,
  `*Nombre:* ${profile.full_name || 'Sin nombre'}`,
  `*ID:* ${profile.pk}`,
  `*Seguidores:* ${profile.follower_count ?? '—'}`,
  `*Siguiendo:* ${profile.following_count ?? '—'}`,
  `*Publicaciones:* ${profile.media_count ?? '—'}`,
  `*Privada:* ${profile.is_private == null ? '—' : profile.is_private ? 'Sí' : 'No'}`,
  `*Verificada:* ${profile.is_verified == null ? '—' : profile.is_verified ? 'Sí' : 'No'}`,
  `*Bio:* ${profile.biography || 'Sin biografía'}`,
  '',
  `*URL:* ${profile.url}`,
  ...(profile.profile_pic_url ? [`*Foto perfil:* ${profile.profile_pic_url}`] : []),
].join('\n')

const handler = async (m, { conn, text }) => {
  const username = (text || '').trim().replace(/^@/, '')
  if (!/^[a-zA-Z0-9._]{1,30}$/.test(username)) {
    return conn.reply(m.chat, 'Uso: %igstalk username\nEjemplo: %igstalk cuenta_ejemplo', m)
  }

  if (global.igstalkRunning) return conn.reply(m.chat, 'Ya hay una consulta de Instagram en curso. Esperá a que termine.', m)
  global.igstalkRunning = true
  try {
    await conn.reply(m.chat, `Consultando el perfil de Instagram @${username}...`, m)
    const profile = await fetchInstagramProfile(username, { timeoutMs })
    const caption = formatProfile(profile)
    const imageUrl = profile.profile_pic_url_hd || profile.profile_pic_url
    if (imageUrl) {
      try {
        return await conn.sendMessage(m.chat, { image: { url: imageUrl }, caption }, { quoted: m })
      } catch (error) {
        console.warn('igstalk: no se pudo adjuntar la foto', error.code || '')
      }
    }
    return await conn.reply(m.chat, caption, m)
  } catch (error) {
    console.error('igstalk:', error.message)
    await conn.reply(m.chat, `No se pudo consultar @${username}.\n${error.message}`, m)
  } finally {
    global.igstalkRunning = false
  }
}

handler.help = ['igstalk username']
handler.tags = ['tools']
handler.command = ['igstalk']

export default handler
