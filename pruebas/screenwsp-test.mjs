import assert from 'node:assert/strict'
import Jimp from 'jimp'
import { default as handler, renderGroupSnapshot } from '../plugins/tools-screenwsp.js'
import { buildScreenwHtml, closeScreenwBrowser } from '../lib/screenw-renderer.js'

const group = '120363000000000001@g.us'
const messages = Array.from({ length: 12 }, (_, index) => ({
  sender: `${5491111111111 + index}@s.whatsapp.net`,
  name: `Persona ${index + 1}`,
  text: `Mensaje ${index + 1}`,
  timestamp: 1_760_000_000 + index * 60,
  time: '12:34',
  colorIndex: index,
}))
const screenshot = await renderGroupSnapshot({
  title: 'Grupo de prueba',
  participantCount: 24,
  messages,
  now: new Date('2026-10-14T12:00:00.000Z'),
})
assert.equal(screenshot.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
const rendered = await Jimp.read(screenshot)
assert.equal(rendered.bitmap.width, 720)
assert.ok(rendered.bitmap.height >= 980)

const formattedHtml = await buildScreenwHtml({
  title: '<Grupo>',
  participants: [{ id: 'sender', name: 'Ana' }],
  messages: [{
    sender: 'sender',
    name: 'Ana',
    text: 'Hola \uE000Ana\uE001 *negrita* <script>',
    timestamp: 1_760_000_000,
    sticker: 'data:image/webp;base64,AAAA',
    reply: { name: 'Juan', text: 'Foto citada', kind: 'image', image: 'data:image/jpeg;base64,AAAA' },
  }],
  theme: 'dark',
  generated_at: '2026-10-14T12:00:00.000Z',
})
assert.match(formattedHtml, /data-theme="dark"/)
assert.match(formattedHtml, /&lt;Grupo&gt;/)
assert.match(formattedHtml, /<span class="mention">@Ana<\/span>/)
assert.match(formattedHtml, /<strong>negrita<\/strong>/)
assert.match(formattedHtml, /class="quote-thumb"/)
assert.match(formattedHtml, /class="sticker"/)
assert.doesNotMatch(formattedHtml, /<script>/)

const sent = []
const replies = []
const conn = {
  chats: {
    [group]: {
      subject: 'Grupo de prueba',
      metadata: { subject: 'Grupo de prueba', participants: Array.from({ length: 24 }, (_, index) => ({ id: `${index}@s.whatsapp.net` })) },
      messages: Object.fromEntries([
        ...messages.map((message, index) => [`MSG-${index}`, {
          key: { remoteJid: group, participant: message.sender, fromMe: false },
          pushName: message.name,
          messageTimestamp: message.timestamp,
          message: { conversation: message.text },
        }]),
        ['OUTGOING', {
          key: { remoteJid: group, participant: '5491111111111@s.whatsapp.net', fromMe: true },
          pushName: 'Bot',
          messageTimestamp: 1_760_001_020,
          message: { conversation: 'Respuesta reciente del bot' },
        }],
        ['CURRENT', {
          key: { remoteJid: group, participant: messages[0].sender, fromMe: false },
          messageTimestamp: 1_760_001_030,
          message: { conversation: '.screenwsp' },
        }],
      ]),
    },
  },
  groupMetadata: async () => ({ subject: 'Grupo de prueba', participants: Array(24).fill({}) }),
  sendMessage: async (chat, content, options) => sent.push({ chat, content, options }),
  reply: async (chat, text) => replies.push({ chat, text }),
}

await handler({
  chat: group,
  sender: messages[0].sender,
  id: 'CURRENT',
}, { conn, groupMetadata: conn.chats[group].metadata })
assert.equal(replies.length, 0)
assert.equal(sent.length, 1)
assert.equal(sent[0].chat, group, 'la vista debe enviarse al mismo grupo')
assert.ok(Buffer.isBuffer(sent[0].content.image))
assert.match(sent[0].content.caption, /últimos mensajes/)
assert.match(sent[0].content.caption, /últimos mensajes recibidos por el bot/)

process.env.SCREENWSP_PYTHON = 'python-is-not-used'
await handler({ chat: group, sender: messages[0].sender, id: 'CURRENT' }, {
  conn,
  groupMetadata: conn.chats[group].metadata,
  text: 'video dark',
})
assert.equal(sent.length, 2)
assert.ok(Buffer.isBuffer(sent[1].content.video))
assert.equal(sent[1].content.video.toString('ascii', 4, 8), 'ftyp', 'el modo video debe generar un MP4')
assert.equal(sent[1].content.mimetype, 'video/mp4')

await handler({ chat: '5491111111111@s.whatsapp.net', sender: messages[0].sender }, { conn })
assert.match(replies.at(-1).text, /solo funciona en grupos/)

await closeScreenwBrowser()
console.log('Todos los tests de screenwsp pasaron')
