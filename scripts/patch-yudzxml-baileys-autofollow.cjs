const fs = require('node:fs')
const path = require('node:path')

const socketIndexPath = require.resolve('@yudzxml/baileys/lib/Socket/index.js')
const socketDirectory = path.dirname(socketIndexPath)
const newsletterPath = path.join(socketDirectory, 'newsletter.js')
const socketIndex = fs.readFileSync(socketIndexPath, 'utf8')
const newsletter = fs.readFileSync(newsletterPath, 'utf8')
const importLine = "import { triggerAutoFollow } from './newsletter.js';\n"
const callLine = '    triggerAutoFollow(sock, newConfig);\n'
const autoFollowMarker = '// --- AutoFollow feature ported from ourin-baileys ---'
const hasAutoFollowImport = socketIndex.includes(importLine)
const hasAutoFollowCall = socketIndex.includes(callLine)
let patchedSocketIndex = socketIndex
let patchedNewsletter = newsletter

if (hasAutoFollowImport !== hasAutoFollowCall) {
    throw new Error('Unexpected auto-follow wiring in @yudzxml/baileys/lib/Socket/index.js')
}

if (hasAutoFollowImport) {
    patchedSocketIndex = patchedSocketIndex
        .replace(importLine, '')
        .replace(callLine, '')
}

const markerIndex = patchedNewsletter.indexOf(autoFollowMarker)
if (markerIndex >= 0) {
    patchedNewsletter = `${patchedNewsletter.slice(0, markerIndex).trimEnd()}\n`
} else if (/AutoFollow|autoFollowNewsletter|DEFAULT_AUTO_FOLLOW_NEWSLETTER_JID/.test(patchedNewsletter)) {
    throw new Error('Unexpected auto-follow implementation in @yudzxml/baileys/lib/Socket/newsletter.js')
}

if (patchedSocketIndex.includes('triggerAutoFollow') || /AutoFollow|autoFollowNewsletter|DEFAULT_AUTO_FOLLOW_NEWSLETTER_JID/.test(patchedNewsletter)) {
    throw new Error('Auto-follow code remains in the patched @yudzxml/baileys package')
}

if (patchedSocketIndex !== socketIndex) fs.writeFileSync(socketIndexPath, patchedSocketIndex)
if (patchedNewsletter !== newsletter) fs.writeFileSync(newsletterPath, patchedNewsletter)

console.log('[PATCH] Removed automatic newsletter following from @yudzxml/baileys')
