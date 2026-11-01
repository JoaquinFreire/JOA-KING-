const fs = require('fs')
const path = require('path')

const baileysEntry = require.resolve('@whiskeysockets/baileys')
const baileysPath = path.join(path.dirname(baileysEntry), 'Socket', 'messages-send.js')
let source = fs.readFileSync(baileysPath, 'utf8')
let changed = false

const mediaTypeBug = 'const mediaType = getMediaType(message);'
const mediaTypeFix = 'const mediaType = getMediaType(normalizeMessageContent(message) || message);'
if (source.includes(mediaTypeBug)) {
  source = source.replace(mediaTypeBug, mediaTypeFix)
  changed = true
} else if (!source.includes(mediaTypeFix)) {
  throw new Error(`[BAILEYS-VIEWONCE] No reconozco messages-send.js en ${path.dirname(baileysPath)}; no se aplicó el parche.`)
}

const nodesAnchor = '            if (additionalNodes && additionalNodes.length > 0) {'
const nodesPatch = `            if (message?.viewOnceMessage || message?.viewOnceMessageV2 || message?.viewOnceMessageV2Extension) {
                additionalNodes ??= [];
                additionalNodes.push({ tag: 'meta', attrs: { view_once: 'true' } });
            }
${nodesAnchor}`
if (source.includes(nodesAnchor) && !source.includes("attrs: { view_once: 'true' }")) {
  source = source.replace(nodesAnchor, nodesPatch)
  changed = true
} else if (!source.includes("attrs: { view_once: 'true' }")) {
  throw new Error(`[BAILEYS-VIEWONCE] No encontré el punto de inserción del nodo meta en ${baileysPath}.`)
}

if (changed) fs.writeFileSync(baileysPath, source)
console.log(`[BAILEYS-VIEWONCE] ${changed ? 'Parche aplicado' : 'Parche ya estaba aplicado'} en ${baileysPath}`)
