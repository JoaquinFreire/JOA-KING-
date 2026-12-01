import { readdirSync, unlinkSync, existsSync, promises as fs } from 'fs'
import path from 'path'
import cp from 'child_process'
import { promisify } from 'util'
import moment from 'moment-timezone'
import fetch from 'node-fetch'
import { applyMudaeWalletChanges, getMudaeWalletInfo } from './mudae.js'
const exec = promisify(cp.exec).bind(cp)
const linkRegex = /https:\/\/chat\.whatsapp\.com\/([0-9A-Za-z]{20,24})/i
const processedContributionRefs = new Set()
const normalizeJid = (jid) => String(jid || '').trim().replace(/:\d+(?=@)/, '').toLowerCase()

const makeContributionRef = (type, m, conn, content = '') => ({
id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`,
type,
userJid: normalizeJid(m.sender),
groupId: m.isGroup ? m.chat : '',
botJid: normalizeJid(conn.user?.jid || conn.user?.id),
botJids: [conn.user?.jid, conn.user?.id].map(normalizeJid).filter(Boolean),
...(type === 'suggest' ? { suggestionText: String(content || '').trim().slice(0, 1800) } : {}),
})

const handler = async (m, { conn, text, command, usedPrefix, args, isROwner }) => {
try {
const action = String(command || '').toLowerCase()
const cooldownUser = global.db.data.users[m.sender] || (global.db.data.users[m.sender] = {})
const isContributionCommand = ['suggest', 'sug', 'sugerir', 'report', 'reportar'].includes(action)
const cooldownUntil = Number(cooldownUser.suggestReportCooldownUntil || 0)
if (isContributionCommand && cooldownUntil > Date.now()) {
return conn.reply(m.chat, `Ya enviaste una sugerencia o reporte hace poco. Espera ${Math.ceil((cooldownUntil - Date.now()) / 60000)} min.`, m)
}
if (['sugok', 'sugno', 'reportok', 'reportno'].includes(action)) {
if (!isROwner) return conn.reply(m.chat, 'Solo el owner principal puede resolver sugerencias y reportes.', m)
if (m.isGroup) return conn.reply(m.chat, 'Responde a la notificación privada que recibiste del bot.', m)
const quotedMessageId = m.quoted?.id || m.quoted?.key?.id || m.quoted?.fakeObj?.key?.id || m.msg?.contextInfo?.stanzaId || m.message?.extendedTextMessage?.contextInfo?.stanzaId
const ref = global.db.data.pendingContributionRefs?.[quotedMessageId]
if (!ref) {
if (global.db.data.processedContributionMessages?.[quotedMessageId]) return conn.reply(m.chat, 'Este aporte ya fue resuelto.', m)
return conn.reply(m.chat, `Responde al aviso original del bot con *${usedPrefix}${action}* para resolverlo.`, m)
}
const quotedSender = normalizeJid(ref.botJids?.[0] || conn.user?.jid || conn.user?.id)
const botJids = [conn.user?.jid, conn.user?.id, global.conn?.user?.jid, global.conn?.user?.id, ...(ref.botJids || [])].map(normalizeJid).filter(Boolean)
if (!quotedSender || !botJids.includes(quotedSender)) return conn.reply(m.chat, 'Responde directamente al mensaje privado que envió el bot.', m)
if (ref.botJids?.length && !ref.botJids.includes(quotedSender)) return conn.reply(m.chat, 'El aviso citado no fue enviado por este bot.', m)
if ((action.startsWith('sug') && ref.type !== 'suggest') || (action.startsWith('report') && ref.type !== 'report')) {
return conn.reply(m.chat, 'El comando no corresponde al tipo de aporte del mensaje citado.', m)
}
if (!ref.groupId || !ref.groupId.endsWith('@g.us')) return conn.reply(m.chat, 'Este aporte se envió desde un chat privado y no tiene un grupo al que aplicar la bonificación.', m)
if (processedContributionRefs.has(ref.id) || global.db.data.processedContributionRefs?.[ref.id]) return conn.reply(m.chat, 'Este aporte ya fue resuelto.', m)
if (processedContributionRefs.has(`pending:${ref.id}`)) return conn.reply(m.chat, 'Ya estoy procesando este aporte.', m)
processedContributionRefs.add(`pending:${ref.id}`)
try {
const approved = ['sugok', 'reportok'].includes(action)
const wallet = await getMudaeWalletInfo(ref.groupId, ref.userJid)
let amount = 0
if (approved) {
amount = 15
await applyMudaeWalletChanges(ref.groupId, [{ jid: ref.userJid, delta: amount }])
} else {
amount = Math.min(2, Math.max(0, Math.floor(Number(wallet.balance) || 0)))
if (amount) await applyMudaeWalletChanges(ref.groupId, [{ jid: ref.userJid, delta: -amount }])
}
global.db.data.processedContributionRefs ||= {}
global.db.data.processedContributionRefs[ref.id] = { at: Date.now(), result: approved ? 'approved' : 'denied' }
global.db.data.processedContributionMessages ||= {}
global.db.data.processedContributionMessages[quotedMessageId] = ref.id
delete global.db.data.pendingContributionRefs[quotedMessageId]
await global.db.write()
const contributionType = ref.type === 'suggest'
? { noun: 'sugerencia', approved: 'aprobada', denied: 'denegada' }
: { noun: 'reporte', approved: 'aprobado', denied: 'denegado' }
const announcement = approved
? `🎉 @${ref.userJid.split('@')[0]}, tu ${contributionType.noun} fue ${contributionType.approved}. En este grupo recibiste *+${amount} ${wallet.currency.name}* por tu aporte. ¡Gracias!`
: `📩 @${ref.userJid.split('@')[0]}, tu ${contributionType.noun} fue ${contributionType.denied}.${amount ? ` Se descontaron *${amount} ${wallet.currency.name}* de tu saldo en este grupo.` : ' Tu saldo era 0, así que no se descontó moneda.'}`
const groupAnnouncement = approved && ref.type === 'suggest' && ref.suggestionText
? `${announcement}\n\n*Sugerencia aceptada:* ${ref.suggestionText}`
: announcement
await conn.sendMessage(ref.groupId, { text: groupAnnouncement, mentions: [ref.userJid] })
return conn.reply(m.chat, approved ? `Aporte aprobado; se entregaron ${amount} ${wallet.currency.name}.` : `Aporte denegado; se descontaron ${amount} ${wallet.currency.name}.`, m)
} finally {
processedContributionRefs.delete(`pending:${ref.id}`)
}
}
const nombre = m.pushName || 'Anónimo'
const tag = '@' + m.sender.split('@')[0]
const usertag = Array.from(new Set([...text.matchAll(/@(\d{5,})/g)]), m => `${m[1]}@s.whatsapp.net`)
const chatLabel = m.isGroup ? (await conn.getName(m.chat) || 'Grupal') : 'Privado'
const horario = `${moment.tz('America/Caracas').format('DD/MM/YYYY hh:mm:ss A')}`
switch (command) {
case 'suggest': case 'sug': case 'sugerir': {
if (!text) return conn.reply(m.chat, '❀ Escribe la sugerencia que quieres enviar al propietario de la Bot.', m)
if (text.length < 10) return conn.reply(m.chat, 'ꕥ La sugerencia debe tener más de 10 caracteres.', m)
await m.react('🕒')
const sug = `❀ 𝗦𝗨𝗚𝗘𝗥𝗘𝗡𝗖𝗜𝗔 𝗥𝗘𝗖𝗜𝗕𝗜𝗗𝗔\n\nꕥ *Usuario* » ${nombre}\n✩ *Tag* » ${tag}\n✿ *Sugerencia* » ${text}\n✦ *Chat* » ${chatLabel}\n✰ *Fecha* » ${horario}\n♤ *InfoBot* » ${botname} / ${vs}`
const sugWithRef = `${sug}\n✦ *ID del grupo* » ${m.isGroup ? m.chat : 'No aplica'}\n\nResponde a este aviso con *%sugok* o *%sugno* para aprobarlo o denegarlo.`
const contributionRef = makeContributionRef('suggest', m, conn, text)
const sentContribution = await conn.sendMessage(`${suittag}@s.whatsapp.net`, { text: sugWithRef, mentions: [m.sender, ...usertag] }, { quoted: m })
if (!sentContribution?.key?.id) throw new Error('No pude guardar la referencia de la sugerencia enviada al owner.')
global.db.data.pendingContributionRefs ||= {}
global.db.data.pendingContributionRefs[sentContribution.key.id] = contributionRef
cooldownUser.suggestReportCooldownUntil = Date.now() + 5 * 60 * 1000
await global.db.write()
await m.react('✔️')
m.reply('❀ La sugerencia ha sido enviada al desarrollador. Gracias por contribuir a mejorar nuestra experiencia.')
break
}
case 'report': case 'reportar': {
if (!text) return conn.reply(m.chat, '❀ Por favor, ingresa el error que deseas reportar.', m)
if (text.length < 10) return conn.reply(m.chat, 'ꕥ Especifique mejor el error, mínimo 10 caracteres.', m)
await m.react('🕒')
const rep = `❀ 𝗥𝗘𝗣𝗢𝗥𝗧𝗘 𝗥𝗘𝗖𝗜𝗕𝗜𝗗𝗢\n\nꕥ *Usuario* » ${nombre}\n✩ *Tag* » ${tag}\n✿ *Reporte* » ${text}\n✦ *Chat* » ${chatLabel}\n✰ *Fecha* » ${horario}\n♤ *InfoBot* » ${botname} / ${vs}`
const reportWithRef = `${rep}\n✦ *ID del grupo* » ${m.isGroup ? m.chat : 'No aplica'}\n\nResponde a este aviso con *%reportok* o *%reportno* para aprobarlo o denegarlo.`
const contributionRef = makeContributionRef('report', m, conn)
const sentContribution = await conn.sendMessage(`${suittag}@s.whatsapp.net`, { text: reportWithRef, mentions: [m.sender, ...usertag] }, { quoted: m })
if (!sentContribution?.key?.id) throw new Error('No pude guardar la referencia del reporte enviado al owner.')
global.db.data.pendingContributionRefs ||= {}
global.db.data.pendingContributionRefs[sentContribution.key.id] = contributionRef
cooldownUser.suggestReportCooldownUntil = Date.now() + 5 * 60 * 1000
await global.db.write()
await m.react('✔️')
m.reply('❀ El informe ha sido enviado al desarrollador. Ten en cuenta que cualquier reporte falso podría resultar en restricciones en el uso del *Bot*.')
break
}
case 'invite': {
if (!text) return m.reply(`❀ Debes enviar un enlace para invitar el Bot a tu grupo.`)
let [_, code] = text.match(linkRegex) || []
if (!code) return m.reply('ꕥ El enlace de invitación no es válido.')
await m.react('🕒')
const invite = `❀ 𝗜𝗡𝗩𝗜𝗧𝗔𝗖𝗜𝗢𝗡 𝗔 𝗨𝗡 𝗚𝗥𝗨𝗣𝗢\n\nꕥ *Usuario* » ${nombre}\n✩ *Tag* » ${tag}\n✿ *Chat* » ${chatLabel}\n✰ *Fecha* » ${horario}\n♤ *InfoBot* » ${botname} / ${vs}\n✦ *Link* » ${text}`
const mainBotNumber = global.conn.user.jid.split('@')[0]
const senderBotNumber = conn.user.jid.split('@')[0]
if (mainBotNumber === senderBotNumber)
await conn.sendMessage(`${suittag}@s.whatsapp.net`, { text: invite, mentions: [m.sender, ...usertag] }, { quoted: m })
else
await conn.sendMessage(`${senderBotNumber}@s.whatsapp.net`, { text: invite, mentions: [m.sender, ...usertag] }, { quoted: m })
await m.react('✔️')
m.reply('❀ El enlace fue enviado correctamente. ¡Gracias por tu invitación! ฅ^•ﻌ•^ฅ')
break
}
case 'speedtest': case 'stest': {
await m.react('🕒')
const o = await exec('python3 ./lib/ookla-speedtest.py --secure --share')
const { stdout, stderr } = o
if (stdout.trim()) {
const url = stdout.match(/http[^"]+\.png/)?.[0]
if (url) await conn.sendMessage(m.chat, { image: { url }, caption: stdout.trim() }, { quoted: m })
}
if (stderr.trim()) {
const url2 = stderr.match(/http[^"]+\.png/)?.[0]
if (url2) await conn.sendMessage(m.chat, { image: { url: url2 }, caption: stderr.trim() }, { quoted: m })
}
await m.react('✔️')
break
}
case 'fixmsg': case 'ds': {
if (global.conn.user.jid !== conn.user.jid)
return conn.reply(m.chat, '❀ Usa este comando en el número principal del Bot.', m)
await m.react('🕒')
const chatIdList = m.isGroup ? [m.chat, m.sender] : [m.sender]
const sessionPath = './Sessions/'
let files = await fs.readdir(sessionPath)
let count = 0
for (let file of files) {
for (let id of chatIdList) {
if (file.includes(id.split('@')[0])) {
await fs.unlink(path.join(sessionPath, file))
count++
break
}}}
await m.react(count === 0 ? '✖️' : '✔️')
conn.reply(m.chat, count === 0 ? 'ꕥ No se encontraron archivos relacionados con tu ID.' : `ꕥ Se eliminaron ${count} archivos de sesión.`, m)
break
}
case 'script': case 'sc': {
await m.react('🕒')
if (!global.github) throw new Error('El repositorio de GitHub todavía no está configurado.')
const res = await fetch(`${global.github.replace(/\/$/, '')}`)
if (!res.ok) throw new Error('No se pudo obtener los datos del repositorio.')
const json = await res.json()
const txt = `*乂  S C R I P T  -  M A I N  乂*\n\n✩ *Nombre* : ${json.name}\n✩ *Visitas* : ${json.watchers_count}\n✩ *Peso* : ${(json.size / 1024).toFixed(2)} MB\n✩ *Actualizado* : ${moment(json.updated_at).format('DD/MM/YY - HH:mm:ss')}\n✩ *Url* : ${json.html_url}\n✩ *Forks* : ${json.forks_count}\n✩ *Stars* : ${json.stargazers_count}\n\n> *${dev}*`
await conn.sendMessage(m.chat, { image: catalogo || icono, caption: txt, ...rcanal }, { quoted: m })
await m.react('✔️')
break
}}} catch (err) {
await m.react('✖️')
conn.reply(m.chat, `⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${err.message}`, m)
}}

handler.help = ['suggest / sugerir', 'sugok / sugno (owner principal; respondiendo al aviso)', 'reportok / reportno (owner principal; respondiendo al aviso)', 'reporte', 'invite', 'speedtest', 'fixmsg', 'script']
handler.tags = ['main']
handler.command = ['suggest', 'sug', 'sugerir', 'report', 'reportar', 'sugok', 'sugno', 'reportok', 'reportno', 'invite', 'speedtest', 'stest', 'fixmsg', 'ds', 'script', 'sc']

export default handler
