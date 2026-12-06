import assert from 'node:assert/strict'
import test from 'node:test'
import { buildAntiStickerShareBundle } from '../scripts/antisticker-share-bundle.js'
import antistickerPlugin from '../sharecodes/antisticker.js'
import sharecodeHandler from '../plugins/owner-sharecode.js'

const antistickerBefore = antistickerPlugin.before

test('sharecode bundle includes all antisticker modes', async () => {
  const bundle = await buildAntiStickerShareBundle()
  const source = bundle.toString('utf8')
  assert.match(source, /soundStickerMessage/)
  assert.match(source, /audioMessage/)
  assert.match(source, /'all', 'audio', 'simple'/)
})

test('sharecode antisticker sends the standalone plugin', async () => {
  const sent = []
  await sharecodeHandler(
    { chat: 'group@g.us' },
    {
      conn: { sendMessage: async (...args) => sent.push(args) },
      text: 'antisticker',
      usedPrefix: '%',
    },
  )
  assert.equal(sent[0][1].fileName, 'antisticker.js')
  assert.match(sent[0][1].caption, /audio/)
})

test('shared antisticker only deletes matching audio stickers', async () => {
  const deleted = []
  const context = {
    conn: { sendMessage: async (...args) => deleted.push(args) },
    chat: { antiStickerMode: 'audio' },
    isBotAdmin: true,
  }
  const makeMessage = (message, id) => ({
    isGroup: true,
    chat: 'group@g.us',
    key: { id },
    message,
  })

  await antistickerBefore(makeMessage({
    soundStickerMessage: {
      message: { stickerMessage: { audioMessage: {} } },
    },
  }, 'audio'), context)
  await antistickerBefore(makeMessage({ stickerMessage: {} }, 'simple'), context)

  assert.equal(deleted.length, 1)
  assert.equal(deleted[0][1].delete.id, 'audio')
})

test('shared plugin exposes audio mode commands', async () => {
  const originalDb = global.db
  global.db = { write: async () => {} }
  const chat = { antiStickerMode: 'off' }
  try {
    await antistickerPlugin(
      { isGroup: true, chat: 'group@g.us' },
      {
        conn: { reply: async () => {} },
        command: 'on',
        args: ['antisticker', 'audio'],
        chat,
        isAdmin: true,
        isOwner: false,
        isROwner: false,
      },
    )
    assert.equal(chat.antiStickerMode, 'audio')
  } finally {
    if (originalDb === undefined) delete global.db
    else global.db = originalDb
  }
})
