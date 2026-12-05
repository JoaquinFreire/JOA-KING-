import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const originalDataDirectory = process.env.MUDAE_DATA_DIR
const originalCatalogFile = process.env.MUDAE_CATALOG_FILE
const originalDatabase = global.db
const originalRandom = Math.random
const dataDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'joa-king-forward-test-'))
const group = '120363000000000099@g.us'
const user = '5491111111111@s.whatsapp.net'
const bot = '5493513117202@s.whatsapp.net'

try {
  process.env.MUDAE_DATA_DIR = dataDirectory
  process.env.MUDAE_CATALOG_FILE = path.join(dataDirectory, 'catalog.json')
  const character = {
    id: 'forward-test-character',
    name: 'Personaje de prueba',
    album: 'Pruebas',
    value: 100,
    imageUrl: 'https://example.com/character.jpg',
    owner: null,
  }
  await fs.writeFile(process.env.MUDAE_CATALOG_FILE, JSON.stringify({
    version: 1,
    albums: ['Pruebas'],
    characters: [character],
    pendingImageCharacters: [],
    deletedCharacterIds: [],
  }))
  const stateFile = path.join(
    dataDirectory,
    `group-${crypto.createHash('sha256').update(group).digest('hex')}.json`,
  )
  await fs.writeFile(stateFile, JSON.stringify({
    groupId: group,
    enabled: true,
    albums: ['Pruebas'],
    characters: [character],
    users: {},
    voteCooldowns: { [user]: Date.now() + 60_000 },
  }))

  global.db = {
    data: {
      settings: {
        newsletterMessageChannel: {
          jid: '120363000000000001@newsletter',
          name: 'Canal de prueba',
        },
      },
    },
  }
  const { default: mudae } = await import('../plugins/mudae.js')
  const sent = []
  const conn = {
    user: { jid: bot },
    ev: { on() {} },
    getName: async (jid) => jid.split('@')[0],
    sendMessage: async (jid, content, options) => {
      const result = { key: { id: 'RW-1', remoteJid: jid } }
      sent.push({ jid, content, options, result })
      return result
    },
    reply: async (jid, text) => ({ jid, text }),
    decodeJid: (jid) => jid,
  }
  Math.random = () => 0.5
  await mudae({
    chat: group,
    sender: user,
    pushName: 'Prueba',
    isGroup: true,
    mentionedJid: [],
  }, {
    conn,
    command: 'rw',
    text: '',
    usedPrefix: '%',
    isOwner: false,
    isROwner: false,
    isAdmin: false,
    groupMetadata: { subject: 'Grupo de prueba', participants: [{ id: user }] },
  })

  assert.equal(sent.length, 1)
  assert.ok(sent[0].content.image)
  assert.equal(sent[0].content.contextInfo.isForwarded, true)
  assert.equal(sent[0].content.contextInfo.forwardedNewsletterMessageInfo.newsletterJid, '120363000000000001@newsletter')
  assert.equal(sent[0].content.contextInfo.forwardedNewsletterMessageInfo.newsletterName, 'Canal de prueba')
} finally {
  Math.random = originalRandom
  if (originalDatabase === undefined) delete global.db
  else global.db = originalDatabase
  if (originalDataDirectory === undefined) delete process.env.MUDAE_DATA_DIR
  else process.env.MUDAE_DATA_DIR = originalDataDirectory
  if (originalCatalogFile === undefined) delete process.env.MUDAE_CATALOG_FILE
  else process.env.MUDAE_CATALOG_FILE = originalCatalogFile
  await fs.rm(dataDirectory, { recursive: true, force: true })
}

console.log('El RW de Mudae incluye la atribución del canal configurado')
