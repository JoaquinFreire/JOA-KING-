import { extractLinks, isBotOwnedLink } from '../lib/group-link-filter.js'

const defaultBotLinks = [
  'https://whatsapp.com/channel/0029Vb64nWqLo4hb8cuxe23n',
]

function configuredBotLinks() {
  const channelLinks = global.ch && typeof global.ch === 'object'
    ? Object.values(global.ch)
    : []
  const configuredValues = [
    global.community,
    global.channel,
    global.github,
    global.website,
    ...channelLinks,
  ].filter((value) => typeof value === 'string' && value.trim())

  return [
    ...defaultBotLinks,
    ...configuredValues.flatMap((value) => {
      const link = value.trim()
      return link.endsWith('@newsletter')
        ? [`https://whatsapp.com/channel/${link.split('@')[0]}`]
        : [link]
    }),
  ]
}

export async function before(m, { conn, isBotAdmin, chat }) {
  if (!m?.isGroup || !m.key?.id || m.fromMe || m.key.fromMe || !chat?.antiLink) return

  const links = extractLinks(m.text)
  if (!links.length) return

  let groupInviteCode = ''
  if (isBotAdmin) {
    try {
      groupInviteCode = await conn.groupInviteCode(m.chat)
    } catch (error) {
      console.error('[ANTILINK] No se pudo consultar el enlace de este grupo:', error)
    }
  }

  const botNumber = conn.user?.phoneNumber || conn.user?.id || conn.user?.jid || global.botNumber
  const officialLinks = configuredBotLinks()
  const hasExternalLink = links.some((link) => !isBotOwnedLink(link, {
    officialLinks,
    groupInviteCode,
    botNumber,
  }))
  if (!hasExternalLink || !isBotAdmin) return

  try {
    await conn.sendMessage(m.chat, { delete: m.key })
  } catch (error) {
    console.error('[ANTILINK] No se pudo eliminar el mensaje con enlaces:', error)
  }
  return true
}

const handler = () => {}

handler.before = before
handler.help = ['antilink', 'antienlace', 'on antilink', 'off antilink']
handler.tags = ['group']
handler.command = []

export default handler
