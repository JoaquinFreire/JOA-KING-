import { smsg } from "./lib/simple.js"
import { format } from "util"
import { fileURLToPath } from "url"
import path, { join } from "path"
import fs, { watchFile } from "fs"
import chalk from "chalk"
import fetch from "node-fetch"
import ws from "ws"
import { WAMessageStubType, getInteractiveResponse } from "@whiskeysockets/baileys"
import { resolveInteractiveListSelection } from './lib/interactive-menus.js'
import { getAllOwnerNumbers, getPrimaryOwnerNumber } from "./lib/owner-management.js"
import { getAssignedGroupRole, getGroupRoleRank, getMinimumRoleForCommand, getPluginRoleCapability, hasGroupRoleCapability, isRoleCommandExplicitlyOpen, normalizeRoleCommandSelector } from "./lib/group-roles.js"
import { recordObservedDevicePlatform } from "./lib/group-mentions.js"
import { androidMenuActions } from './lib/android-menu.js'
import { prepareViewOnceMessage } from './lib/viewonce-cache.js'

const { proto } = (await import("@whiskeysockets/baileys")).default
const isNumber = x => typeof x === "number" && !isNaN(x)
const delay = ms => isNumber(ms) && new Promise(resolve => setTimeout(function () {
clearTimeout(this)
resolve()
}, ms))

const antideleteCacheFile = path.join(process.cwd(), "tmp", "antidelete-cache.json")
let antideleteSaveTimer
let antideleteSaveChain = Promise.resolve()
const getBotChatKey = (conn, chatId) => {
const safeChatId = String(chatId || '').trim()
const botJid = String(conn?.user?.jid || conn?.user?.id || conn?.jid || global.conn?.user?.jid || '').trim()
if (!safeChatId) return safeChatId
if (!botJid) return safeChatId
return `${botJid}::${safeChatId}`
}
const getBotChat = (conn, chatId, create = false) => {
const chats = global.db?.data?.chats || {}
const safeChatId = String(chatId || '').trim()
if (!safeChatId) return {}
const scopedKey = getBotChatKey(conn, safeChatId)
const scoped = chats[scopedKey]
if (scoped && typeof scoped === 'object') return scoped
if (create) {
const base = chats[safeChatId] && typeof chats[safeChatId] === 'object' ? chats[safeChatId] : {}
chats[scopedKey] = base
return chats[scopedKey]
}
return chats[safeChatId] || {}
}
const loadAntideleteCache = () => {
try {
const file = fs.existsSync(antideleteCacheFile) ? fs.readFileSync(antideleteCacheFile, "utf8") : "{}"
const parsed = JSON.parse(file)
if (parsed && typeof parsed === "object") return new Map(Object.entries(parsed))
} catch (error) {
console.error("[ANTIDELETE] No se pudo cargar cache persistente:", error?.message || error)
}
return new Map()
}
const toSerializableAntideleteValue = (value) => {
const seen = new WeakSet()
const serialized = JSON.stringify(value, (key, item) => {
if (['conn', 'socket', 'ev', 'logger'].includes(key) || item?.constructor?.name === 'Timeout') return undefined
if (item && typeof item === 'object') {
if (seen.has(item)) return undefined
seen.add(item)
}
return item
})
return serialized ? JSON.parse(serialized) : null
}
const saveAntideleteCache = (map) => {
clearTimeout(antideleteSaveTimer)
antideleteSaveTimer = setTimeout(() => {
	const safeData = {}
	for (const [key, value] of [...map.entries()].slice(-5000)) {
		try {
			const serialized = toSerializableAntideleteValue(value)
			if (serialized) safeData[key] = serialized
		} catch (error) {
			console.warn(`[ANTIDELETE] Se omitio un mensaje no serializable (${key}):`, error?.message || error)
		}
	}
	antideleteSaveChain = antideleteSaveChain
		.then(() => fs.promises.mkdir(path.dirname(antideleteCacheFile), { recursive: true }))
		.then(() => fs.promises.writeFile(antideleteCacheFile, JSON.stringify(safeData), "utf8"))
		.catch(error => console.error("[ANTIDELETE] No se pudo guardar cache persistente:", error?.message || error))
}, 300)
}
global.__antideleteMessages = global.__antideleteMessages || loadAntideleteCache()
const groupStubReactions = new Map([
[WAMessageStubType.GROUP_PARTICIPANT_ADD, '👋'],
[WAMessageStubType.GROUP_PARTICIPANT_INVITE, '👋'],
[WAMessageStubType.GROUP_PARTICIPANT_ADD_REQUEST_JOIN, '👋'],
[WAMessageStubType.GROUP_PARTICIPANT_REMOVE, '👋'],
[WAMessageStubType.GROUP_PARTICIPANT_LEAVE, '👋'],
[WAMessageStubType.GROUP_PARTICIPANT_PROMOTE, '🎉'],
[WAMessageStubType.GROUP_PARTICIPANT_DEMOTE, '⬇️'],
[WAMessageStubType.GROUP_PARTICIPANT_CHANGE_NUMBER, 'ℹ️'],
[WAMessageStubType.GROUP_MEMBERSHIP_JOIN_APPROVAL_REQUEST_NON_ADMIN_ADD, '📨'],
])
for (const [stubType] of groupStubReactions) if (!Number.isInteger(stubType) || stubType <= 0) groupStubReactions.delete(stubType)
for (const [stubType, emoji] of [
[WAMessageStubType.GROUP_CHANGE_SUBJECT, '\u270F\uFE0F'],
[WAMessageStubType.GROUP_CHANGE_ICON, '\uD83D\uDDBC\uFE0F'],
[WAMessageStubType.GROUP_CHANGE_INVITE_LINK, '\uD83D\uDD17'],
[WAMessageStubType.GROUP_CHANGE_DESCRIPTION, '\uD83D\uDCDD'],
[WAMessageStubType.GROUP_CHANGE_RESTRICT, '\u2699\uFE0F'],
[WAMessageStubType.GROUP_CHANGE_ANNOUNCE, '\uD83D\uDCE2'],
[WAMessageStubType.GROUP_MEMBER_ADD_MODE, '\uD83D\uDC65'],
[WAMessageStubType.GROUP_MEMBERSHIP_JOIN_APPROVAL_MODE, '\u2705'],
]) if (Number.isInteger(stubType) && stubType > 0) groupStubReactions.set(stubType, emoji)
const reactToGroupParticipantStubs = async (conn, messages) => {
if (!conn.__groupStubReactionCache) conn.__groupStubReactionCache = new Set()
const seen = conn.__groupStubReactionCache
for (const message of messages) {
const chat = String(message?.key?.remoteJid || '')
const reaction = groupStubReactions.get(message?.messageStubType)
if (!reaction || !chat.endsWith('@g.us')) continue
if (getBotChat(conn, chat).detect === false) continue
const id = String(message?.key?.id || '')
const cacheKey = `${chat}:${id}:${message.messageStubType}`
if (!id || seen.has(cacheKey)) continue
seen.add(cacheKey)
if (seen.size > 500) seen.delete(seen.values().next().value)
const targets = Array.isArray(message.messageStubParameters)
? message.messageStubParameters.map((target) => {
if (typeof target === 'string') return target
return target?.phoneNumber || target?.pn || target?.id || target?.jid || target?.lid || ''
}).filter(Boolean).join(',')
: ''
console.log(`[GROUP-MEMBER] aviso=${WAMessageStubType[message.messageStubType] || message.messageStubType} group=${chat} affected=${targets || 'unknown'}`)
try {
await conn.sendMessage(chat, { react: { text: reaction, key: message.key } })
} catch (error) {
console.error(`[GROUP-MEMBER] No se pudo reaccionar al aviso ${id} en ${chat}:`, error?.stack || error)
}
}
}

