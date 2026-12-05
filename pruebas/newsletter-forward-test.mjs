import assert from 'node:assert/strict'
import mainMenu from '../plugins/main-menu.js'
import handler from '../plugins/tools-upcanal.js'
import {
  withNewsletterForwardContext,
  withNewsletterForwardOptions,
} from '../lib/newsletter-forward.js'

const originalDatabase = global.db
const originalPrefix = global.prefix
const originalPlugins = global.plugins
const originalBotName = global.botname
const originalConnection = global.conn
const channelJid = '120363000000000001@newsletter'
const channelName = 'Canal de JOA-KING'
const inviteCode = '0029Vb64nWqLo4hb8cuxe23n'
const replies = []
let metadataArgs
let writes = 0
let metadataError

try {
  global.prefix = '%'
  global.db = {
    data: { settings: {}, users: {} },
    async write() {
      writes += 1
    },
  }
  const conn = {
    async newsletterMetadata(type, value) {
      metadataArgs = [type, value]
      if (metadataError) throw metadataError
      return { id: channelJid, name: channelName }
    },
    reply: async (chat, text) => replies.push({ chat, text }),
  }
  await handler({ chat: '120363000000000002@g.us' }, {
    conn,
    command: 'edit',
    text: `canalmsg https://whatsapp.com/channel/${inviteCode} + ${channelName}`,
    usedPrefix: '%',
    isOwner: true,
  })

  assert.deepEqual(metadataArgs, ['invite', inviteCode])
  assert.equal(global.db.data.settings.newsletterMessageChannel.jid, channelJid)
  assert.equal(global.db.data.settings.newsletterMessageChannel.name, channelName)
  assert.equal(writes, 1)
  assert.match(replies.at(-1).text, /Canal de origen configurado/)
  assert.match(replies.at(-2).text, /Validando el canal/)

  const message = withNewsletterForwardContext({
    image: Buffer.from('image'),
    contextInfo: { mentionedJid: ['5491111111111@s.whatsapp.net'] },
  })
  assert.ok(Buffer.isBuffer(message.image))
  assert.deepEqual(message.contextInfo.mentionedJid, ['5491111111111@s.whatsapp.net'])
  assert.equal(message.contextInfo.isForwarded, true)
  assert.equal(message.contextInfo.forwardingScore, 1)
  assert.deepEqual(message.contextInfo.forwardedNewsletterMessageInfo, {
    newsletterJid: channelJid,
    newsletterName: channelName,
    serverMessageId: 1,
  })
  const options = withNewsletterForwardOptions({ quoted: { key: { id: 'quoted' } } })
  assert.equal(options.quoted.key.id, 'quoted')
  assert.equal(options.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, channelJid)

  global.plugins = {}
  global.botname = 'Bot de prueba'
  global.conn = { user: { jid: '5493513117202@s.whatsapp.net' } }
  const menuMessages = []
  await mainMenu({
    chat: '120363000000000002@g.us',
    sender: '5491111111111@s.whatsapp.net',
    mentionedJid: [],
  }, {
    conn: {
      user: global.conn.user,
      async sendMessage(chat, content, options) {
        menuMessages.push({ chat, content, options })
      },
    },
    usedPrefix: '%',
  })
  assert.equal(menuMessages[0].content.contextInfo.isForwarded, true)
  assert.equal(menuMessages[0].content.contextInfo.forwardedNewsletterMessageInfo.newsletterName, channelName)

  await handler({ chat: '5491111111111@s.whatsapp.net' }, {
    conn,
    command: 'edit',
    text: 'canalmsg canal-de-otro-sitio.example/channel/0029Vb64nWqLo4hb8cuxe23n + Falso',
    usedPrefix: '%',
    isOwner: true,
  })
  assert.equal(writes, 1, 'no debe persistir enlaces que no pertenezcan a WhatsApp')

  metadataError = new Error('test network error')
  await handler({ chat: '5491111111111@s.whatsapp.net' }, {
    conn,
    command: 'edit',
    text: `canalmsg https://whatsapp.com/channel/${inviteCode} + Canal temporal`,
    usedPrefix: '%',
    isOwner: true,
  })
  assert.match(replies.at(-2).text, /Validando el canal/)
  assert.match(replies.at(-1).text, /No pude validar el enlace del canal: test network error/)
  assert.equal(writes, 1, 'un fallo de validación no debe guardar cambios')
  metadataError = undefined

  const unchanged = { quoted: { key: { id: 'same' } } }
  assert.equal(withNewsletterForwardOptions(unchanged, {}).quoted, unchanged.quoted)
  assert.equal(withNewsletterForwardOptions(unchanged, {}), unchanged)
  const unchangedMessage = { text: 'sin canal' }
  assert.equal(withNewsletterForwardContext(unchangedMessage, {}), unchangedMessage)
} finally {
  if (originalDatabase === undefined) delete global.db
  else global.db = originalDatabase
  if (originalPrefix === undefined) delete global.prefix
  else global.prefix = originalPrefix
  if (originalPlugins === undefined) delete global.plugins
  else global.plugins = originalPlugins
  if (originalBotName === undefined) delete global.botname
  else global.botname = originalBotName
  if (originalConnection === undefined) delete global.conn
  else global.conn = originalConnection
}

console.log('Todos los tests de atribución de canal pasaron')
