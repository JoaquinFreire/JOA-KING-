import { generateWAMessageFromContent, jidNormalizedUser, proto } from '@whiskeysockets/baileys'

const menuSections = [
  {
    title: 'General',
    rows: [
      { title: 'Descargas', description: 'YouTube, redes y archivos', id: 'joa_android_menu_descargar', command: '%menu descargar' },
      { title: 'Stickers', description: 'Crear y transformar stickers', id: 'joa_android_menu_sticker', command: '%menu sticker' },
      { title: 'Sockets', description: 'Bots y conexiones', id: 'joa_android_menu_sockets', command: '%menu sockets' },
      { title: 'Herramientas', description: 'Utilidades y funciones', id: 'joa_android_menu_tools', command: '%menu tools' },
      { title: 'Diversión', description: 'Entretenimiento y reacciones', id: 'joa_android_menu_fun', command: '%menu fun' },
      { title: 'Juegos', description: 'Retos, juegos e impostor', id: 'joa_android_menu_games', command: '%menu games' },
      { title: 'Perfiles', description: 'Perfil, niveles y actividad', id: 'joa_android_menu_profiles', command: '%menu perfiles' },
      { title: 'Grupos', description: 'Administración del grupo', id: 'joa_android_menu_groups', command: '%menu grupos' },
    ],
  },
  {
    title: 'Colecciones',
    rows: [
      { title: 'Gacha', description: 'Colección clásica', id: 'joa_android_menu_gacha', command: '%menu gacha' },
      { title: 'Mudae', description: 'Personajes, álbumes y reclamos', id: 'joa_android_menu_mudae', command: '%menu mudae' },
    ],
  },
]

const categoryCommands = new Map(menuSections.flatMap((section) =>
  section.rows.map((row) => [row.id, row.command])
))

const button = (name, params) => ({ name, buttonParamsJson: JSON.stringify(params) })

export function getAndroidMenuCategoryCommand(responseId) {
  return categoryCommands.get(String(responseId || '')) || null
}

export async function sendAndroidMenu(conn, message) {
  const chat = message?.key?.remoteJid || message?.chat
  if (!chat) throw new Error('No pude identificar el chat para abrir el menú.')

  let inviteLink = ''
  if (chat.endsWith('@g.us') && typeof conn.groupInviteCode === 'function') {
    try {
      const inviteCode = await conn.groupInviteCode(chat)
      if (inviteCode) inviteLink = `https://chat.whatsapp.com/${inviteCode}`
    } catch (error) {
      console.warn(`[MENU] No pude obtener la invitación de ${chat}:`, error?.message || error)
    }
  }

  const owner = message.key?.fromMe
    ? conn.user?.id
    : message.key?.participant || chat
  const linkToCopy = inviteLink || 'Abre este botón desde un grupo donde el bot pueda obtener la invitación.'
  const sections = menuSections.map((section) => ({
    title: section.title,
    rows: section.rows.map(({ title, description, id }) => ({ header: '✦', title, description, id })),
  }))

  const content = proto.Message.fromObject({
    viewOnceMessage: {
      message: {
        messageContextInfo: { deviceListMetadata: {}, deviceListMetadataVersion: 2 },
        interactiveMessage: {
          contextInfo: {
            ...(message.key?.id ? { stanzaId: message.key.id } : {}),
            ...(owner ? { participant: jidNormalizedUser(owner) } : {}),
            ...(message.message ? { quotedMessage: message.message } : {}),
          },
          header: { title: 'JOA-KING', subtitle: 'Menú completo', hasMediaAttachment: false },
          body: { text: 'Elegí una categoría para ver sus comandos. También podés abrir el canal o copiar la invitación del grupo.' },
          footer: { text: 'JOA-KING · Menú interactivo' },
          nativeFlowMessage: {
            messageVersion: 1,
            messageParamsJson: '{}',
            buttons: [
              button('single_select', { title: 'Ver categorías', sections }),
              button('cta_url', {
                display_text: 'Canal',
                url: 'https://whatsapp.com/channel/0029VbDwQVkDeON5TOTlbg0G',
                merchant_url: 'https://whatsapp.com/channel/0029VbDwQVkDeON5TOTlbg0G',
              }),
              button('cta_copy', { display_text: 'Invitación', copy_code: linkToCopy }),
            ],
          },
        },
      },
    },
  })

  const additionalNodes = [{
    tag: 'biz',
    attrs: {},
    content: [{
      tag: 'interactive',
      attrs: { type: 'native_flow', v: '1' },
      content: [{ tag: 'native_flow', attrs: { name: 'mixed', v: '9' } }],
    }],
  }]
  if (!chat.endsWith('@g.us')) additionalNodes.push({ tag: 'bot', attrs: { biz_bot: '1' } })

  const generated = generateWAMessageFromContent(chat, content, { userJid: conn.user?.id })
  await conn.relayMessage(chat, generated.message, {
    messageId: generated.key.id,
    additionalNodes,
  })
  return generated
}
