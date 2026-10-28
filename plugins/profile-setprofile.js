import { createHash } from 'crypto'
import fetch from 'node-fetch'
import moment from 'moment-timezone'

const editAliases = {
  editbirth: 'setbirth',
  editgenre: 'setgenre',
  editgenero: 'setgenre',
  editdescription: 'setdescription',
  editdesc: 'setdescription',
}

const handler = async (m, { conn, command, usedPrefix, text }) => {
try {
const user = global.db.data.users[m.sender] || (global.db.data.users[m.sender] = {})
let action = command
let value = String(text || '').trim()
if (command === 'edit') {
const match = /^(profile|pais|birth|genre|genero|description|desc)\s*([\s\S]*)$/i.exec(value)
if (!match) return
if (match[1].toLowerCase() === 'profile') action = 'setprofile'
else {
action = ({ pais: 'set', birth: 'setbirth', genre: 'setgenre', genero: 'setgenre', description: 'setdescription', desc: 'setdescription' })[match[1].toLowerCase()]
value = match[1].toLowerCase() === 'pais' ? `pais ${match[2].trim()}` : match[2].trim()
}
} else if (editAliases[command]) {
action = editAliases[command]
} else if (command === 'editprofile') {
action = 'setprofile'
}
if (action === 'setprofile') {
return m.reply(`✦ Elige qué dato de tu perfil quieres editar.\n\n🜸 *_Opciones:_*\n\n*• ${usedPrefix}edit birth _<01/01/2000>_*\n> Cambia tu fecha de cumpleaños.\n*• ${usedPrefix}delbirth*\n> Borra tu fecha de cumpleaños.\n*• ${usedPrefix}edit genre _<Hombre|Mujer>_*\n> Cambia tu género.\n*• ${usedPrefix}delgenre*\n> Borra tu género.\n*• ${usedPrefix}edit pais _<país|auto>_*\n> Cambia tu país o vuelve a detectarlo por tu número.\n*• ${usedPrefix}edit desc _<texto>_*\n> Cambia tu descripción.\n*• ${usedPrefix}deldesc*\n> Borra tu descripción.`)
}
switch (action) {
case 'set': {
const [category, ...countryParts] = value.split(/\s+/)
if (String(category || '').toLowerCase() !== 'pais') return
const country = countryParts.join(' ').trim()
if (!country) return conn.reply(m.chat, `Uso: ${usedPrefix}edit pais <país|auto>\nEjemplo: ${usedPrefix}edit pais Argentina`, m)
if (/^auto$/i.test(country)) {
delete user.country
delete user.pais
return conn.reply(m.chat, '❀ Tu país volverá a detectarse según el prefijo de tu número.', m)
}
if (country.length > 50 || /\d/.test(country)) {
return conn.reply(m.chat, 'ꕥ Escribe un país válido, sin números.', m)
}
user.country = country.replace(/\s+/g, ' ')
delete user.pais
return conn.reply(m.chat, `❀ Tu país se estableció como: *${user.country}*.`, m)
}
case 'setbirth': {
if (!value) return conn.reply(m.chat, `❀ Debes ingresar una fecha válida para tu cumpleaños.\n\n> ✐ Ejemplo » *${usedPrefix}edit birth 01/01/2000* (día/mes/año)`, m)
function validarFechaNacimiento(text) {
const regex = /^\d{1,2}\/\d{1,2}\/\d{4}$/
if (!regex.test(text)) return null
const [dia, mes, año] = text.split('/').map(n => parseInt(n))
const fecha = moment.tz({ day: dia, month: mes - 1, year: año }, 'America/Caracas')
if (!fecha.isValid()) return null
const ahora = moment.tz('America/Caracas')
const edad = ahora.diff(fecha, 'years')
if (edad < 5 || edad > 120) return null
const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
return `${dia} de ${meses[mes - 1]} de ${año}`
}
const birth = validarFechaNacimiento(value)
if (!birth) {
return conn.reply(m.chat, `ꕥ La fecha ingresada no es válida o no tiene lógica.\n> Ejemplo: *${usedPrefix}edit birth 01/12/2000*`, m)
}
user.birth = birth
return conn.reply(m.chat, `❀ Se ha establecido tu fecha de nacimiento como: *${user.birth}*!`, m)
break
}
case 'delbirth': {
if (!user.birth) {
return conn.reply(m.chat, `ꕥ No tienes una fecha de nacimiento establecida que se pueda eliminar.`, m)
}
user.birth = ''
return conn.reply(m.chat, `❀ Tu fecha de nacimiento ha sido eliminada.`, m)
break
}
case 'setgenre': {
if (!value) return conn.reply(m.chat, `❀ Debes ingresar un género válido.\n> Ejemplo » *${usedPrefix}edit genre hombre*`, m)
function asignarGenre(text) {
let genre
switch (text.toLowerCase()) {
case "hombre":
genre = "Hombre"
break
case "mujer":
genre = "Mujer"
break
default:
return null
}
return genre
}
let genre = asignarGenre(value)
if (!genre) {
return conn.reply(m.chat, `ꕥ Recuerda elegir un género válido.\n> Ejemplo: ${usedPrefix}edit genre hombre`, m)
}
if (user.genre === genre) {
return conn.reply(m.chat, `ꕥ Ya tienes establecido el género como *${user.genre}*.`, m)
}
user.genre = genre
return conn.reply(m.chat, `❀ Se ha establecido tu género como: *${user.genre}*!`, m)
break
}
case 'delgenre': {
if (!user.genre) {
return conn.reply(m.chat, `ꕥ No tienes un género asignado.`, m)
}
user.genre = ''
return conn.reply(m.chat, `❀ Se ha eliminado tu género.`, m)
break
}
case 'setdescription': case 'setdesc': {
if (!value) return conn.reply(m.chat, `❀ Debes especificar una descripción válida para tu perfil.\n\n> ✐ Ejemplo » *${usedPrefix}edit desc Hola, uso WhatsApp!*`, m)
user.description = value
return conn.reply(m.chat, `❀ Se ha establecido tu descripcion, puedes revisarla con #profile ฅ^•ﻌ•^ฅ`, m)
break
}
case 'deldescription': case 'deldesc': {
if (!user.description) {
return conn.reply(m.chat, `ꕥ No tienes una descripción establecida que se pueda eliminar.`, m)
}
user.description = ''
return conn.reply(m.chat, `❀ Tu descripción ha sido eliminada.`, m)
break
}}} catch (error) {
m.reply(`⚠︎ Se ha producido un problema.\n> Usa *${usedPrefix}report* para informarlo.\n\n${error.message}`)
}}

handler.help = ['editprofile', 'edit pais <país|auto>', 'edit birth <fecha>', 'edit genre <Hombre|Mujer>', 'edit desc <texto>', 'delbirth', 'delgenre', 'deldesc']
handler.tags = ['rg']
handler.command = ['setprofile', 'set', 'setbirth', 'delbirth', 'setgenre', 'setgenero', 'delgenre', 'setdescription', 'setdesc', 'deldescription', 'deldesc', 'editprofile', 'edit', ...Object.keys(editAliases)]
handler.group = true

export default handler