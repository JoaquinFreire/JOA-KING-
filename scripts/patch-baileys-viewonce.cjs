const fs = require('fs')
const path = require('path')

const baileysEntry = require.resolve('@whiskeysockets/baileys')
const baileysLibPath = path.dirname(baileysEntry)
const baileysPath = path.join(baileysLibPath, 'Socket', 'messages-send.js')
const connectionPath = path.join(baileysLibPath, 'Utils', 'validate-connection.js')
let source = fs.readFileSync(baileysPath, 'utf8')
let connectionSource = fs.readFileSync(connectionPath, 'utf8')
let changed = false
let androidIdentityChanged = false

// Match Baileys PR #2201: Android must be the login UserAgent as well as the
// DeviceProps platform. Advertising MACOS/WEB here pairs as a web companion,
// which receives the unavailable View Once placeholder without media keys.
const androidPlatformFix = `platform: config.browser[1].toLocaleLowerCase().includes('android')
            ? proto.ClientPayload.UserAgent.Platform.ANDROID
            : proto.ClientPayload.UserAgent.Platform.WEB,`
const androidPlatformWebCompat = `platform: config.browser[1].toLocaleLowerCase().includes('android')
            ? proto.ClientPayload.UserAgent.Platform.MACOS
            : proto.ClientPayload.UserAgent.Platform.WEB,`
if (connectionSource.includes(androidPlatformWebCompat)) {
  connectionSource = connectionSource.replace(androidPlatformWebCompat, androidPlatformFix)
  androidIdentityChanged = true
} else if (!connectionSource.includes(androidPlatformFix)) {
  throw new Error(`[BAILEYS-ANDROID] No reconozco getUserAgent() en ${connectionPath}; no se aplicó el ajuste.`)
}

const androidWebInfoFix = `if (!config.browser[1].toLocaleLowerCase().includes('android')) {
        payload.webInfo = getWebInfo(config);
    }`
const androidWebInfoWebCompat = `payload.webInfo = getWebInfo(config);`
if (connectionSource.includes(androidWebInfoWebCompat)) {
  connectionSource = connectionSource.replace(androidWebInfoWebCompat, androidWebInfoFix)
  androidIdentityChanged = true
} else if (!connectionSource.includes(androidWebInfoFix)) {
  throw new Error(`[BAILEYS-ANDROID] No reconozco getClientPayload() en ${connectionPath}; no se aplicó el ajuste.`)
}

const mediaTypeBug = 'const mediaType = getMediaType(message);'
const mediaTypeFix = 'const mediaType = getMediaType(normalizeMessageContent(message) || message);'
if (source.includes(mediaTypeBug)) {
  source = source.replace(mediaTypeBug, mediaTypeFix)
  changed = true
} else if (!source.includes(mediaTypeFix) && !source.includes('const mediaType = getEncMediaType(message);')) {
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
} else if (!source.includes("attrs: { view_once: 'true' }") && !source.includes('if (isViewOnceMedia(message)) {')) {
  throw new Error(`[BAILEYS-VIEWONCE] No encontré el punto de inserción del nodo meta en ${baileysPath}.`)
}

if (changed) fs.writeFileSync(baileysPath, source)
if (androidIdentityChanged) fs.writeFileSync(connectionPath, connectionSource)
console.log(`[BAILEYS-VIEWONCE] ${changed ? 'Parche aplicado' : 'Parche ya estaba aplicado'} en ${baileysPath}`)
console.log(`[BAILEYS-ANDROID] ${androidIdentityChanged ? 'UserAgent Android + registro Android aplicados' : 'Identidad Android ya ajustada'} en ${connectionPath}`)
