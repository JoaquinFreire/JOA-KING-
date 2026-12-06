import { getStickerKind } from '../lib/sticker-moderation.js'

export async function before(m, { conn, chat, isBotAdmin }) {
  if (!m?.isGroup || !m.key?.id || m.fromMe || m.key.fromMe) return

  const mode = chat?.antiStickerMode
  if (!['all', 'audio', 'simple'].includes(mode)) return

  const stickerKind = getStickerKind(m.message)
  if (!stickerKind || (mode !== 'all' && mode !== stickerKind)) return
  if (!isBotAdmin) return

  try {
    await conn.sendMessage(m.chat, { delete: m.key })
  } catch (error) {
    console.error('[ANTISTICKER] No se pudo eliminar el sticker:', error)
  }
  return true
}

const handler = () => {}

handler.before = before
handler.help = ['on antisticker', 'off antisticker', 'on antisticker audio', 'off antisticker audio', 'on antisticker simple', 'off antisticker simple']
handler.tags = ['group']
handler.command = []

export default handler
