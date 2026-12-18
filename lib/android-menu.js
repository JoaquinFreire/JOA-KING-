import { generateWAMessageFromContent, jidNormalizedUser, proto } from '@whiskeysockets/baileys'
import { getMenuImage } from './menu-image.js'

const channelUrl = 'https://whatsapp.com/channel/0029VbDwQVkDeON5TOTlbg0G'
const categories = [
  ['descargas', 'Descargas', 'Videos, música e imágenes'],
  ['stickers', 'Stickers', 'Crear y editar stickers'],
  ['sockets', 'Sockets', 'Bots, estado y conexión'],
  ['tools', 'Herramientas', 'Utilidades del bot'],
  ['fun', 'Diversión', 'Comandos para divertirse'],
  ['games', 'Juegos', 'Juegos y desafíos'],
  ['perfiles', 'Perfiles', 'Perfiles y datos'],
  ['grupos', 'Grupos', 'Administración del grupo'],
  ['gacha', 'Gacha', 'Comandos de gacha'],
  ['anime', 'Anime', 'Reacciones de anime'],
  ['nsfw', 'NSFW', 'Contenido para adultos'],
  ['mudae', 'Mudae', 'Colección y personajes'],
]

const menuSectionNames = {
  anime: 'anime', nsfw: 'nsfw', descargas: 'descargar', stickers: 'sticker', sockets: 'sockets', tools: 'tools',
  fun: 'fun', games: 'games', perfiles: 'perfiles', grupos: 'grupos', gacha: 'gacha', mudae: 'mudae',
}
export const androidMenuActions = Object.fromEntries(
  categories.map(([id]) => [`joa_android_menu_${id}`, `%menu ${menuSectionNames[id]}`]),
)

const button = (name, params) => ({ name, buttonParamsJson: JSON.stringify(params) })

export async function sendAndroidMenu(conn, m, chat) {
  const jid = m.key?.remoteJid || m.chat
  if (!jid) throw new Error('No se pudo identificar el chat para enviar el menú.')
  const menuImage = await getMenuImage(conn)
  let quotedKey = null

  if (menuImage) {
    const sent = await conn.sendMessage(jid, {
      image: menuImage,
      mimetype: 'image/jpeg',
      caption: '✦ *Menú principal*\nElige una categoría para ver sus comandos.',
    }, { quoted: m })
    quotedKey = sent.key
  }

  let inviteUrl = ''
  if (jid.endsWith('@g.us')) {
    try {
      const code = await conn.groupInviteCode(jid)
      if (code) inviteUrl = `https://chat.whatsapp.com/${code}`
    } catch (error) {
      console.warn('[MENU] No se pudo obtener el enlace de invitación:', error?.message || error)
    }
  }
  const rows = categories.filter(([id]) => id !== 'nsfw' || chat?.nsfw === true).map(([id, title, description]) => ({
    header: '✦', title, description, id: `joa_android_menu_${id}`,
  }))
  const author = m.key?.fromMe ? conn.user?.id || conn.user?.jid : m.key?.participant || jid
  const quotedMessage = quotedKey ? { key: quotedKey, message: { imageMessage: {} } } : m.message
  const content = proto.Message.fromObject({
    viewOnceMessage: { message: {
      messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
      interactiveMessage: {
        contextInfo: {
          stanzaId: m.key?.id,
          participant: author ? jidNormalizedUser(author) : undefined,
          quotedMessage: quotedKey ? { key: quotedKey, message: {} } : m.message,
        },
        header: { title: '◇ JOA-KING', subtitle: 'Menú principal', hasMediaAttachment: false },
        body: { text: 'Elige una categoría para ver sus comandos.' },
        footer: { text: 'JOA-KING · Menú' },
        nativeFlowMessage: {
          messageVersion: 1,
          messageParamsJson: '{}',
          buttons: [
            button('single_select', { title: 'Ver categorías', sections: [{ title: 'Categorías', rows }] }),
            button('cta_url', { display_text: 'Canal', url: channelUrl, merchant_url: channelUrl }),
            button('cta_copy', {
              display_text: 'Copiar invitación',
              copy_code: inviteUrl || 'Este comando debe usarse dentro de un grupo',
            }),
          ],
        },
      },
    } },
  })
  const generated = generateWAMessageFromContent(jid, content, { userJid: conn.user?.id })
  const additionalNodes = [{
    tag: 'biz', attrs: {}, content: [{
      tag: 'interactive', attrs: { type: 'native_flow', v: '1' }, content: [{
        tag: 'native_flow', attrs: { name: 'mixed', v: '9' },
      }],
    }],
  }]
  if (!jid.endsWith('@g.us')) additionalNodes.push({ tag: 'bot', attrs: { biz_bot: '1' } })
  await conn.relayMessage(jid, generated.message, { messageId: generated.key.id, additionalNodes })
  return generated
}
