import assert from 'node:assert/strict'
import test, { after } from 'node:test'
import { fileURLToPath } from 'node:url'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import menu from '../plugins/main-menu.js'
import anime from '../plugins/anime-reactions.js'
import adult from '../plugins/tools-nsfw-reactions.js'
import { resolveGif } from '../lib/anime-reactions.js'
import { nsfwMedia, sfwMedia } from '../lib/anime-reaction-media.js'
import { checkBirthdays, rememberMembers } from '../lib/birthdays.js'
import owners from '../plugins/owner-management.js'
import { getAdditionalOwners, getAllOwnerNumbers } from '../lib/owner-management.js'

const cwd = process.cwd()
const dir = mkdtempSync(join(tmpdir(), 'joa-test-'))
process.chdir(dir)
process.env.MUDAE_DATA_DIR = dir
process.env.MUDAE_CATALOG_FILE = join(dir, 'catalog.json')
process.env.BOT_ADDITIONAL_OWNERS_FILE = join(dir, 'owners.json')
process.env.EVOGB_API_KEY = 'test'
const originalFetch = global.fetch
after(() => {
  global.fetch = originalFetch
  process.chdir(cwd)
  rmSync(dir, { recursive: true, force: true })
})

const chat = '120363000000000001@g.us'
const sender = '5491100000001@s.whatsapp.net'
const target = '5491100000002@s.whatsapp.net'
const lid = '123456789012345@lid'
const bot = '5491100000003@s.whatsapp.net'
const m = { chat, sender, isGroup: true, key: { id: 'test' }, mentionedJid: [] }
const sent = []
const conn = {
  user: { id: bot, jid: bot },
  decodeJid: id => id,
  pushMessage: async () => {},
  getName: async () => 'Demo',
  reply: async (id, text) => sent.push({ text }),
  sendMessage: async (id, content) => sent.push(content),
}
global.conn = conn
global.ownerPrincipal = sender.split('@')[0]
global.configuredOwnerNumbers = [global.ownerPrincipal]
global.db = { data: { users: {}, settings: {}, chats: {} } }
global.botname = 'JOA'
const ctx = { conn, usedPrefix: '%' }

test('los menús incluyen todas las reacciones y respetan la configuración del grupo', async () => {
  for (const [section, plugin] of [['anime', anime], ['nsfw', adult]]) {
    await menu({ ...m, text: '%menu ' + section }, { ...ctx, args: [section], chat: { nsfw: true } })
    const text = sent.at(-1).text
    for (const command of plugin.command) assert.ok(text.includes('%' + command), command + ' en ' + text.slice(0, 160))
    assert.doesNotMatch(text, /evogb/i)
  }
  await menu({ ...m, text: '%menu nsfw' }, { ...ctx, args: ['nsfw'], chat: { nsfw: false } })
  assert.match(sent.at(-1).text, /desactivado/)
})

test('fallback, validación y caché de las API sin red', async () => {
  const calls = []
  global.fetch = async (url, options) => {
    assert.ok(options.signal)
    calls.push(url)
    if (url.includes('waifu.pics')) return new Response('', { status: 429 })
    if (url.includes('nekos.best')) return new Response('malformed')
    if (url.includes('otakugifs')) return Response.json({ url: 'https://example.org/test.mp4' })
    return new Response('test', { headers: { 'content-type': 'video/mp4' } })
  }
  for (let i = 0; i < 2; i++) assert.equal(await resolveGif('poke'), 'https://example.org/test.mp4')
  assert.equal(calls.length, 4)
  global.fetch = async () => new Response('wrong', { headers: { 'content-type': 'text/html' } })
  await assert.rejects(resolveGif('shrug'), /Ningún proveedor/)
})

test('MP4 con tipo genérico en ambos catálogos, sin consultar otras API', async () => {
  const header = Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex')
  for (const [command, handler, urls] of [
    ['suckboobs', adult, nsfwMedia.suckboobs],
    ['fuck', adult, nsfwMedia.fuck],
    ['sonreir', anime, sfwMedia.smile],
  ]) {
    const calls = []
    global.fetch = async url => {
      calls.push(url)
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(header.subarray(0, 5))
          controller.enqueue(header.subarray(5))
          controller.enqueue(Buffer.alloc(128))
          controller.close()
        },
      })
      return new Response(body, { headers: { 'content-type': 'application/octet-stream' } })
    }
    await handler({ ...m, mentionedJid: [target] }, { ...ctx, command })
    const payload = sent.at(-1)
    assert.equal(payload.mimetype, 'video/mp4')
    assert.equal(payload.gifPlayback, true)
    assert.ok(urls.includes(payload.video.url))
    assert.deepEqual(calls, [payload.video.url])
    assert.deepEqual(payload.mentions, [sender, target])
  }
})

