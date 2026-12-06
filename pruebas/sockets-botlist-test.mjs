import assert from 'node:assert/strict'
import ws from 'ws'

const { default: handler } = await import('../plugins/sockets-botlist.js')
const { default: serbotHandler } = await import('../plugins/sockets-serbot.js')
const primaryJid = '5493513117202@s.whatsapp.net'
const ownerJid = '5491111111111@s.whatsapp.net'
const subBotJid = '5491222222222@s.whatsapp.net'
const subBotLid = '998877665544332211@lid'
const messages = []
const primary = {
  user: { jid: primaryJid },
  ws: { socket: { readyState: ws.OPEN } },
  reply: async (chat, text) => messages.push({ chat, text }),
  sendMessage: async (chat, content) => messages.push({ chat, content }),
}
let logoutCount = 0
let endCount = 0
let closeCount = 0
let listenersRemoved = 0
const subBot = {
  user: { jid: subBotJid },
  subBotOwnerJid: ownerJid,
  ws: { socket: { readyState: ws.OPEN }, close: () => { closeCount += 1 } },
  logout: async () => { logoutCount += 1 },
  ev: { removeAllListeners: () => { listenersRemoved += 1 } },
}
global.conn = primary
global.conns = [subBot]
global.owner = ['5493513117202']

const message = (sender, mentionedJid = []) => ({
  chat: '120363000000000001@g.us',
  sender,
  mentionedJid,
})

await handler(message(ownerJid), {
  conn: primary,
  command: 'bots',
  text: '',
})
assert.match(messages.at(-1).content.text, /Total: \*2\*/)
assert.match(messages.at(-1).content.text, /Subbot: @5491222222222 · dueño: @5491111111111/)
assert.deepEqual(messages.at(-1).content.mentions, [primaryJid, subBotJid, ownerJid])

await handler(message('5493513117202@s.whatsapp.net', [subBotJid]), {
  conn: primary,
  command: 'disconnectbot',
  text: '@5491222222222',
  isOwner: true,
  usedPrefix: '%',
})
assert.equal(logoutCount, 1, 'el owner debe poder desconectar el subbot mencionado')
assert.equal(subBot.intentionalDisconnect, true)
assert.equal(closeCount, 1, 'debe cerrar el websocket local después del logout')
assert.equal(global.conns.includes(subBot), false, 'debe quitar la conexión desconectada')
assert.match(messages.at(-1).text, /desconectado correctamente/)

const selfManagedSubBot = {
  ...subBot,
  user: { jid: subBotLid, id: subBotJid },
  reply: primary.reply,
  logout: async () => {
    logoutCount += 1
    throw new Error('Connection Closed')
  },
  end: async () => { endCount += 1 },
}
global.conns = [selfManagedSubBot]
await handler(message(ownerJid), {
  conn: primary,
  command: 'bots',
  text: '',
})
assert.match(messages.at(-1).content.text, /Subbot: @5491222222222 · dueño: @5491111111111/)
await handler(message('5493513117202@s.whatsapp.net', [subBotLid]), {
  conn: primary,
  command: 'disconnectbot',
  text: '@998877665544332211',
  isOwner: true,
  usedPrefix: '%',
  groupMetadata: {
    participants: [{
      id: '541222222222@s.whatsapp.net',
      jid: '541222222222@s.whatsapp.net',
      lid: subBotLid,
      phoneNumber: '541222222222',
    }],
  },
})
assert.equal(logoutCount, 2, 'el owner debe poder desconectar una mención LID resolviendo su número real')
assert.equal(endCount, 1, 'si el logout encuentra la conexión cerrada, debe finalizar y limpiar el socket')
assert.equal(global.conns.includes(selfManagedSubBot), false, 'debe limpiar una sesión que ya estaba cerrada')
assert.match(messages.at(-1).text, /desconectado correctamente/)

const ownSubBot = {
  ...selfManagedSubBot,
  logout: async () => { logoutCount += 1 },
}
global.conns = [ownSubBot]

await handler(message(ownerJid, ['112233445566778899@lid']), {
  conn: ownSubBot,
  command: 'disconnectbot',
  text: '@112233445566778899',
  usedPrefix: '%',
})
assert.equal(logoutCount, 2, 'una mención que no se pudo resolver no debe desconectar el subbot propio')

await handler(message(ownerJid), {
  conn: ownSubBot,
  command: 'disconnectbot',
  text: '',
  usedPrefix: '%',
})
assert.equal(logoutCount, 3, 'el dueño del subbot debe poder desconectarlo sin mención')

const codeReplies = []
await serbotHandler(message(ownerJid), {
  conn: { reply: async (chat, text) => codeReplies.push({ chat, text }) },
  args: [],
  text: '',
  usedPrefix: '%',
  command: 'code',
})
assert.match(codeReplies.at(-1).text, /Uso: %code \+549XXXXXXXXXX/)

await serbotHandler(message(ownerJid), {
  conn: { reply: async (chat, text) => codeReplies.push({ chat, text }) },
  args: ['+1234'],
  text: '+1234',
  usedPrefix: '%',
  command: 'qr',
})
assert.match(codeReplies.at(-1).text, /Uso: %qr \+549XXXXXXXXXX/)

console.log('Todos los tests de bots y desconexión pasaron')
