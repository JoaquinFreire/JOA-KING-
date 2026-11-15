import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'joa-king-spells-'))
process.env.MUDAE_DATA_DIR = dataDir
process.env.MUDAE_CATALOG_FILE = path.join(dataDir, 'catalog.json')
const { default: handler, MUDAE_CONFIG } = await import('../plugins/mudae.js')

const group = (n) => `1203639900000000${String(n).padStart(2, '0')}@g.us`
const owner = '5491111111111@s.whatsapp.net'
const target = '5491222222222@s.whatsapp.net'
const baseCharacters = [
  { id: 'source-value', name: 'Source', album: 'Dragon Ball', value: 500, imageUrl: 'https://example.test/source.jpg', owner: null },
  { id: 'receiver-value', name: 'Receiver', album: 'Dragon Ball', value: 1000, imageUrl: 'https://example.test/receiver.jpg', owner },
  { id: 'wished-character', name: 'Wish', album: 'Dragon Ball', value: 900, imageUrl: 'https://example.test/wish.jpg', owner: null },
]
const catalog = { version: 1, albums: ['Dragon Ball'], characters: baseCharacters, pendingCharacterSuggestions: [], pendingAlbumSuggestions: [], pendingImageCharacters: [] }
await fs.writeFile(process.env.MUDAE_CATALOG_FILE, JSON.stringify(catalog))
const fileFor = (id) => path.join(dataDir, `group-${crypto.createHash('sha256').update(id).digest('hex')}.json`)
const stateFor = async (id, overrides = {}) => {
  const state = {
    groupId: id,
    enabled: true,
    albums: ['Dragon Ball'],
    characters: structuredClone(baseCharacters),
    users: { [owner]: { wishlist: ['wished-character'] } },
    activeRolls: [],
    rollCounts: {}, rollCooldowns: {}, claimCounts: {}, claimCooldowns: {},
    bonusClaimCredits: {}, wallets: { [owner]: 5 }, extraRollCapacity: {}, spellHolders: {},
    spellClaimCredits: {}, stolenClaimCredits: {}, rwCurses: {}, voteCooldowns: {},
    ...overrides,
  }
  await fs.writeFile(fileFor(id), JSON.stringify(state))
  return state
}
const readState = async (id) => JSON.parse(await fs.readFile(fileFor(id), 'utf8'))
const sent = []
const replies = []
let messageId = 0
const conn = {
  user: { jid: '5493513117202@s.whatsapp.net' },
  sendMessage: async (jid, content) => {
    sent.push({ jid, content })
    return { key: { id: `SPEL-${++messageId}`, remoteJid: jid } }
  },
  reply: async (jid, text) => { replies.push(text); return text },
  getName: async (jid) => jid.split('@')[0],
  decodeJid: (jid) => jid,
}
const run = (id, sender, command, text = '', mentions = []) => handler({ chat: id, sender, isGroup: true, mentionedJid: mentions }, {
  conn, command, text, usedPrefix: '%', isOwner: false, isROwner: false, isAdmin: false,
})
const claimCard = async (id, spellId, number, overrides = {}) => {
  await stateFor(id, { activeRolls: [{ messageId: `SPELL-${number}`, characterId: spellId, expiresAt: Date.now() + 60_000 }], ...overrides })
  await handler.processReaction(conn, {
    key: { remoteJid: id, id: `SPELL-${number}` },
    reaction: { text: '❤️', key: { participant: owner } },
  })
}