test('un archivo inválido con extensión mp4 da paso al siguiente enlace del JSON', async () => {
  const calls = []
  global.fetch = async url => {
    calls.push(url)
    return calls.length === 1
      ? new Response('<html>error</html>', { headers: { 'content-type': 'application/octet-stream' } })
      : new Response('test', { headers: { 'content-type': 'video/mp4' } })
  }
  const url = await resolveGif('kiss')
  assert.equal(calls.length, 2)
  assert.ok(calls.every(item => sfwMedia.kiss.includes(item)))
  assert.equal(url, calls[1])
})

test('cita antes que mención, GIF como MP4, reacciones y errores', async () => {
  const reactions = []
  const msg = { ...m, quoted: { sender: Promise.resolve(target) }, mentionedJid: Promise.resolve([lid]), react: async emoji => reactions.push(emoji) }
  global.fetch = async () => new Response('test', { headers: { 'content-type': 'video/mp4' } })
  await anime(msg, { ...ctx, command: 'bofetada' })
  const payload = sent.at(-1)
  assert.equal(payload.gifPlayback, true)
  assert.match(payload.caption, /le dio una bofetada a @5491100000002/)
  assert.deepEqual(payload.mentions, [sender, target])
  assert.deepEqual(reactions, ['⏳', '✅'])
  global.fetch = async () => new Response('', { status: 404 })
  await anime(msg, { ...ctx, command: 'saludar' })
  assert.match(sent.at(-1).text, /No se pudo traer el GIF/)
  assert.equal(reactions.at(-1), '❌')
})

test('conversión real de un GIF de prueba a MP4 con FFmpeg', async () => {
  const { default: sharp } = await import('sharp')
  const gif = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#3498db' } }).gif().toBuffer()
  global.fetch = async () => new Response(gif, { headers: { 'content-type': 'image/gif' } })
  await anime(m, { ...ctx, command: 'abrazar' })
  const payload = sent.at(-1)
  assert.equal(payload.gifPlayback, true)
  assert.equal(payload.video.subarray(4, 8).toString(), 'ftyp')
})

test('imágenes como archivo para respuestas anidadas o de texto', async () => {
  for (const command of ['hentai', 'yuri', 'furro', 'yuri2']) {
    const handler = adult.command.includes(command) ? adult : (await import(`../plugins/tools-nsfw-${command}.js`)).default
    const url = 'https://example.org/image.jpg'
    global.fetch = async input => String(input) === url
      ? new Response('test', { headers: { 'content-type': 'image/jpeg' } })
      : command.includes('yuri') ? new Response(url) : Response.json({ data: [{ result: [url] }] })
    await handler(m, { ...ctx, command })
    assert.deepEqual(sent.at(-1).image, { url })
    assert.doesNotMatch(sent.at(-1).caption, /https|evogb/i)
  }
})

test('cumpleaños en Argentina, 15 días inclusive, alias y duplicados', async () => {
  const now = Date.parse('2026-12-19T01:00Z')
  const day = 86400000
  const member = { id: lid, phoneNumber: sender }
  const socket = { ...conn, groupFetchAllParticipating: async () => ({ [chat]: { participants: [member] } }) }
  const data = { users: {
    [sender]: { birth: '18 de diciembre de 2000' }, [lid]: { birth: '18/12/2000' },
    [target]: { birth: '18/12/2000' }, [bot]: { birth: '18/12/2000' },
  } }
  rememberMembers(data, chat, [target], now - 15 * day)
  rememberMembers(data, chat, [bot], now - 15 * day - 1)
  sent.length = 0
  await checkBirthdays([socket, { ...socket }], data, now)
  await checkBirthdays([socket], structuredClone(data), now)
  assert.deepEqual(sent.map(x => x.mentions[0]).sort(), [sender, target])
})

test('los mensajes anteriores permiten saludar a exintegrantes sin extender el plazo', async () => {
  const now = Date.parse('2026-12-18T15:00Z')
  const at = now - 14 * 86400000
  global.__antideleteMessages = new Map([['test', { chat, sender: lid, key: { senderPn: sender }, timestamp: at }]])
  const data = { users: { [sender]: { birth: '18 de diciembre de 2000' } } }
  const socket = { ...conn, groupFetchAllParticipating: async () => ({ [chat]: { participants: [] } }) }
  sent.length = 0
  await checkBirthdays([socket], data, now)
  assert.deepEqual(sent[0].mentions, [sender])
  assert.equal(data.birthdays[chat].recent[sender].at, at)
})

