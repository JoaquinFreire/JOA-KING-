let handler = async (m, { conn, command, text }) => {
if (/^botamigo(?:\s|$)/i.test(String(text || '').trim())) return
if (command === 'del' && /^rol(?:\s|$)/i.test(String(text || '').trim())) return
if (command === 'del' && /^tv(?:\s|$)/i.test(String(text || '').trim())) return
if (command === 'del' && /^impostor(?:\s|$)/i.test(String(text || '').trim())) return
if (command === 'del' && /^(?:chiste|piropo)(?:\s|$)/i.test(String(text || '').trim())) return
if (command === 'del' && /^cmd(?:\s|$)/i.test(String(text || '').trim())) return
if (!m.quoted) {
return conn.reply(m.chat, `❀ Por favor, cita el mensaje que deseas eliminar.`, m)
}
try {
let participant = m.message.extendedTextMessage.contextInfo.participant
let stanzaId = m.message.extendedTextMessage.contextInfo.stanzaId
return conn.sendMessage(m.chat, {
delete: { remoteJid: m.chat, fromMe: false, id: stanzaId, participant: participant }})
} catch {
return conn.sendMessage(m.chat, { delete: m.quoted.key })
}}

handler.help = ['delete']
handler.tags = ['grupo']
handler.command = ['del', 'delete']
handler.group = true
handler.admin = true
handler.botAdmin = true
handler.before = (m, { command, text }) =>
  ['del', 'delete'].includes(command) && /^botamigo(?:\s|$)/i.test(String(text || '').trim()) ||
  command === 'del' && /^rol(?:\s|$)/i.test(String(text || '').trim()) ||
  command === 'del' && /^tv(?:\s|$)/i.test(String(text || '').trim()) ||
  command === 'del' && /^impostor(?:\s|$)/i.test(String(text || '').trim()) ||
  command === 'del' && /^(?:chiste|piropo)(?:\s|$)/i.test(String(text || '').trim()) ||
  command === 'del' && /^cmd(?:\s|$)/i.test(String(text || '').trim())

export default handler
