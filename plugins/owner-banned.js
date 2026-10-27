const processedBanCommands = new Map()
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()
const getPhoneDigits = (jid) => {
	const value = String(jid || '').trim()
	if (value.includes('@') && !value.toLowerCase().endsWith('@s.whatsapp.net')) return ''
	const digits = value.replace(/\D/g, '')
	return digits.length >= 7 && digits.length <= 15 ? digits : ''
}
const asJid = (value) => {
	const candidate = String(value || '').trim()
	if (candidate.includes('@')) return normalizeJid(candidate)
	const digits = getPhoneDigits(candidate)
	return digits ? `${digits}@s.whatsapp.net` : ''
}
const getBanTargetLabel = async (conn, jid, aliases) => {
	try {
		const name = await conn.getName?.(jid)
		if (name && String(name).trim() && String(name).toLowerCase() !== 'undefined') return String(name).trim()
	} catch (error) {
		console.warn(`[BAN] No se pudo obtener el nombre de ${jid}:`, error?.message || error)
	}
	const phone = [...aliases].map(getPhoneDigits).find(Boolean)
	return `+${phone || jid.split('@')[0]}`
}

const handler = async (m, { conn, text, usedPrefix, command, args = [], isROwner, isOwner, isAdmin, isGroup, participants = [] }) => {
const senderIds = [m.sender, m.key?.participant, m.key?.senderPn, m.key?.remoteJidAlt]
const senderDigits = new Set(senderIds.filter(Boolean).map(value => String(value).replace(/\D/g, "")).filter(Boolean))
const senderParticipant = participants.find(participant =>
	[participant.id, participant.jid, participant.lid, participant.phoneNumber]
		.some(value => value && senderDigits.has(String(value).replace(/\D/g, "")))
)
const participantIsAdmin = senderParticipant?.admin === 'admin' || senderParticipant?.admin === 'superadmin' || senderParticipant?.isAdmin || senderParticipant?.isSuperAdmin
const groupModerator = Boolean(isGroup && (isAdmin || participantIsAdmin))
const canManageBans = isROwner || isOwner || groupModerator
if (!canManageBans && ['ban', 'unban'].includes(command)) {
return conn.reply(m.chat, 'Solo el propietario del bot o un administrador del grupo puede usar este comando.', m)
}
if (!isROwner && !groupModerator && !(isOwner && ['ban', 'unban'].includes(command))) return
const messageId = m.key?.id
if (messageId && m.chat) {
const now = Date.now()
for (const [key, expiresAt] of processedBanCommands) {
if (expiresAt <= now) processedBanCommands.delete(key)
}
const invocation = `${m.chat}:${messageId}`
if (processedBanCommands.has(invocation)) return
processedBanCommands.set(invocation, now + 60_000)
}
const botJid = normalizeJid(conn.user?.jid || '')
const bot = botJid.split('@')[0]
const users = global.db.data.users
const chats = global.db.data.chats
async function relatedJids(who) {
const normalizedWho = asJid(who)
const jids = new Set(normalizedWho ? [normalizedWho] : [])
if (!m.isGroup || typeof conn.groupMetadata !== 'function') return jids
const metadata = await conn.groupMetadata(m.chat).catch(() => null)
const participants = metadata?.participants || []
const target = normalizeJid(who)
const targetDigits = getPhoneDigits(who)
const participant = participants.find(entry => [entry.id, entry.jid, entry.lid, entry.phoneNumber]
	.filter(value => typeof value === 'string' && value)
	.some(value => normalizeJid(value) === target || (targetDigits && getPhoneDigits(value) === targetDigits)))
if (!participant) return jids
for (const value of [participant.id, participant.jid, participant.lid, participant.phoneNumber]) {
if (typeof value !== 'string' || !value.trim()) continue
const jid = asJid(value)
if (jid) jids.add(jid)
}
return jids
}
try {
const mentionedJid = await m.mentionedJid
const quotedJid = m.quoted?.sender || m.quoted?.key?.participant || m.quoted?.participant
const rawTarget = String(text || '').trim().split(/\s+/)[0]
const phoneToken = rawTarget.startsWith('@') ? rawTarget.slice(1) : rawTarget
const rawTargetDigits = getPhoneDigits(phoneToken)
const typedPhone = rawTargetDigits && /^[+\d().\s-]+$/.test(phoneToken) ? `${rawTargetDigits}@s.whatsapp.net` : ''
const who = mentionedJid?.[0] ? asJid(mentionedJid[0]) : quotedJid ? asJid(quotedJid) : typedPhone
const suppliedInvalidTarget = !who && Boolean(rawTarget)
switch (command) {
case 'ban':
case 'banned': {
if (command === 'banned' && !isROwner) return conn.reply(m.chat, 'Solo el propietario del bot puede usar este comando.', m)
if (!who) return conn.reply(m.chat, `❀ ${suppliedInvalidTarget ? 'El destino debe ser una mención, un mensaje citado o un número telefónico válido con prefijo de país.' : 'Por favor, etiqueta, cita o escribe el número del usuario que quieres banear del Bot.'}`, m)
var reason = 'Sin Especificar'
if (mentionedJid && mentionedJid[0]) {
var mentionIdx = args.findIndex(arg => arg.startsWith('@'))
var reasonArgs = args.slice(mentionIdx + 1).join(' ')
if (reasonArgs.trim()) reason = reasonArgs.trim()
} else if (m.quoted) {
if (args.length) reason = args.join(' ')
} else if (text) {
var parts = text.trim().split(' ')
if (parts.length > 1) reason = parts.slice(1).join(' ')
}
const targetJids = await relatedJids(who)
if (targetJids.has(botJid) || targetJids.has(normalizeJid(conn.user?.lid || ''))) return conn.reply(m.chat, `ꕥ @${bot} no puede ser baneado.`, m)
if ((Array.isArray(global.owner) ? global.owner : []).some(number => targetJids.has(asJid(number)))) {
return conn.reply(m.chat, `ꕥ No puedo banear al propietario @${who.split('@')[0]} de *@${bot}*.`, m, { mentions: [who, botJid] })
}
if ([...targetJids].some(jid => users[jid]?.banned)) return conn.reply(m.chat, `ꕥ @${who.split('@')[0]} ya no puede usar los comandos del bot.`, m, { mentions: [who] })
for (const jid of targetJids) {
if (!users[jid]) users[jid] = {}
users[jid].banned = true
users[jid].bannedReason = reason
}
await global.db.write()
await m.react('🕒')
const nameBan = await getBanTargetLabel(conn, who, targetJids)
await m.react('✔️')
await conn.reply(m.chat, `❀ ${nameBan} ya no podrá usar los comandos del bot.\n> Razón: ${reason}`, m, { mentions: [who] })
break
}
case 'unban': {
if (!who) return conn.reply(m.chat, '❀ Por favor, etiqueta o coloca el número del usuario que quieres desbanear del Bot.', m)
const targetJids = await relatedJids(who)
if (![...targetJids].some(jid => users[jid]?.banned)) return conn.reply(m.chat, `ꕥ @${who.split('@')[0]} no está baneado.`, m, { mentions: [who] })
await m.react('🕒')
for (const jid of targetJids) {
if (!users[jid]) continue
users[jid].banned = false
users[jid].bannedReason = ''
}
await global.db.write()
await m.react('✔️')
const nameUnban = await getBanTargetLabel(conn, who, targetJids)
await conn.reply(m.chat, `❀ ${nameUnban} ya puede volver a usar los comandos del bot.`, m, { mentions: [who] })
break
}
case 'block': {
if (!who) return conn.reply(m.chat, '❀ Por favor, menciona al usuario que quieres bloquear del número de la Bot.', m)
await m.react('🕒')
await conn.updateBlockStatus(who, 'block')
await m.react('✔️')
conn.reply(m.chat, `❀ Bloqueado correctamente a @${who.split('@')[0]}`, m, { mentions: [who] })
break
}
case 'unblock': {
if (!who) return conn.reply(m.chat, '❀ Por favor, menciona al usuario que quieres desbloquear del número de la Bot.', m)
await m.react('🕒')
await conn.updateBlockStatus(who, 'unblock')
await m.react('✔️')
conn.reply(m.chat, `❀ Desbloqueado correctamente a @${who.split('@')[0]}`, m, { mentions: [who] })
break
}
case 'banlist':
case 'list': {
if (command === 'list' && String(text || '').trim().toLowerCase() !== 'ban') return
await m.react('🕒')
const bannedUsers = Object.entries(users).filter(([_, data]) => data.banned)
const bannedChats = [...new Map(Object.entries(chats)
	.filter(([_, data]) => data.isBanned)
	.map(([jid, data]) => [normalizeJid(jid), [jid, data]])).values()]
const uniqueBannedUsers = new Map()
const groupAliases = new Map()
if (m.isGroup && bannedUsers.some(([jid]) => normalizeJid(jid).endsWith('@lid')) && typeof conn.groupMetadata === 'function') {
	try {
		const metadata = await conn.groupMetadata(m.chat)
		for (const participant of metadata?.participants || []) {
			const phone = getPhoneDigits(participant.phoneNumber) ||
				getPhoneDigits(participant.jid) ||
				getPhoneDigits(participant.id)
			if (!phone) continue
			const canonicalJid = `${phone}@s.whatsapp.net`
			for (const alias of [participant.id, participant.jid, participant.lid, participant.phoneNumber]) {
				const aliasJid = asJid(alias)
				if (aliasJid) groupAliases.set(aliasJid, canonicalJid)
			}
		}
	} catch (error) {
		console.warn('[BAN] No se pudieron resolver alias del grupo para la lista:', error?.message || error)
	}
}
for (const [jid] of bannedUsers) {
let canonicalJid = normalizeJid(jid)
if (canonicalJid.endsWith('@lid')) {
const cachedJid = groupAliases.get(canonicalJid) || global.lidResolver?.getUserInfo?.(canonicalJid.split('@')[0])?.jid
if (typeof cachedJid === 'string' && !cachedJid.toLowerCase().endsWith('@lid')) {
canonicalJid = normalizeJid(cachedJid)
}
}
const phoneDigits = getPhoneDigits(canonicalJid)
const identity = phoneDigits ? `phone:${phoneDigits}` : canonicalJid
const previous = uniqueBannedUsers.get(identity)
if (!previous || canonicalJid.endsWith('@s.whatsapp.net')) uniqueBannedUsers.set(identity, canonicalJid)
}
const usersList = [...uniqueBannedUsers.values()].map(jid =>
	`▢ ${getPhoneDigits(jid) ? `+${getPhoneDigits(jid)}` : `@${jid.split('@')[0]}`}`
)
const chatsList = bannedChats.map(([jid]) => {
return `▢ ${jid}`
})
const bannedText = `✦ Usuarios Baneados • Total: ${uniqueBannedUsers.size}\n${usersList.join('\n')}\n\n✧ Chats Baneados • Total: ${bannedChats.length}\n${chatsList.join('\n')}`.trim()
await m.react('✔️')
return conn.reply(m.chat, bannedText, m)
break
}
case 'blocklist': {
await m.react('🕒')
const blocklist = await conn.fetchBlocklist()
let listText = `≡ *Lista de bloqueados*\n\n*Total :* ${blocklist.length}\n\n┌─⊷\n`
for (const i of blocklist) {
let num = i.split('@')[0]
listText += `▢ @${num}\n`
}
listText += '└───────────'
await m.react('✔️')
conn.reply(m.chat, listText, m, { mentions: blocklist })
break
}}} catch (e) {
await m.react('✖️')
return m.reply(`⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n` + (e.message || e))
}}

handler.help = ['ban', 'unban', 'banned', 'block', 'unblock', 'list ban', 'blocklist']
handler.tags = ['mods']
handler.command = ['ban', 'banned', 'unban', 'block', 'unblock', 'banlist', 'list', 'blocklist']
handler.before = (m, { match }) => {
const prefix = match?.[0]?.[0]
if (!prefix || typeof m.text !== 'string') return false
const [action, type] = m.text.slice(prefix.length).trim().split(/\s+/, 2)
return String(action).toLowerCase() === 'list' && String(type || '').toLowerCase() !== 'ban'
}

export default handler