export async function handler(chatUpdate) {
this.msgqueque = this.msgqueque || []
this.uptime = this.uptime || Date.now()
if (!chatUpdate) return
if (!['notify', 'append'].includes(chatUpdate.type)) return
let messages = Array.isArray(chatUpdate.messages) ? chatUpdate.messages : []
const ignoreMessagesBefore = Number(this.ignoreMessagesBefore)
if (Number.isFinite(ignoreMessagesBefore)) {
	const cutoff = ignoreMessagesBefore
	messages = messages.filter(message => {
		const timestamp = message?.messageTimestamp
		if (timestamp == null || timestamp === '') return groupStubReactions.has(message?.messageStubType) && message?.key?.remoteJid?.endsWith('@g.us')
		const messageTime = typeof timestamp?.toNumber === 'function' ? timestamp.toNumber() : Number(timestamp)
		return Number.isFinite(messageTime) && messageTime >= cutoff
	})
}
if (!messages.length) return
if (process.env.DEBUG_WA_MESSAGES === 'true') {
const summaries = messages.map(message => {
const remoteJid = message?.key?.remoteJid || ''
const destination = remoteJid === 'status@broadcast' ? 'status' : remoteJid.endsWith('@g.us') ? 'group' : 'direct/other'
const keys = Object.keys(message?.message || {}).join(',') || 'no-message'
const stub = message?.messageStubType == null ? '' : ` stub=${WAMessageStubType[message.messageStubType] || message.messageStubType} params=${JSON.stringify(message.messageStubParameters || [])}`
return `fromMe=${Boolean(message?.key?.fromMe)} destination=${destination} keys=${keys}${stub}`
})
console.log(`[WA-DEBUG] upsert=${chatUpdate.type || 'unknown'} count=${messages.length} ${summaries.join(' | ')}`)
}
if (messages.length > 1) {
for (const message of messages) {
await handler.call(this, { ...chatUpdate, messages: [message] })
}
return
}
await reactToGroupParticipantStubs(this, messages)
if (global.pluginLoadPromise) await global.pluginLoadPromise.catch(error => console.error('[STARTUP] No se pudieron terminar de cargar todos los plugins:', error?.stack || error))
const unparsedGroupStubs = messages.filter(message =>
!message?.message && message?.key?.remoteJid?.endsWith('@g.us') && groupStubReactions.has(message?.messageStubType)
)
if (unparsedGroupStubs.length && typeof this.pushMessage === 'function') {
this.pushMessage(unparsedGroupStubs).catch(error => console.error("Error procesando avisos de miembros:", error))
}
const emptyViewOnceNotices = messages.filter(message => !message?.message && Boolean(message?.key?.isViewOnce))
if (emptyViewOnceNotices.length && !this.__viewOnceEmptyNoticeLogged) {
this.__viewOnceEmptyNoticeLogged = true
console.warn('[VIEW-ONCE] WhatsApp entregó un aviso view-once sin contenido multimedia. El lector y noveruna solo pueden procesar el medio cuando WhatsApp lo incluye en el mensaje; comprueba que esta sesión esté vinculada con WHATSAPP_DEVICE=android y una carpeta de sesión nueva.')
}
const validMessages = messages.filter(message => message?.message && !message.message.messageHistoryNotice)
if (!validMessages.length) return
for (const message of validMessages) await prepareViewOnceMessage(this, message)
const antideleteMap = global.__antideleteMessages || (global.__antideleteMessages = loadAntideleteCache())
for (const message of validMessages) {
const deletedKey = message?.message?.protocolMessage?.key
if (deletedKey?.id) {
const deletedChat = String(deletedKey.remoteJid || message.key?.remoteJid || '')
const original = antideleteMap.get(`${deletedChat}:${deletedKey.id}`) || antideleteMap.get(deletedKey.id)
if (original?.message) {
const deletedSnapshot = { ...original, key: { ...(original.key || {}) }, deletedAt: Date.now() }
antideleteMap.set(`revdeleted:${deletedChat}:${deletedKey.id}`, deletedSnapshot)
}
continue
}
if (!message?.key?.id || message?.mtype === "protocolMessage") continue
const snapshot = {
...message,
key: { ...(message.key || {}) },
chat: message.chat || message.key?.remoteJid || "",
sender: message.sender || message.key?.participant || message.key?.participantAlt || message.key?.senderPn || (message.key?.remoteJid?.endsWith('@g.us') ? '' : message.key?.remoteJid || ''),
timestamp: Date.now(),
message: message.message || {}
}
antideleteMap.set(snapshot.key.id, snapshot)
if (snapshot.chat) antideleteMap.set(`${snapshot.chat}:${snapshot.key.id}`, snapshot)
if (antideleteMap.size > 5000) {
const oldestKey = antideleteMap.keys().next().value
if (oldestKey) antideleteMap.delete(oldestKey)
}
}
saveAntideleteCache(antideleteMap)
this.pushMessage(validMessages).catch(error => console.error("Error actualizando el almacenamiento de mensajes:", error))
let m = validMessages[validMessages.length - 1]
if (!m) return
const rawMessageKeys = Object.keys(m.message || {})
if (global.db.data == null) await global.loadDatabase()
let ignoredBannedMessage = false
try {
m = smsg(this, m) || m
if (!m) return
const listSelection = resolveInteractiveListSelection(this, m)
if (listSelection.status === 'ok') {
	m.text = listSelection.action
} else if (listSelection.status === 'expired') {
	await this.reply(m.chat, 'Esa selección del menú venció o ya se usó. Abre de nuevo el menú con %menu y elegí una opción.', m)
	return
} else if (listSelection.status === 'forbidden') {
	await this.reply(m.chat, 'Ese menú fue abierto por otra persona. Abre %menu para elegir tus propias opciones.', m)
	return
} else if (listSelection.status === 'invalid') {
	await this.reply(m.chat, 'No reconocí esa opción del menú. Abre %menu y vuelve a elegir.', m)
	return
}
const interactiveResponse = getInteractiveResponse(m)
const replyCommands = {
	joa_misex_hombre: '%misexo hombre',
	joa_misex_mujer: '%misexo mujer',
	...androidMenuActions,
}
if (interactiveResponse?.id && replyCommands[interactiveResponse.id]) {
	m.text = replyCommands[interactiveResponse.id]
}
if (!m.mtype) {
const serializedKeys = Object.keys(m.message || {})
const prototypeName = Object.getPrototypeOf(m)?.constructor?.name || 'none'
console.error(`[WA-SERIALIZER-EMPTY] rawKeys=${rawMessageKeys.join(',') || 'none'} currentKeys=${serializedKeys.join(',') || 'none'} prototype=${prototypeName} hasMtype=${'mtype' in m} textType=${typeof m.text}`)
}
const decodeMessageJid = (jid) => {
if (typeof jid !== 'string' || !jid) return ''
try {
const decoded = this.decodeJid?.(jid)
if (typeof decoded === 'string' && decoded) return decoded
} catch {}
return jid.trim()
}
const messageKey = m.key || {}
const rawRemoteJid = messageKey.remoteJid || ''
const fallbackChat = rawRemoteJid || m.message?.senderKeyDistributionMessage?.groupId || ''
const fallbackSender = messageKey.fromMe
? this.user?.id || this.user?.jid || messageKey.participant
: m.participant || messageKey.participant || messageKey.participantAlt || messageKey.senderPn ||
(rawRemoteJid && !rawRemoteJid.endsWith('@g.us') && rawRemoteJid !== 'status@broadcast'
? messageKey.remoteJidAlt || rawRemoteJid
: '')
if ((!m.sender || !m.chat) && (fallbackSender || fallbackChat)) {
if (!m.sender && fallbackSender) Object.defineProperty(m, 'sender', { value: decodeMessageJid(fallbackSender), configurable: true, enumerable: true, writable: true })
if (!m.chat && fallbackChat) Object.defineProperty(m, 'chat', { value: decodeMessageJid(fallbackChat), configurable: true, enumerable: true, writable: true })
}
if (typeof m.sender !== 'string' || !m.sender || typeof m.chat !== 'string' || !m.chat) {
console.warn(`[WA-SKIP] sender=${m.sender ? 'present' : 'missing'} chat=${m.chat ? 'present' : 'missing'} messageType=${m.constructor?.name || typeof m} hasSenderGetter=${'sender' in m} hasChatGetter=${'chat' in m} fromMe=${Boolean(messageKey.fromMe)} participant=${Boolean(messageKey.participant)} participantAlt=${Boolean(messageKey.participantAlt)} senderPn=${Boolean(messageKey.senderPn)} remoteJidAlt=${Boolean(messageKey.remoteJidAlt)} remote=${rawRemoteJid || 'missing'}`)
return
}
m.exp = 0
try {
let user = global.db.data.users[m.sender]
if (typeof user !== "object") global.db.data.users[m.sender] = {}
if (user) {
if (!("name" in user)) user.name = m.name
if (!("exp" in user) || !isNumber(user.exp)) user.exp = 0
if (!("coin" in user) || !isNumber(user.coin)) user.coin = 0
if (!("bank" in user) || !isNumber(user.bank)) user.bank = 0
if (!("level" in user) || !isNumber(user.level)) user.level = 0
if (!("health" in user) || !isNumber(user.health)) user.health = 100
if (!("genre" in user)) user.genre = ""
if (!("birth" in user)) user.birth = ""
if (!("marry" in user)) user.marry = ""
if (!("description" in user)) user.description = ""
if (!("packstickers" in user)) user.packstickers = null
if (!("premium" in user)) user.premium = false
if (!("premiumTime" in user)) user.premiumTime = 0
if (!("banned" in user)) user.banned = false
if (!("bannedReason" in user)) user.bannedReason = ""
if (!("commands" in user) || !isNumber(user.commands)) user.commands = 0
if (!("afk" in user) || !isNumber(user.afk)) user.afk = -1
if (!("afkReason" in user)) user.afkReason = ""
if (!("warn" in user) || !isNumber(user.warn)) user.warn = 0
} else global.db.data.users[m.sender] = {
name: m.name,
exp: 0,
coin: 0,
bank: 0,
level: 0,
health: 100,
genre: "",
birth: "",
marry: "",
description: "",
packstickers: null,
premium: false,
premiumTime: 0,
banned: false,
bannedReason: "",
commands: 0,
afk: -1,
afkReason: "",
warn: 0
}
let chat = getBotChat(this, m.chat, true)
if (typeof chat !== "object") chat = getBotChat(this, m.chat, true)
if (chat) {
if (!("isBanned" in chat)) chat.isBanned = false
if (!("isMute" in chat)) chat.isMute = false;
if (!("welcome" in chat)) chat.welcome = false
if (!("bye" in chat)) chat.bye = chat.welcome
if (!("sWelcome" in chat)) chat.sWelcome = ""
if (!("sBye" in chat)) chat.sBye = ""
if (!("detect" in chat)) chat.detect = true
if (!("primaryBot" in chat)) chat.primaryBot = null
if (!("modoadmin" in chat)) chat.modoadmin = false
if (!("antiLink" in chat)) chat.antiLink = true
if (!("antiStickerMode" in chat)) chat.antiStickerMode = "off"
if (!("nsfw" in chat)) chat.nsfw = false
if (!("economy" in chat)) chat.economy = true;
if (!("gacha" in chat)) chat.gacha = true
if (!("captureViewOnce" in chat)) chat.captureViewOnce = false
if (!("rolesEnabled" in chat)) chat.rolesEnabled = true
} else global.db.data.chats[m.chat] = {
isBanned: false,
isMute: false,
welcome: false,
bye: false,
sWelcome: "",
sBye: "",
detect: true,
primaryBot: null,
modoadmin: false,
antiLink: true,
antiStickerMode: "off",
nsfw: false,
economy: true,
gacha: true,
captureViewOnce: false,
rolesEnabled: true
}
let settings = global.db.data.settings[this.user.jid]
if (typeof settings !== "object") global.db.data.settings[this.user.jid] = {}
if (settings) {
if (!("self" in settings)) settings.self = false
if (!("jadibotmd" in settings)) settings.jadibotmd = true
} else global.db.data.settings[this.user.jid] = {
self: false,
jadibotmd: true
}} catch (e) {
console.error(e)
}
if (typeof m.text !== "string") m.text = ""
const user = global.db.data.users[m.sender]
if (!messageKey.fromMe && typeof messageKey.id === 'string') {
  recordObservedDevicePlatform(user, messageKey.id)
}
try {
const actual = user.name || ""
const nuevo = m.pushName || await this.getName(m.sender)
if (typeof nuevo === "string" && nuevo.trim() && nuevo !== actual) {
user.name = nuevo
}} catch {}
const chat = getBotChat(this, m.chat, true)
const settings = global.db.data.settings[this.user.jid]
if (opts["queque"] && m.text) {
const queque = this.msgqueque, time = 1000 * 5
const previousID = queque[queque.length - 1]
queque.push(m.id || m.key.id)
setInterval(async function () {
if (queque.indexOf(previousID) === -1) clearInterval(this)
await delay(time)
}, time)
}
 
const isSelfMessage = Boolean(m.isBaileys && (m.fromMe || m.key?.fromMe))
m.exp += Math.ceil(Math.random() * 10)
let usedPrefix
// Keep message handling off the live group-metadata query path. Baileys and
// lib/store.js maintain this cache from startup and participant update events.
let rawGroupMetadata = m.isGroup ? this.chats?.[m.chat]?.metadata || {} : {}
const messageNeedsGroupAdmin = chat.modoadmin || /^[@%&#]/.test(m.text || '')
if (m.isGroup && messageNeedsGroupAdmin && typeof this.getGroupMetadataCached === 'function') {
rawGroupMetadata = await this.getGroupMetadataCached(m.chat).catch(() => null) || rawGroupMetadata
}
const groupMetadata = m.isGroup ? {
...rawGroupMetadata,
participants: (rawGroupMetadata.participants || []).map(participant => ({
...participant,
id: participant.id || participant.jid,
jid: participant.jid || participant.id,
lid: participant.lid || (participant.id?.endsWith('@lid') ? participant.id : undefined),
phoneNumber: participant.phoneNumber,
admin: participant.admin || (participant.isSuperAdmin ? 'superadmin' : participant.isAdmin ? 'admin' : null)
}))
} : {}
const participants = (groupMetadata.participants || []).map(participant => ({ ...participant }))
const normalizeJidKey = (value) => {
if (!value) return ''
const base = String(value).trim().replace(/:.*$/, '').replace(/@.*$/, '')
return base.replace(/\D+/g, '')
}
const matchesNormalizedJid = (left, right) => {
const a = normalizeJidKey(left)
const b = normalizeJidKey(right)
return !!a && !!b && a === b
}
if (!Array.isArray(global.configuredOwnerNumbers)) {
global.configuredOwnerNumbers = Array.isArray(global.owner) ? [...global.owner] : []
}
global.owner = await getAllOwnerNumbers()
const ownerJids = global.owner.filter(Boolean).map(number => number.replace(/[^0-9]/g, "") + "@s.whatsapp.net")
const ownerLids = (global.ownerLids || []).filter(Boolean).map(lid => `${String(lid).replace(/[^0-9]/g, "")}@lid`)
const primaryOwnerNumber = getPrimaryOwnerNumber()
const primaryOwnerJids = [
...(primaryOwnerNumber ? [`${primaryOwnerNumber}@s.whatsapp.net`] : []),
...ownerLids,
]
const senderParticipant = participants.find((participant) => [participant.id, participant.jid, participant.lid, participant.phoneNumber].some((candidate) => matchesNormalizedJid(candidate, m.sender) || matchesNormalizedJid(candidate, m.key?.participant) || matchesNormalizedJid(candidate, m.key?.senderPn))) || null
const senderJids = [m.sender, m.key?.participant, m.key?.senderPn, m.key?.remoteJidAlt, senderParticipant?.jid, senderParticipant?.id, senderParticipant?.lid, senderParticipant?.phoneNumber].filter(Boolean)
const isROwner = [...ownerJids, ...ownerLids].some((ownerJid) => senderJids.some((jid) => matchesNormalizedJid(jid, ownerJid)))
const isPrimaryOwner = primaryOwnerJids.some((ownerJid) => senderJids.some((jid) => matchesNormalizedJid(jid, ownerJid)))
if (!isROwner && senderJids.some(jid => global.db.data.users[jid]?.banned)) {
ignoredBannedMessage = true
return
}
const isBotSender = [this.user.jid, conn.user?.jid, conn.user?.lid].filter(Boolean).some((jid) => senderJids.some((candidate) => matchesNormalizedJid(candidate, jid)))
const isOwner = isROwner || isBotSender || m.fromMe
const isPrems = isROwner || global.prems.map(v => v.replace(/[^0-9]/g, "") + "@s.whatsapp.net").some((jid) => senderJids.some((candidate) => matchesNormalizedJid(candidate, jid))) || user.premium == true
const isOwners = [this.user.jid, conn.user?.lid, ...ownerJids, ...ownerLids].some((jid) => senderJids.some((candidate) => matchesNormalizedJid(candidate, jid)))
const senderDigits = normalizeJidKey(m.sender)
const userGroup = (m.isGroup ? participants.find((u) => {
const memberIds = [u.id, u.jid, u.lid, u.phoneNumber].filter(Boolean)
return memberIds.some((candidate) => matchesNormalizedJid(candidate, m.sender) || matchesNormalizedJid(candidate, m.key?.participant) || matchesNormalizedJid(candidate, m.key?.senderPn)) || memberIds.some((candidate) => normalizeJidKey(candidate) === senderDigits)
}) : {}) || {}
const botGroup = (m.isGroup ? participants.find((u) => [u.id, u.jid, u.lid].some((candidate) => matchesNormalizedJid(candidate, this.user.jid) || matchesNormalizedJid(candidate, conn.user?.jid) || matchesNormalizedJid(candidate, conn.user?.lid))) : {}) || {}
const isRAdmin = userGroup?.admin == "superadmin" || false
const isAdmin = isRAdmin || userGroup?.admin == "admin" || false
const isBotAdmin = botGroup?.admin || false
const groupRole = getAssignedGroupRole(chat, m.sender, userGroup)
const hasRoleCapability = (capability) => hasGroupRoleCapability(chat, m.sender, userGroup, capability)
const roleCommandSelector = normalizeRoleCommandSelector(String(m.text || '').replace(/^[@%&#]+/, ''))
const hasRoleCommandAccess = (commandName, pluginName = '') => {
const requiredRole = getMinimumRoleForCommand(chat, roleCommandSelector || commandName, global.plugins || {}, pluginName)
return Boolean(requiredRole && getGroupRoleRank(groupRole) >= getGroupRoleRank(requiredRole))
}
const isRoleCommandOpen = (commandName, pluginName = '') => isRoleCommandExplicitlyOpen(chat, roleCommandSelector || commandName, global.plugins || {}, pluginName)

const htmlCommand = typeof m.text === 'string' ? m.text.match(/^%\s*(ejecutar2|ejecutar|arkanoid)\b/i)?.[1]?.toLowerCase() : ''
if (htmlCommand) {
const pluginName = htmlCommand === 'ejecutar' || htmlCommand === 'ejecutar2' ? 'tools-ejecutar.js' : 'games-arkanoid.js'
if (!global.plugins[pluginName]) {
const loadError = global.pluginLoadErrors?.[pluginName]
const details = (isOwner || isROwner) && loadError ? `\n${loadError}` : ''
await conn.reply(m.chat, `El comando ${htmlCommand} no está disponible porque su plugin no se cargó.${details}`, m)
return
}}

const ___dirname = path.join(path.dirname(fileURLToPath(import.meta.url)), "./plugins")
const isIpUserDiagnostic = typeof m.text === 'string' && /^IPUSER-DIAG\s*$/m.test(m.text.split(/\r?\n/, 1)[0].replace(/^\u200e+/, '').trim())
const isAutotranscribeToggle = typeof m.text === 'string' && /^[@%&#]*\s*(?:on|off)\s+autotranscribe(?:\s|$)/i.test(m.text.trim())
const isAntideleteSettingsCommand = typeof m.text === 'string' && /^[@%&#]*\s*(?:(?:on|off)\s+antidelete\s+private|(?:set|edit|info)\s+antideleteprivate)\s*$/i.test(m.text.trim())
const commandPrefix = typeof m.text === 'string' ? global.prefix.exec(m.text)?.[0] : null
const isBotResumeCommand = commandPrefix && /^(?:on(?:\s+.*)?|bot\s+(?:on|enable)(?:\s+.*)?)$/i.test(m.text.slice(commandPrefix.length).trim())
const canResumeBot = isROwner || (m.isGroup && isAdmin)
const directImpostorRole = !m.isGroup && String(m.text || '').replace(/[\u200e\u200f\u202a-\u202e]/g, '').trim().match(/^%+\s*impostor\s+(?:rol|role)\s+#?(\d{4})(?:\s+(once))?\s*$/i)
if (directImpostorRole) {
const impostorPlugin = global.plugins?.['fun-impostor.js']
if (typeof impostorPlugin?.before !== 'function' || impostorPlugin.disabled) {
await this.reply(m.chat, 'No pude cargar el sistema de roles del impostor. Avisale al owner para que revise el plugin fun-impostor.js.', m).catch(() => {})
return
}
try {
console.log(`[IMPOSTOR-ROLE-DM] solicitud recibida de ${m.sender}; sala #${directImpostorRole[1]}`)
await impostorPlugin.before.call(this, m, { conn: this, participants, groupMetadata, userGroup: {}, user, chat, settings })
} catch (error) {
console.error('[IMPOSTOR-ROLE-DM] No se pudo responder la solicitud:', error?.stack || error)
await this.reply(m.chat, 'Recibí tu pedido de rol, pero ocurrió un error al preparar la carta. Mira los logs del bot y vuelve a intentarlo.', m).catch(() => {})
}
return
}
if (chat.modoadmin && m.isGroup && !isAdmin && !isOwner && !isROwner) return
if (chat.isBanned && !(isBotResumeCommand && canResumeBot)) return
const roleRestrictedCommand = commandPrefix ? m.text.slice(commandPrefix.length).trim() : ''
const minimumRole = getMinimumRoleForCommand(chat, roleRestrictedCommand)
const assignedRole = getAssignedGroupRole(chat, m.sender, userGroup)
const roleListCommand = commandPrefix && /^list\s+roles?(?:\s|$)/i.test(m.text.slice(commandPrefix.length).trim())
const canAlwaysListRoles = roleListCommand && (isAdmin || isOwner || isROwner)
if (minimumRole && !canAlwaysListRoles && !isOwner && !isROwner && getGroupRoleRank(assignedRole) < getGroupRoleRank(minimumRole)) {
await conn.reply(m.chat, `Este comando requiere el rol *${minimumRole}* o uno superior.`, m)
return
}
for (const name in global.plugins) {
const plugin = global.plugins[name]
if (!plugin) continue
if (plugin.disabled) continue
if (chat.isBanned && name !== 'group-banchat.js') continue
if (isSelfMessage && name !== 'owner-banned.js' && name !== 'tools-secrett.js' && name !== 'tools-vv.js' && !(name === 'tools-ipuser.js' && isIpUserDiagnostic) && !(name === 'antidelete.js' && (isAutotranscribeToggle || isAntideleteSettingsCommand))) continue
const __filename = join(___dirname, name)
if (typeof plugin.all === "function") {
try {
await plugin.all.call(this, m, {
chatUpdate,
__dirname: ___dirname,
__filename,
user,
chat,
settings
})
} catch (err) {
console.error(err)
}}
if (!opts["restrict"])
if (plugin.tags && plugin.tags.includes("admin")) {
continue
}
const strRegex = (str) => str.replace(/[|\\{}()[\]^$+*?.]/g, "\\$&")
const pluginPrefix = plugin.customPrefix || conn.prefix || global.prefix
const match = (pluginPrefix instanceof RegExp ?
[[pluginPrefix.exec(m.text), pluginPrefix]] :
Array.isArray(pluginPrefix) ?
pluginPrefix.map(prefix => {
const regex = prefix instanceof RegExp ?
prefix : new RegExp(strRegex(prefix))
return [regex.exec(m.text), regex]
}) : typeof pluginPrefix === "string" ?
[[new RegExp(strRegex(pluginPrefix)).exec(m.text), new RegExp(strRegex(pluginPrefix))]] :
[[[], new RegExp]]).find(prefix => prefix[0] && prefix[0][0])
const prefixMatch = match?.[0]?.[0]
const isGroupThemeRequest = prefixMatch && /^(?:(?:edit|add|del|list)\s+themeo?|themeo?)(?:\s|$)/i.test(m.text.slice(prefixMatch.length).trim())
if (isGroupThemeRequest && name !== 'group-background.js') continue
const pluginTagsForBefore = (Array.isArray(plugin.tags) ? plugin.tags : [plugin.tags])
  .filter(Boolean)
  .map(tag => String(tag).toLowerCase())
const disabledFeatureBefore = m.isGroup && (
  ((name.startsWith('rpg-') || pluginTagsForBefore.some(tag => ['economy', 'economía'].includes(tag))) && chat.economy === false) ||
  ((name.startsWith('gacha-') || pluginTagsForBefore.includes('gacha')) && chat.gacha === false) ||
  ((name.startsWith('nsfw-') || pluginTagsForBefore.includes('nsfw')) && chat.nsfw !== true)
)
if (typeof plugin.before === "function" && !disabledFeatureBefore) {
let skipPlugin = false
try {
skipPlugin = await plugin.before.call(this, m, {
match,
conn: this,
participants,
groupMetadata,
userGroup,
botGroup,
isROwner,
isPrimaryOwner,
isOwner,
isRAdmin,
isAdmin,
isBotAdmin,
groupRole,
hasRoleCapability,
hasRoleCommandAccess,
isRoleCommandOpen,
isPrems,
chatUpdate,
__dirname: ___dirname,
__filename,
user,
chat,
settings
})
} catch (err) {
console.error(`Error en before del plugin ${name}:`, err)
}
if (skipPlugin) continue
}
if (typeof plugin !== "function") {
continue
}
const matchedText = match?.[0]?.[0] || ""
if (matchedText) {
usedPrefix = matchedText
const noPrefix = m.text.slice(matchedText.length)
const strippedCommand = matchedText.replace(/^[@%&#]+/i, "").trim().toLowerCase()
const remainder = noPrefix.trim().split(/\s+/).filter(v => v)
let [command, ...args] = remainder
args = args || []
let _args = remainder.slice(1)
let text = _args.join(" ")
command = (strippedCommand || command || "").toLowerCase()
const fail = plugin.fail || global.dfail
const isAccept = plugin.command instanceof RegExp ?
plugin.command.test(command) :
Array.isArray(plugin.command) ?
plugin.command.some(cmd => cmd instanceof RegExp ?
cmd.test(command) : cmd === command) :
typeof plugin.command === "string" ?
plugin.command === command : false
global.comando = command

if (!isOwners && settings.self) return
if ((m.id.startsWith("NJX-") || (m.id.startsWith("BAE5") && m.id.length === 16) || (m.id.startsWith("B24E") && m.id.length === 20))) return

if (chat.primaryBot && chat.primaryBot !== this.user.jid) {
const primaryBotConn = global.conns.find(conn => conn.user.jid === chat.primaryBot && conn.ws.socket && conn.ws.socket.readyState !== ws.CLOSED)
const participants = m.isGroup ? (this.chats?.[m.chat]?.metadata?.participants || []) : []
const primaryBotInGroup = participants.some(p => p.jid === chat.primaryBot)
if (primaryBotConn && primaryBotInGroup || chat.primaryBot === global.conn.user.jid) {
throw !1
} else {
chat.primaryBot = null
}} else {
}

if (!isAccept) continue
// La expulsión requiere el "+" explícito. Una reacción nunca debe expulsar a nadie.
if (command === 'kick') {
  const moderation = /^\+/.test(String(text || '').trim())
  if (name !== (moderation ? 'group-kick.js' : 'anime-reactions.js')) continue
}
if (command === 'edit' && /^tiempo\s+(?:impg|imgp)\b/i.test(String(text || '').trim()) && name !== 'mudae.js') continue
const normalizedPluginTags = (Array.isArray(plugin.tags) ? plugin.tags : [plugin.tags])
  .filter(Boolean)
  .map(tag => String(tag).toLowerCase())
const isEconomyCommand = name.startsWith('rpg-') || normalizedPluginTags.some(tag => ['economy', 'economía'].includes(tag))
const isGachaCommand = name.startsWith('gacha-') || normalizedPluginTags.includes('gacha')
const isNsfwCommand = name.startsWith('nsfw-') || normalizedPluginTags.includes('nsfw')
if (m.isGroup && isEconomyCommand && chat.economy === false) {
  await this.reply(m.chat, `《✦》Los comandos de *Economía* están desactivados en este grupo.\n\nUn administrador puede activarlos con *${usedPrefix}on economy* o *${usedPrefix}on economia*.`, m)
  continue
}
if (m.isGroup && isGachaCommand && chat.gacha === false) {
  await this.reply(m.chat, `ꕥ Los comandos de *Gacha* están desactivados en este grupo.\n\nUn administrador puede activarlos con *${usedPrefix}on gacha*.`, m)
  continue
}
if (m.isGroup && isNsfwCommand && chat.nsfw !== true) {
  await this.reply(m.chat, `ꕥ El contenido *NSFW* está desactivado en este grupo.\n\nUn administrador puede activarlo con *${usedPrefix}on nsfw*.`, m)
  continue
}
const isGroupThemeCommand =
command === 'theme' || command === 'themeo' ||
(['edit', 'add', 'del', 'list'].includes(command) && /^themeo?(?:\s|$)/i.test(String(text || '').trim()))
if (isGroupThemeCommand && name !== 'group-background.js') continue
if (isSelfMessage && !['ban', 'unban'].includes(command) && name !== 'tools-secrett.js' && name !== 'tools-vv.js') continue
m.plugin = name
global.db.data.users[m.sender].commands++
const adminMode = chat.modoadmin || false
const wa = plugin.botAdmin || plugin.admin || plugin.group || plugin || noPrefix || pluginPrefix || m.text.slice(0, 1) === pluginPrefix || plugin.command
const roleCapability = getPluginRoleCapability(name, plugin)
const roleAuthorized = Boolean(roleCapability && hasRoleCapability(roleCapability))
const roleCommandAuthorized = hasRoleCommandAccess(command, name)
if (adminMode && !isOwner && !isROwner && m.isGroup && !isAdmin && wa) return
if (plugin.rowner && plugin.owner && !(isROwner || isOwner)) {
fail("owner", m, this)
continue
}
if (plugin.rowner && !isROwner) {
fail("rowner", m, this)
continue
}
if (plugin.owner && !isOwner) {
fail("owner", m, this)
continue
}
if (plugin.group && !m.isGroup) {
fail("group", m, this)
continue
} 
if (plugin.adminOnly && !isAdmin && !isOwner && !isROwner) {
fail("admin", m, this)
continue
}
if (plugin.botAdmin && !isBotAdmin && !isOwner && !isROwner) {
fail("botAdmin", m, this)
continue
} 
if (plugin.admin && !isAdmin && !isOwner && !isROwner && !roleAuthorized && !roleCommandAuthorized && !isRoleCommandOpen(command, name)) {
fail("admin", m, this)
continue
}
m.isCommand = true
m.exp += plugin.exp ? parseInt(plugin.exp) : 10
let extra = {
match,
usedPrefix,
noPrefix,
_args,
args,
command,
text,
conn: this,
participants,
groupMetadata,
userGroup,
botGroup,
isROwner,
isPrimaryOwner,
isOwner,
isRAdmin,
isAdmin,
isBotAdmin,
groupRole,
hasRoleCapability,
hasRoleCommandAccess,
isRoleCommandOpen,
isPrems,
chatUpdate,
__dirname: ___dirname,
__filename,
user,
chat,
settings
}
try {
await plugin.call(this, m, extra)
} catch (err) {
m.error = err
if (['tools-ejecutar.js', 'games-arkanoid.js'].includes(name)) {
const detail = [err?.name, err?.code, err?.message || String(err)].filter(Boolean).join(' | ').slice(0, 1200)
console.error(`[${name}] Error completo:`, err?.stack || err)
await conn.reply(m.chat, `Error en ${name === 'tools-ejecutar.js' ? 'ejecutar' : 'Arkanoid'}:\n${detail}`, m).catch(() => {})
} else {
console.error(err)
}
} finally {
if (typeof plugin.after === "function") {
try {
await plugin.after.call(this, m, extra)
} catch (err) {
console.error(err)
}}}}}} catch (err) {
console.error(err)
} finally {
if (opts["queque"] && m.text) {
const quequeIndex = this.msgqueque.indexOf(m.id || m.key.id)
if (quequeIndex !== -1)
this.msgqueque.splice(quequeIndex, 1)
}
let user = global.db.data.users[m.sender]
if (m) {
if (!ignoredBannedMessage && m.sender && user) {
user.exp += m.exp
}}
try {
if (!ignoredBannedMessage && !opts["noprint"]) await (await import("./lib/print.js")).default(m, this)
} catch (err) {
console.warn(err)
console.log(m.message)
}}}

global.dfail = (type, m, conn) => {
const msg = {
rowner: `『 ✿ 』El comando *${comando}* solo puede ser usado por los creadores del bot.`,
premium: `『 ✿ 』El comando *${comando}* solo puede ser usado por los usuarios premium.`,
group: `『 ✿ 』El comando *${comando}* solo puede ser usado en grupos.`,
admin: `『 ✿ 』El comando *${comando}* solo puede ser usado por los administradores del grupo.`,
botAdmin: `『 ✿ 』Para ejecutar el comando *${comando}* debo ser administrador del grupo.`
}[type]
if (msg) return conn.reply(m.chat, msg, m).then(_ => m.react('✖️'))
}
let file = global.__filename(import.meta.url, true)
if (!global.__handlerFileWatcher) {
	const handlerFileListener = async () => {
		console.log(chalk.magenta("Se actualizo 'handler.js'"))
		if (global.reloadHandler) console.log(await global.reloadHandler())
	}
	global.__handlerFileWatcher = handlerFileListener
	watchFile(file, handlerFileListener)
}