try {
  assert.equal(MUDAE_CONFIG.ROLL_LIMIT, 3)
  assert.equal(MUDAE_CONFIG.KIOSK_PRICES.extraRolls, 400)
  assert.equal(MUDAE_CONFIG.EXTRA_CLAIM_IMAGE_THRESHOLD, 25)

  const cards = [
    ['spell-boleto-rw', 1], ['spell-reclamo-extra', 2], ['spell-radar-deseo', 3],
    ['spell-robarclaim', 4], ['spell-recompensa-claim', 5], ['spell-robarvalor', 6],
    ['spell-anticlaim', 7], ['spell-iman-album', 8], ['spell-robarmoneda', 9], ['spell-embrujar', 10],
  ]
  for (const [id, n] of cards) {
    const groupId = group(n)
    const extraRolls = id === 'spell-embrujar'
      ? [{ messageId: `SPELL-${n}`, characterId: id, expiresAt: Date.now() + 60_000 }, { messageId: 'CURSED-ROLL', characterId: 'wished-character', expiresAt: Date.now() + 60_000 }]
      : undefined
    await claimCard(groupId, id, n, id === 'spell-boleto-rw' ? {
      rollCounts: { [owner]: 5 }, rollCooldowns: { [owner]: Date.now() + 30 * 60 * 1000 },
    } : extraRolls ? { activeRolls: extraRolls } : {})
    const state = await readState(groupId)
    assert.equal(state.spellHolders[id].jid, owner, `${id} se activa al reclamar la carta`)
    assert.equal(state.wallets[owner], 0, `${id} cuesta cinco monedas al reclamarla`)
    assert.equal(state.activeRolls.some((roll) => roll.characterId === id), false, `${id} deja de estar en el RW activo`)
    const duration = id === 'spell-recompensa-claim' ? 12 * 60 * 60 * 1000
      : id === 'spell-anticlaim' ? 3 * 60 * 60 * 1000
        : 24 * 60 * 60 * 1000
    assert.equal(state.spellHolders[id].expiresAt - state.spellHolders[id].claimedAt, duration, `${id} tiene la duracion acordada`)
  }

  const boletoGroup = group(1)
  await run(boletoGroup, owner, 'cd')
  assert.match(replies.at(-1), /3\/8/, 'Boleto suma cinco RW a la base de tres por recarga')
  const purchaseGroup = group(11)
  await stateFor(purchaseGroup, { wallets: { [owner]: 800 } })
  await run(purchaseGroup, owner, 'comprarrw')
  assert.equal((await readState(purchaseGroup)).extraRollCapacity[owner], 1, 'comprarrw compra un cupo permanente por 400')

  const extraClaim = await readState(group(2))
  assert.equal(extraClaim.spellClaimCredits[owner].length, 2, 'Reclamo extra programa dos cargas, separadas por 12 horas')
  assert.equal(extraClaim.spellClaimCredits[owner][1].availableAt - extraClaim.spellClaimCredits[owner][0].availableAt, 12 * 60 * 60 * 1000)
  const extraClaimUseGroup = group(17)
  await stateFor(extraClaimUseGroup, {
    claimCounts: { [owner]: MUDAE_CONFIG.CLAIM_LIMIT },
    claimCooldowns: { [owner]: Date.now() + 60 * 60 * 1000 },
    spellClaimCredits: { [owner]: [{ availableAt: Date.now() - 1, expiresAt: Date.now() + 60 * 60 * 1000 }] },
    activeRolls: [{ messageId: 'EXTRA-CLAIM-ROLL', characterId: 'wished-character', expiresAt: Date.now() + 60_000 }],
  })
  await handler.processReaction(conn, { key: { remoteJid: extraClaimUseGroup, id: 'EXTRA-CLAIM-ROLL' }, reaction: { text: '❤️', key: { participant: owner } } })
  const extraClaimAfterUse = await readState(extraClaimUseGroup)
  assert.equal(extraClaimAfterUse.claimCounts[owner], MUDAE_CONFIG.CLAIM_LIMIT, 'el reclamo temporal funciona durante el cooldown normal')
  assert.equal(extraClaimAfterUse.spellClaimCredits[owner], undefined, 'el reclamo temporal se consume al usarlo')

  const stealClaimGroup = group(4)
  await run(stealClaimGroup, owner, 'robarclaim', '@target', [target])
  assert.equal((await readState(stealClaimGroup)).stolenClaimCredits[owner].length, 1, 'robarclaim transfiere el reclamo y consume la carta')
  assert.equal((await readState(stealClaimGroup)).spellHolders['spell-robarclaim'], undefined)

  const valueGroup = group(6)
  await run(valueGroup, owner, 'robarvalor', 'Source + Receiver')
  const valueState = await readState(valueGroup)
  assert.equal(valueState.characters.find((c) => c.id === 'source-value').value, 333)
  assert.equal(valueState.characters.find((c) => c.id === 'receiver-value').value, 1167)
  assert.equal(valueState.spellHolders['spell-robarvalor'], undefined)

  const magnetGroup = group(8)
  await run(magnetGroup, owner, 'imanalb', 'Dragon Ball')
  assert.equal((await readState(magnetGroup)).spellHolders['spell-iman-album'].album, 'Dragon Ball')

  const coinGroup = group(13)
  await stateFor(coinGroup, {
    activeRolls: [{ messageId: 'SPELL-9', characterId: 'spell-robarmoneda', expiresAt: Date.now() + 60_000 }],
    wallets: { [owner]: 10, [target]: 100 },
  })
  await handler.processReaction(conn, { key: { remoteJid: coinGroup, id: 'SPELL-9' }, reaction: { text: '❤️', key: { participant: owner } } })
  await run(coinGroup, owner, 'robarmoneda', '@target', [target])
  const coinAfter = await readState(coinGroup)
  assert.equal(coinAfter.wallets[owner], 50, 'robar monedas suma 45 después de pagar cinco por la carta')
  assert.equal(coinAfter.wallets[target], 55)

  const curseGroup = group(10)
  await run(curseGroup, owner, 'embrujar', '@target', [target])
  assert.ok((await readState(curseGroup)).rwCurses[target].expiresAt > Date.now())
  assert.equal((await readState(curseGroup)).spellHolders['spell-embrujar'], undefined)
  await run(curseGroup, target, 'rw')
  assert.match(replies.at(-1), /embrujado/)
  await handler.processReaction(conn, { key: { remoteJid: curseGroup, id: 'CURSED-ROLL' }, reaction: { text: '❤️', key: { participant: target } } })
  assert.equal((await readState(curseGroup)).characters.find((c) => c.id === 'wished-character').owner, target, 'Embrujo no bloquea reclamar un RW activo')

  const shieldGroup = group(14)
  await stateFor(shieldGroup, {
    spellHolders: { 'spell-anticlaim': { spellId: 'anticlaim', jid: owner, expiresAt: Date.now() + 3 * 60 * 60 * 1000 } },
    activeRolls: [{ messageId: 'WISHED-ROLL', characterId: 'wished-character', expiresAt: Date.now() + 60_000 }],
  })
  await handler.processReaction(conn, { key: { remoteJid: shieldGroup, id: 'WISHED-ROLL' }, reaction: { text: '❤️', key: { participant: target } } })
  const shieldAfter = await readState(shieldGroup)
  assert.equal(shieldAfter.characters.find((c) => c.id === 'wished-character').owner, null, 'Anticlaim impide la apropiacion y deja libre el personaje')
  assert.match(sent.at(-1).content.text, /amuleto anticlaim/)

  const rewardGroup = group(15)
  await stateFor(rewardGroup, {
    wallets: { [owner]: 0 },
    spellHolders: { 'spell-recompensa-claim': { spellId: 'recompensa-claim', jid: owner, expiresAt: Date.now() + 12 * 60 * 60 * 1000 } },
    activeRolls: [{ messageId: 'REWARD-ROLL', characterId: 'wished-character', expiresAt: Date.now() + 60_000 }],
  })
  await handler.processReaction(conn, { key: { remoteJid: rewardGroup, id: 'REWARD-ROLL' }, reaction: { text: '❤️', key: { participant: owner } } })
  assert.equal((await readState(rewardGroup)).wallets[owner], 10, 'Recompensa por claim suma 10 monedas al reclamar personaje')

  const listGroup = group(12)
  await stateFor(listGroup)
  await run(listGroup, owner, 'list', 'mudae hechizos')
  assert.match(sent.at(-1).content.text, /Boleto de RW/)
  assert.match(sent.at(-1).content.text, /Embrujo de RW/)

  const rollGroup = group(16)
  await stateFor(rollGroup, { voteCooldowns: { [owner]: Date.now() + 24 * 60 * 60 * 1000 } })
  const oldRandom = Math.random
  Math.random = () => 0.6
  try {
    await run(rollGroup, owner, 'rw')
  } finally {
    Math.random = oldRandom
  }
  const rolledSpell = (await readState(rollGroup)).activeRolls[0]
  assert.match(rolledSpell.characterId, /^spell-/)
  const spellMessage = sent.at(-1).content
  assert.ok(Buffer.isBuffer(spellMessage.image), 'el RW publica una ilustracion rasterizada de la carta SVG')
  assert.equal(spellMessage.image.subarray(0, 4).toString('ascii'), 'RIFF', 'la imagen de carta se envía como WebP')
  assert.equal(spellMessage.image.subarray(8, 12).toString('ascii'), 'WEBP', 'el formato coincide con las imágenes locales del catálogo')
  await run(rollGroup, owner, 'menumudae')
  assert.match(replies.at(-1), /HECHIZOS TEMPORALES/)
  assert.match(replies.at(-1), /compra \+1 RW permanente/)

  const unaffordableGroup = group(18)
  await stateFor(unaffordableGroup, {
    wallets: { [owner]: 4 },
    activeRolls: [{ messageId: 'NO-COINS', characterId: 'spell-boleto-rw', expiresAt: Date.now() + 60_000 }],
  })
  await handler.processReaction(conn, {
    key: { remoteJid: unaffordableGroup, id: 'NO-COINS' },
    reaction: { text: '\u2764\uFE0F', key: { participant: owner } },
  })
  const unaffordableState = await readState(unaffordableGroup)
  assert.equal(unaffordableState.wallets[owner], 4, 'no cobra si no alcanza el saldo')
  assert.equal(unaffordableState.activeRolls.length, 1, 'la carta sigue disponible si no puede pagar')
  assert.match(sent.at(-1).content.text, /necesit[aá]s 5/i)

  const exhaustedClaimsGroup = group(19)
  await stateFor(exhaustedClaimsGroup, {
    claimCounts: { [owner]: MUDAE_CONFIG.CLAIM_LIMIT },
    claimCooldowns: { [owner]: Date.now() + 60 * 60 * 1000 },
    wallets: { [owner]: 5 },
    activeRolls: [{ messageId: 'SPELL-ANYONE', characterId: 'spell-boleto-rw', expiresAt: Date.now() + 60_000 }],
  })
  await handler.processReaction(conn, {
    key: { remoteJid: exhaustedClaimsGroup, id: 'SPELL-ANYONE' },
    reaction: { text: '\u2764\uFE0F', key: { participant: owner } },
  })
  const exhaustedClaimsState = await readState(exhaustedClaimsGroup)
  assert.equal(exhaustedClaimsState.spellHolders['spell-boleto-rw'].jid, owner, 'cualquiera con cinco monedas puede reclamar un hechizo aunque agotó sus reclamos normales')
  assert.equal(exhaustedClaimsState.claimCounts[owner], MUDAE_CONFIG.CLAIM_LIMIT, 'el hechizo no consume un reclamo normal')

  await stateFor(group(20))
  await run(group(20), owner, 'verhechizo', 'boleto de rw')
  assert.ok(Buffer.isBuffer(sent.at(-1).content.image), 'verhechizo muestra la ilustración de la carta')
  assert.match(sent.at(-1).content.caption, /Efecto/)
  assert.match(sent.at(-1).content.caption, /cinco|5/)
  assert.match(sent.at(-1).content.caption, /35 segundos/, 'un RW dura 35 segundos si queda más de la mitad del catálogo libre')

  await stateFor(group(22))
  await run(group(22), owner, 'verhechizo')
  assert.ok(Buffer.isBuffer(sent.at(-1).content.image), 'verhechizo sin argumentos muestra una carta de ejemplo')
  assert.match(sent.at(-1).content.caption, /Vista previa/)

  const halfPoolGroup = group(21)
  await stateFor(halfPoolGroup, {
    characters: baseCharacters.map((character, index) => ({ ...character, owner: index < 2 ? owner : null })),
  })
  await run(halfPoolGroup, owner, 'verhechizo', 'boleto de rw')
  assert.match(sent.at(-1).content.caption, /60 segundos/, 'el RW dura un minuto cuando queda la mitad o menos del catálogo libre')
  console.log('Pruebas de los diez hechizos y compras RW: OK')
} finally {
  await fs.rm(dataDir, { recursive: true, force: true })
}
