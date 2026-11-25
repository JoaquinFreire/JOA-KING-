import assert from 'node:assert/strict'
import handler from '../plugins/tools-sticker-reacciones.js'

const groupId = 'test-group@g.us'
const sticker = {
  mtype: 'stickerMessage',
  download: async () => Buffer.from('test sticker'),
}
const replies = []
let writes = 0
global.db = {
  data: { chats: {} },
  write: async () => { writes++ },
}
const conn = {
  reply: async (_chat, text) => { replies.push(text) },
}
const invoke = (command, text, quoted = sticker) => handler({
  chat: groupId,
  isGroup: true,
  quoted,
}, { conn, command, text, usedPrefix: '%' })

assert.equal(handler.adminOnly, true)
assert.equal(handler.group, true)

await invoke('add', 'reaccion Qué tal')
assert.equal(global.db.data.chats[groupId].stickerReactions[0].phrase, 'Qué tal')
assert.equal(await invoke('add', 'reaccion QUE TAL'), undefined)
assert.match(replies.at(-1), /ya está guardada/)

await invoke('add', 'reaccion hola')
assert.equal(global.db.data.chats[groupId].stickerReactions.length, 2)

await invoke('edit', 'reaccion 2 + nueva frase')
assert.equal(global.db.data.chats[groupId].stickerReactions[1].phrase, 'nueva frase')
await invoke('edit', 'reaccion 2 + qué tal')
assert.match(replies.at(-1), /ya pertenece/)

await invoke('list', 'reaccion')
assert.match(replies.at(-1), /1\. \*Qué tal\*\n2\. \*nueva frase\*/)
await invoke('del', 'reaccion 1', null)
assert.equal(global.db.data.chats[groupId].stickerReactions.length, 1)
assert.equal(global.db.data.chats[groupId].stickerReactions[0].phrase, 'nueva frase')

for (let index = 1; index < 20; index++) {
  await invoke('add', `reaccion frase ${index}`)
}
assert.equal(global.db.data.chats[groupId].stickerReactions.length, 20)
await invoke('add', 'reaccion una más')
assert.equal(global.db.data.chats[groupId].stickerReactions.length, 20)
assert.match(replies.at(-1), /máximo de 20/)
assert.equal(writes, 23)

const scopedChat = {}
await handler({
  chat: groupId,
  isGroup: true,
  quoted: sticker,
}, { conn, command: 'add', text: 'reaccion scoped phrase', usedPrefix: '%', chat: scopedChat })
assert.equal(scopedChat.stickerReactions[0].phrase, 'scoped phrase')
assert.equal(global.db.data.chats[groupId].stickerReactions.some((rule) => rule.phrase === 'scoped phrase'), false)

scopedChat.stickerReactions = [{
  phrase: 'Qué tal',
  data: 'AA==',
  animated: false,
}]
const before = handler.before
const repliesBeforeNonMatch = replies.length
await before({ chat: groupId, isGroup: true, text: 'Qué tal extra', key: {} }, { conn, chat: scopedChat })
assert.equal(replies.length, repliesBeforeNonMatch)

const originalConsoleError = console.error
console.error = () => {}
try {
  await before({
    chat: groupId,
    isGroup: true,
    text: 'QUE TAL',
    key: { remoteJid: groupId, id: 'message-id' },
  }, { conn, chat: scopedChat })
} finally {
  console.error = originalConsoleError
}
assert.match(replies.at(-1), /No pude enviar la reacción/)

console.log('tools-sticker-reacciones: ok')
