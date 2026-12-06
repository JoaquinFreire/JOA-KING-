import assert from 'node:assert/strict'
import test from 'node:test'
import { extractLinks, isBotOwnedLink } from '../lib/group-link-filter.js'
import { getStickerKind } from '../lib/sticker-moderation.js'
import { enableSoundStickerProtocol } from '../lib/sound-sticker.js'
import { proto } from '@whiskeysockets/baileys'
import { before as antiLinkBefore } from '../plugins/_antilink.js'
import { before as antiStickerBefore } from '../plugins/_antisticker.js'
import optionsHandler from '../plugins/_options.js'

test('classifies regular and animated stickers as simple', () => {
  assert.equal(getStickerKind({ stickerMessage: { mimetype: 'image/webp' } }), 'simple')
  assert.equal(getStickerKind({
    ephemeralMessage: {
      message: { stickerMessage: { mimetype: 'image/webp' } },
    },
  }), 'simple')
  assert.equal(getStickerKind({ imageMessage: {} }), null)
})

test('finds audio stickers in both supported message layouts', () => {
  assert.equal(getStickerKind({
    stickerMessage: { audioMessage: { seconds: 2 } },
  }), 'audio')
  assert.equal(getStickerKind({
    soundStickerMessage: {
      message: { stickerMessage: { audioMessage: { seconds: 2 } } },
    },
  }), 'audio')
})

test('decodes an audio sticker wrapper before moderation reads it', () => {
  enableSoundStickerProtocol()
  const wrapperBytes = proto.Message.encode({
    soundStickerMessage: {
      message: { stickerMessage: { audioMessage: { seconds: 2, mimetype: 'audio/ogg' } } },
    },
  }).finish()
  assert.equal(getStickerKind(proto.Message.decode(wrapperBytes)), 'audio')

  const stickerBytes = proto.Message.encode({
    stickerMessage: { audioMessage: { seconds: 2, mimetype: 'audio/ogg' } },
  }).finish()
  assert.equal(getStickerKind(proto.Message.decode(stickerBytes)), 'audio')
})

test('extracts protocol, www, bare-domain, and WhatsApp invite links', () => {
  const links = extractLinks('https://outside.example/path, www.other.example example.net chat.whatsapp.com/abc123')
  assert.deepEqual(links.map(({ hostname }) => hostname), [
    'outside.example',
    'www.other.example',
    'example.net',
    'chat.whatsapp.com',
  ])
})

test('allows only configured bot links, the bot contact, and this group invite', () => {
  const settings = {
    officialLinks: ['https://bot.example/help'],
    groupInviteCode: 'thisGroup',
    botNumber: '5493512345678:4@s.whatsapp.net',
  }
  assert.equal(isBotOwnedLink('https://bot.example/help/', settings), true)
  assert.equal(isBotOwnedLink('https://wa.me/5493512345678', settings), true)
  assert.equal(isBotOwnedLink('https://api.whatsapp.com/send?phone=%2B5493512345678', settings), true)
  assert.equal(isBotOwnedLink('https://api.whatsapp.com/send?phone=5493510000000', settings), false)
  assert.equal(isBotOwnedLink('https://chat.whatsapp.com/thisGroup', settings), true)
  assert.equal(isBotOwnedLink('https://chat.whatsapp.com/otherGroup', settings), false)
  assert.equal(isBotOwnedLink('http://bot.example/help', settings), false)
  assert.equal(isBotOwnedLink('https://bot.example:8443/help', settings), false)
  assert.equal(isBotOwnedLink('https://outside.example', settings), false)
})

test('antisticker mode deletes only the selected sticker category', async () => {
  const deleted = []
  const conn = { sendMessage: async (...args) => deleted.push(args) }
  const makeMessage = (message, id) => ({
    isGroup: true,
    chat: 'group@g.us',
    key: { id, remoteJid: 'group@g.us' },
    message,
  })

  const cases = [
    { mode: 'audio', kind: 'audio', shouldDelete: true },
    { mode: 'audio', kind: 'simple', shouldDelete: false },
    { mode: 'simple', kind: 'simple', shouldDelete: true },
    { mode: 'simple', kind: 'audio', shouldDelete: false },
    { mode: 'all', kind: 'simple', shouldDelete: true },
    { mode: 'all', kind: 'audio', shouldDelete: true },
  ]
  for (const [index, { mode, kind, shouldDelete }] of cases.entries()) {
    const beforeCount = deleted.length
    await antiStickerBefore(makeMessage({
      stickerMessage: kind === 'audio' ? { audioMessage: {} } : {},
    }, `sticker-${index}`), {
      conn,
      chat: { antiStickerMode: mode },
      isBotAdmin: true,
    })
    assert.equal(deleted.length === beforeCount + 1, shouldDelete)
  }
  assert.equal(deleted.length, 4)
})

test('antisticker commands switch all/audio/simple modes and turn them off', async () => {
  const originalDb = global.db
  global.db = { write: async () => {} }
  const chat = { antiStickerMode: 'off' }
  const replies = []
  const context = {
    conn: {
      user: { jid: 'bot@s.whatsapp.net' },
      reply: async (...args) => replies.push(args),
    },
    usedPrefix: '%',
    isOwner: false,
    isROwner: false,
    isAdmin: true,
    isBotAdmin: true,
    chat,
  }
  const message = { isGroup: true, chat: 'group@g.us' }
  const run = (command, args) => optionsHandler(message, { ...context, command, args })

  try {
    await run('on', ['antisticker', 'audio'])
    assert.equal(chat.antiStickerMode, 'audio')
    await run('on', ['antisticker'])
    assert.equal(chat.antiStickerMode, 'all')
    await run('off', ['antisticker', 'audio'])
    assert.equal(chat.antiStickerMode, 'simple')
    await run('off', ['antisticker'])
    assert.equal(chat.antiStickerMode, 'off')
    chat.antiLink = false
    await run('on', ['antienlace'])
    assert.equal(chat.antiLink, true)
    await run('off', ['antilink'])
    assert.equal(chat.antiLink, false)
    assert.equal(replies.length, 6)
  } finally {
    if (originalDb === undefined) delete global.db
    else global.db = originalDb
  }
})

test('antilink deletes external links but keeps a configured bot link', async () => {
  const deleted = []
  const conn = {
    user: { id: '5493512345678@s.whatsapp.net' },
    groupInviteCode: async () => 'thisGroup',
    sendMessage: async (...args) => deleted.push(args),
  }
  const makeMessage = (text, id) => ({
    isGroup: true,
    chat: 'group@g.us',
    key: { id, remoteJid: 'group@g.us' },
    text,
  })
  const context = { conn, chat: { antiLink: true }, isBotAdmin: true }

  await antiLinkBefore(makeMessage('Visit example.net', 'external'), context)
  await antiLinkBefore(makeMessage('https://whatsapp.com/channel/0029Vb64nWqLo4hb8cuxe23n', 'official'), context)
  await antiLinkBefore(makeMessage('https://whatsapp.com/channel/0029Vb64nWqLo4hb8cuxe23n and outside.example', 'mixed'), context)
  await antiLinkBefore(makeMessage('https://chat.whatsapp.com/thisGroup', 'group-invite'), context)

  assert.equal(deleted.length, 2)
  assert.equal(deleted[0][1].delete.id, 'external')
  assert.equal(deleted[1][1].delete.id, 'mixed')
})
