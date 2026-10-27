import assert from 'node:assert/strict'

const userPhone = '5491222222222@s.whatsapp.net'
const userLid = '207511361687632@lid'
const group = '120363000000000001@g.us'
const replies = []
global.owner = ['5493513117202']
global.db = {
  data: {
    users: {},
    chats: {},
  },
  async write() {},
}

const { default: bannedHandler } = await import('../plugins/owner-banned.js')
const conn = {
  user: {
    jid: '5493513117202@s.whatsapp.net',
    lid: '100000000000000@lid',
  },
  async groupMetadata() {
    return {
      participants: [{
        id: userLid,
        jid: userPhone,
        lid: userLid,
        phoneNumber: userPhone.split('@')[0],
      }],
    }
  },
  async getName() {
    return undefined
  },
  async reply(_chat, text) {
    replies.push(text)
    return text
  },
}

const commandMessage = (id, overrides = {}) => ({
  chat: group,
  sender: '5493513117202@s.whatsapp.net',
  key: { id },
  isGroup: true,
  mentionedJid: [],
  async react() {},
  async reply(text) {
    replies.push(text)
    return text
  },
  ...overrides,
})
const runCommand = (m, command, text = '') => bannedHandler(m, {
  conn,
  command,
  text,
  usedPrefix: '%',
  args: text ? text.split(/\s+/) : [],
  isROwner: true,
  isOwner: false,
  isAdmin: false,
  isGroup: true,
})

await runCommand(commandMessage('ban-quoted', { quoted: { sender: userLid } }), 'ban')
assert.equal(global.db.data.users[userPhone].banned, true, 'ban debe guardar el alias telefónico del usuario citado')
assert.equal(global.db.data.users[userLid].banned, true, 'ban debe conservar también el alias LID')
assert.match(replies.at(-1), /\+5491222222222 ya no podrá usar/)
assert.doesNotMatch(replies.at(-1), /undefined/)

const recordsBeforeInvalidBan = Object.keys(global.db.data.users).length
await runCommand(commandMessage('ban-invalid'), 'ban', 'pan')
assert.equal(Object.keys(global.db.data.users).length, recordsBeforeInvalidBan, 'un texto que no es un número no debe crear un usuario baneado')
assert.match(replies.at(-1), /destino debe ser una mención/)

await runCommand(commandMessage('ban-list'), 'list', 'ban')
assert.match(replies.at(-1), /Usuarios Baneados • Total: 1/)
assert.equal(replies.at(-1).match(/\+5491222222222/g)?.length, 1, 'list ban debe colapsar las claves LID y teléfono del mismo usuario')

console.log('Todos los tests de ban pasaron')