test('owner temporal, número, permisos y borrado total', async () => {
  const run = (command, text, isPrimaryOwner = true, msg = m) => owners(msg, { ...ctx, command, text, isPrimaryOwner, participants: [{ id: lid, phoneNumber: target }] })
  sent.length = 0
  const start = Date.now()
  await run('addowner', '@123456789012345 1:00', true, { ...m, mentionedJid: Promise.resolve([lid]) })
  assert.equal(sent.length, 1)
  const [owner] = await getAdditionalOwners()
  assert.equal(owner.number, target.split('@')[0])
  assert.ok(owner.expiresAt >= start + 3600000 && owner.expiresAt <= Date.now() + 3600000)
  await run('addowner', '00:30', true, { ...m, quoted: { sender: Promise.resolve(target) } })
  assert.ok((await getAdditionalOwners())[0].expiresAt <= Date.now() + 1800000)
  await run('addowner', '5491100000003 00:20')
  await run('addowner', '5491100000004 00:90')
  await run('delowner', 'all', false)
  assert.equal((await getAdditionalOwners()).length, 2)
  await run('delowner', 'all')
  assert.deepEqual(await getAllOwnerNumbers(), [global.ownerPrincipal])
})

test('fichas con mascota y espera persistente por grupo', async () => {
  const character = { id: 'test', name: 'Goku', album: 'Demo', imageUrl: 'https://example.org/image.jpg' }
  const groupFile = join(dir, 'group-' + createHash('sha256').update(chat).digest('hex') + '.json')
  writeFileSync(process.env.MUDAE_CATALOG_FILE, JSON.stringify({ albums: ['Demo'], characters: [character] }))
  writeFileSync(groupFile, JSON.stringify({
    enabled: true, groupId: chat, characters: [{ ...character, owner: lid }],
    users: { [lid]: { mascots: [{ characterId: 'test', emoji: '🐾' }] } },
  }))
  const { default: mudae } = await import('../plugins/mudae.js')
  const run = (command, text, isAdmin = true) => mudae(m, {
    ...ctx, command, text, isAdmin, groupMetadata: { participants: [{ id: lid, phoneNumber: target }] },
  })
  for (const command of ['vp', 'infopj']) {
    await run(command, 'Goku')
    const payload = sent.at(-1)
    assert.match(payload.caption || payload.text, /Mascota de @5491100000002/)
    assert.deepEqual(payload.mentions, [target])
    assert.equal((payload.caption || payload.text).split('@5491100000002').length, 2)
  }
  await run('edit', 'tiempo impg + bajar')
  assert.equal(JSON.parse(readFileSync(groupFile)).imageCooldownMs, 80000)
  await run('edit', 'tiempo imgp + subir')
  assert.equal(JSON.parse(readFileSync(groupFile)).imageCooldownMs, 90000)
})

test('el despachador real bloquea NSFW antes de descargar y responde una sola vez', async () => {
  global.opts = { noprint: true }
  global.prefix = /^%/
  global.__filename = fileURLToPath
  global.__handlerFileWatcher = true
  global.plugins = { 'tools-nsfw-reactions.js': adult, 'owner-management.js': owners,
    'owner-addremove.js': (await import('../plugins/owner-addremove.js')).default }
  global.db.data.chats[chat] = { nsfw: false }
  const { handler } = await import('../handler.js')
  let requests = 0
  global.fetch = async () => { requests++ }
  for (const command of ['%lewd', '%yuri', '%addowner 5491100000002 1:00']) {
    sent.length = 0
    await handler.call(conn, { type: 'notify', messages: [{
      key: { remoteJid: chat, participant: sender, id: 'test-' + command },
      message: { conversation: command },
    }] })
    assert.equal(sent.length, 1, command)
    assert.match(sent[0].text, command.includes('owner') ? /1:00/ : /desactivado/)
  }
  assert.equal(requests, 0)

  const routed = []
  for (const name of ['anime-reactions.js', 'group-kick.js']) {
    global.plugins[name] = Object.assign(async () => routed.push(name), { command: ['kick'] })
  }
  for (const command of ['%kick @1234', '%kick + @1234']) {
    await handler.call(conn, { type: 'notify', messages: [{
      key: { remoteJid: chat, participant: sender, id: 'test-' + command },
      message: { conversation: command },
    }] })
  }
  assert.deepEqual(routed, ['anime-reactions.js', 'group-kick.js'])
})
