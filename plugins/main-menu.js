import fs from 'fs/promises'
import path from 'path'
import { withNewsletterForwardContext } from '../lib/newsletter-forward.js'
import { formatMenuCopy } from '../lib/menu-typography.js'
import { getDevice } from '@whiskeysockets/baileys'
import { sendAndroidMenu } from '../lib/android-menu.js'
import { sendMenuMessage } from '../lib/menu-image.js'

const toRegionalText = (text) => text
.split(' ')
.map((word) => Array.from(word).map((character) => {
const normalized = character.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
return /^[A-Z]$/.test(normalized)
? String.fromCodePoint(0x1F1E6 + normalized.charCodeAt(0) - 65)
: character
}).join(' '))
.join('   ')

let handler = async (m, { conn, args, usedPrefix, chat, user }) => {
const invokedCommand = String(m.text || '').trim().replace(/^[%#@&!.]+/, '').split(/\s+/, 1)[0].toLowerCase()
const requestedSection = invokedCommand === 'allmenu'
  ? 'all'
  : Array.isArray(args) ? args.join(' ').trim().toLowerCase() : ''
if (['vercatagorias', 'vercategorias', 'categorias', 'categorías'].includes(requestedSection)) {
  return sendAndroidMenu(conn, m)
}
if (!requestedSection && (getDevice(m.key?.id || '') === 'android' || user?.observedDevicePlatform === 'android')) {
  return sendAndroidMenu(conn, m)
}
let mentionedJid = await m.mentionedJid
let userId = mentionedJid && mentionedJid[0] ? mentionedJid[0] : m.sender
const settings = global.db.data.settings?.[conn.user.jid]
const groupLink = settings?.menugrupo || global.group || 'Por configurar'
const channelLink = settings?.menucanal || global.channel || 'Por configurar'

let txt = `
✦ *𝑩𝒊𝒆𝒏𝒗𝒆𝒏𝒊𝒅𝒂* ✦
*J O A — K I N G*  ·  Menú
Hola, @${userId.split('@')[0]}! Soy *${botname}*.

↳ *Grupo principal:* ${groupLink}
↳ *Canal:* ${channelLink}

> Elegí un comando y enviá el prefijo indicado. Podés usar *#menu <sección>* para explorar una categoría.

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('DESCARGAS')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Buscá y descargá archivos desde distintas plataformas.
▸ *#tiktok · #tt + [Link] / [busqueda]*
> Descargar un video de TikTok.
▸ *#wagroups · #wpgroups + [tema]*
> Buscar enlaces de grupos públicos de WhatsApp.
▸ *#mediafire · #mf + [Link]*
> Descargar un archivo de MediaFire.
▸ *#mega · #mg + [Link]*
> Descargar un archivo de MEGA.
▸ *%playc + [canción / enlace]*
> Descargar audio de YouTube.
▸ *%playv + [canción / enlace]*
> Descargar video de YouTube.
▸ *#facebook · #fb + [Link]*
> Descargar un video de Facebook.
▸ *#twitter · #x + [Link]*
> Descargar un video de Twitter/X.
▸ *#ig · #instagram + [Link]*
> Descargar un reel de Instagram.
▸ *#pinterest · #pin + [busqueda] / [Link]*
> Buscar y descargar imagenes de Pinterest.
▸ *#image · #imagen + [busqueda]*
> Buscar y descargar imagenes de Google.
▸ *%imgg [busqueda]*
> Buscar una imagen en Google Imágenes.
▸ *#apk + [búsqueda]*
> Buscar y descargar un APK de Aptoide.
▸ *#modapk + [búsqueda]*
> Buscar y descargar un APK con la variante modapk.
▸ *#ytsearch · #search + [busqueda]*
> Buscar videos de YouTube.
▸ *#spotify · #splay + [Link / busqueda]*
> Descargar música de Spotify.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('SOCKETS')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos para registrar tu propio Bot.
▸ *#qr*
> Vincular un subbot mediante código QR.
▸ *#code*
> Vincular un subbot mediante código de emparejamiento.
▸ *#bots*
> Ver cuántos bots están conectados y los números de sus subbots.
▸ *#subbots*
> Consultar los subbots conectados.
▸ *#subbot [id] grupos*
> Consultar los grupos de un subbot.
▸ *#editsubbot [número]*
> Cambiar el máximo de subbots (owner principal).
▸ *#disconnectbot [@subbot]*
> Desconectar un subbot (owner) o tu propio subbot.
▸ *#status · #estado*
> Ver estado del bot.
▸ *#p · #ping*
> Medir tiempo de respuesta.
▸ *#join + [Invitacion]*
> Unir al bot a un grupo.
▸ *#leave · #salir*
> Salir de un grupo.
▸ *#logout*
> Cerrar sesion del bot.
▸ *#editpfp · #editimage · #edit pfp*
> Cambiar la imagen de perfil
▸ *#editstatus · #editbio · #edit status + [estado]*
> Cambiar el estado del bot
▸ *#editusername · #edituser · #edit username + [nombre]*
> Cambiar el nombre de usuario
▸ *#edit menucanal + [enlace]*
> Cambiar el enlace del canal del menú (owner o socket).
▸ *#edit menugrupo + [enlace]*
> Cambiar el enlace del grupo de bienvenida (owner o socket).
▸ *#edit mimg* + {imagen adjunta o citada}
> Usar una imagen en los menús de texto de este socket; *#edit mimg off* la quita.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('STICKER STUDIO')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Creá, personalizá y compartí stickers desde el chat.

◈ *TEXTO · ESTÁTICOS*
▸ *%ttp + [texto]*
> Texto en formato sticker.
▸ *%sneon + [texto]*
> Texto con efecto neón.
▸ *%sglitch + [texto]*
> Texto con efecto de interferencia digital.
▸ *%scomic + [texto]*
> Texto estilo cómic.
▸ *%ssello + [texto]*
> Texto con estilo de sello.
▸ *%smatrix + [texto]*
> Texto con estética digital Matrix.
▸ *%snoticia + [texto]*
> Texto estilo titular de noticia.
▸ *%soro + [texto]*
> Texto con acabado dorado.
▸ *%scorazon + [texto]*
> Texto con diseño de corazones.
▸ *%sfuego + [texto]*
> Texto con efecto de fuego.
▸ *%sbubble + [texto]*
> Texto estilo burbuja.

◈ *TEXTO · ANIMADOS*
▸ *%attp + [texto]*
> Texto animado.
▸ *%sshake + [texto]*
> Efecto de sacudida.
▸ *%spulse + [texto]*
> Efecto de pulso.
▸ *%stype + [texto]*
> Animación de escritura.
▸ *%sspin + [texto]*
> Texto giratorio.
▸ *%swave + [texto]*
> Texto con movimiento ondulado.
▸ *%sglitchv + [texto]*
> Interferencia digital animada.
▸ *%sbounce + [texto]*
> Texto con rebote.
▸ *%skaraoke + [texto]*
> Texto animado estilo karaoke.

◈ *FOTOS · PLANTILLAS*
> Adjuntá o citá una foto, o mencioná usuarios. Los comandos S crean stickers; los I envían PNG. Podés agregar texto.
▸ *%scumple [texto opcional]*
> Sticker con tarjeta de cumpleaños.
▸ *%icumple [texto opcional]*
> Imagen PNG con tarjeta de cumpleaños.
▸ *%sbuscado [texto opcional]*
> Sticker con cartel de búsqueda.
▸ *%ibuscado [texto opcional]*
> Imagen PNG con cartel de búsqueda.
▸ *%spayaso [texto opcional]*
> Sticker con diseño de payaso.
▸ *%ipayaso [texto opcional]*
> Imagen PNG con diseño de payaso.
▸ *%srey [texto opcional]*
> Sticker con diseño de rey.
▸ *%irey [texto opcional]*
> Imagen PNG con diseño de rey.
▸ *%sempleado [texto opcional]*
> Sticker con diseño de empleado.
▸ *%iempleado [texto opcional]*
> Imagen PNG con diseño de empleado.
▸ *%sfifa [texto opcional]*
> Sticker con carta estilo FIFA.
▸ *%ififa [texto opcional]*
> Imagen PNG con carta estilo FIFA.
▸ *%spareja [texto opcional]*
> Sticker con diseño de pareja.
▸ *%ipareja [texto opcional]*
> Imagen PNG con diseño de pareja.
▸ *%srevista [texto opcional]*
> Sticker con portada de revista.
▸ *%irevista [texto opcional]*
> Imagen PNG con portada de revista.
▸ *%scarcel [texto opcional]*
> Sticker con diseño carcelario.
▸ *%icarcel [texto opcional]*
> Imagen PNG con diseño carcelario.
▸ *%slicencia [texto opcional]*
> Sticker con licencia ficticia.
▸ *%ilicencia [texto opcional]*
> Imagen PNG con licencia ficticia.
▸ *%sdiploma [texto opcional]*
> Sticker con diploma decorativo.
▸ *%idiploma [texto opcional]*
> Imagen PNG con diploma decorativo.
▸ *%sangel [texto opcional]*
> Sticker con diseño de ángel.
▸ *%iangel [texto opcional]*
> Imagen PNG con diseño de ángel.
▸ *%sdiablo [texto opcional]*
> Sticker con diseño de diablo.
▸ *%idiablo [texto opcional]*
> Imagen PNG con diseño de diablo.
▸ *%ssanto [texto opcional]*
> Sticker con diseño de santo.
▸ *%isanto [texto opcional]*
> Imagen PNG con diseño de santo.
▸ *%spresidente [texto opcional]*
> Sticker con diseño presidencial.
▸ *%ipresidente [texto opcional]*
> Imagen PNG con diseño presidencial.
▸ *%spremio [texto opcional]*
> Sticker con reconocimiento o premio.
▸ *%ipremio [texto opcional]*
> Imagen PNG con reconocimiento o premio.
▸ *%sgigachad [texto opcional]*
> Sticker con diseño Gigachad.
▸ *%igigachad [texto opcional]*
> Imagen PNG con diseño Gigachad.
▸ *%savatar [texto opcional]*
> Sticker con diseño de avatar.
▸ *%iavatar [texto opcional]*
> Imagen PNG con diseño de avatar.
▸ *%spolaroid [texto opcional]*
> Sticker con marco de foto Polaroid.
▸ *%ipolaroid [texto opcional]*
> Imagen PNG con marco de foto Polaroid.
▸ *%sfuneral [texto opcional]*
> Sticker con diseño conmemorativo.
▸ *%ifuneral [texto opcional]*
> Imagen PNG con diseño conmemorativo.

◈ *CONVERSIÓN Y PERSONALIZACIÓN*
▸ *#editmeta + [autor] | [pack]*
> Cambiar autor y pack predeterminados.
▸ *#delmeta*
> Restablecer autor y pack predeterminados.
▸ *#sticker · #s · #wm + {citar imagen/video}*
> Convertir una imagen o video en sticker.
▸ *%s2 · %sa2 · %sticker2 + {responder a video/GIF}*
> Crear un sticker animado de hasta 10 segundos.
▸ *%audiosticker + {responder a audio/video}*
> Marcar una pista durante 5 minutos; se usa una vez.
▸ *%sa audio + {video, imagen o sticker citado}*
> Crear un sticker sonoro.
▸ *%sa3 audio + {video, imagen o sticker citado}*
> Crear un sticker sonoro sin premium.
▸ *%sa2 audio + {video, imagen o sticker citado}*
> Crear un sticker sonoro premium.
▸ *+ cuadro [+ arriba|centro|abajo]*
> Agregalo al final de un comando compatible para recortar en cuadrado; por defecto usa el centro.
▸ *%repoststicker · %copiarsticker*
> Reenviar o copiar un sticker.
▸ *#toimg · #img*
> Convertir un sticker en imagen.
▸ *#tovideo*
> Convertir un sticker animado o un video citado, incluido MOV, a MP4.
▸ *#take · #wm*
> Cambiar el pack y autor de un sticker.

◈ *REACCIONES*
▸ *%stickerreact · %rst*
> Configurar stickers como reacciones automáticas o nativas.
▸ *%add reaccion*
> Guardar una reacción.
▸ *%edit reaccion*
> Editar una reacción guardada.
▸ *%del reaccion*
> Eliminar una reacción.
▸ *%list reaccion*
> Consultar las reacciones guardadas.

◈ *BRAT Y OTROS ESTILOS*
▸ *#brat + [texto]*
> Crear un sticker de texto estilo Brat.
▸ *#bratv + [texto]*
> Crear un sticker Brat animado.
▸ *#abrat + [texto]*
> Crear un sticker Brat con voz argentina.
▸ *#abratv + [texto]*
> Crear la variante animada con voz argentina.
▸ *#lbrat + [texto]*
> Crear un sticker Brat con voz Loquendo.
▸ *#lbratv + [texto]*
> Crear la variante animada con Loquendo.
▸ *#l2brat + [texto]*
> Crear un sticker Brat con voz Loquendo2.
▸ *#l2bratv + [texto]*
> Crear la variante animada con Loquendo2.
▸ *#qc + [texto]*
> Crear un sticker estilo mensaje citado.
▸ *#emojimix*
> Combinar emojis en un sticker.
▸ *.fms*
> Crear un sticker mediante el comando FMS.

> Audio opcional: agregá --vozarg, --loquendo o --loquendo2 al texto para usar el envío con audio del bot.
╰×…───────────────────────────────

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('UTILITIES')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Herramientas para crear, consultar y personalizar.
▸ *#help · #menu*
> Ver el menú de comandos.
▸ *#menu <sección>*
> Ver una sección: por ejemplo *#menu descargar* o *#menu mudae*.
▸ *%uactualizacion · %uact*
> Ver las últimas novedades del bot.
▸ *#sc · #script*
> Link del repositorio oficial del Bot.
▸ *#sug · #suggest · %sugerir*
> Sugerir nuevas funciones al desarrollador.
▸ *#reporte · #reportar*
> Reportar fallas o problemas del bot.
▸ *#calcular · #cal*
> Calcular tipos de ecuaciones.
▸ *#getpic · #pfp + [@usuario]*
> Ver la foto de perfil de un usuario.
▸ *#say + [texto]*
> Repetir un mensaje
▸ *%fakemsg [texto ficticio + respuesta del bot] {respondiendo a un mensaje}*
> Probar el texto citado y la respuesta visible del bot.
▸ *%fakemsg2 [texto] {respondiendo a un mensaje}*
> Editar un mensaje citado (admins del grupo o owner).
▸ *%rev @persona|número [n] {o respondiendo a un mensaje suyo}*
> Recuperar mensajes borrados: 1 es el último y 2 el anteúltimo; admite texto, imágenes y videos.

◈ *CONTACTOS Y ADMINISTRACIÓN*
▸ *%owner*
> Recibir el contacto del owner con su Instagram.
▸ *%owners*
> Recibir los contactos de todos los owners del bot.
▸ *%gruposbot · %botgrupos*
> Consultar los grupos donde esta el bot (owner).
▸ *%addowner @usuario*
> Agregar un owner (solo owner principal).
▸ *%delowner @usuario*
> Quitar un owner (solo owner principal).
▸ *%edit canalmsg <link> + <nombre>*
> Elegir el canal que aparecerá como origen en RW, fichas de personajes y menús (owner).

◈ *VOCES Y EFECTOS*
▸ *%vozarg + [texto]*
> Crear un audio con voz argentina.
▸ *%vozloquendo + [texto]*
> Crear un audio con voz Loquendo.
▸ *%vozloquendo2 + [texto]*
> Crear un audio con voz Loquendo2.
▸ *%vozanime + [texto]*
> Crear un audio con voz de anime.
> Límite: un audio por minuto y usuario; máximo 1200 caracteres.
▸ *%vozfemenina*
> Aplicar efecto de voz femenina a una nota de voz citada.
▸ *%vozmasculina*
> Aplicar efecto de voz masculina a una nota de voz citada.
▸ *%vozniño*
> Aplicar efecto de voz infantil a una nota de voz citada.
▸ *%vozanciano*
> Aplicar efecto de voz de anciano a una nota de voz citada.

◈ *MINI-APPS Y CÓDIGO*
▸ *#ejecutar + [HTML] o respondiendo a un mensaje con HTML*
> Enviar una mini-app interactiva para WhatsApp Android.
▸ *#ejecutar2 + [HTML] o respondiendo a un mensaje con HTML*
> Enviar una mini-app con la presentación AIRich de los juegos.
▸ *%codi {respondiendo a un mensaje}*
> Extraer el codigo de un mensaje citado.
▸ *%intcode <nombre> + <seccion> + <descripcion> {owner; respondiendo a HTML o .txt}*
> Registrar una mini-app HTML desde un codigo citado o un documento de texto.

◈ *HERRAMIENTAS DE MENSAJES*
▸ *%on noveruna*
> Activar la captura de mensajes de una sola vez en este chat (owner).
▸ *%off noveruna*
> Desactivar esa captura (owner).
▸ *%set noveruna*
> Configurar el destino desde el chat elegido (owner creador).
▸ *%info noveruna*
> Consultar el estado y destino (owner creador).
▸ *%on antidelete private*
> Activar la recuperación de borrados de este grupo en el grupo destino, con nombre del grupo y autor del borrado (admin).
▸ *%off antidelete private*
> Desactivar la recuperación de borrados (admin).
▸ *%set antideleteprivate*
> Configurar el destino desde el grupo receptor; luego activá antidelete private en cada grupo vigilado (owner).
▸ *%info antideleteprivate*
> Consultar el destino configurado (owner).

◈ *ARCHIVOS Y EDICIÓN*
▸ *%leerqr + {imagen con QR}*
> Leer el contenido de un código QR.
▸ *%createqr + [texto o enlace]*
> Crear un código QR como imagen.
▸ *#gitclone + [Link]*
> Descargar un repositorio de Github.
▸ *#enhance · #remini · #hd*
> Mejorar calidad de una imagen.
▸ *#letra · #style*
> Cambia la fuente de las letras.
▸ *%textgirar*
> Girar el texto.
▸ *%textblack*
> Convertir texto en letras cuadradas.
▸ *#read · #readviewonce*
> Ver imágenes viewonce.
▸ *#ss · #ssweb*
> Ver el estado de una página web.

◈ *BÚSQUEDAS Y CONSULTAS*
▸ *#translate · #traducir · #trad*
> Traducir palabras en otros idiomas.
▸ *#whatmusic · #shazam + {citar audio}*
> Identificar una canción.
▸ *#tenor · #tenorsearch + [busqueda]*
> Buscar GIFs.
▸ *#lyrics + [cancion]*
> Buscar la letra de una canción.
▸ *#averiguar + [nombre o CUIT | edad | provincia | localidad]*
> Consultar información disponible.
▸ *%geoip [IP]*
> Consultar datos aproximados de una IP pública y ver su ubicación en un mapa.
▸ *#igstalk + [usuario]*
> Consultar un perfil de Instagram.
▸ *#ignofollow + [usuario]*
> Comparar seguidores y seguidos de Instagram.

◈ *INTELIGENCIA ARTIFICIAL*
▸ *#ia*
> Consultar a la inteligencia artificial.
▸ *#gemini*
> Consultar a la inteligencia artificial mediante el comando Gemini.
▸ *#iavoz · #aivoz*
> Hablar o preguntar a chatgpt mexicano modo voz.
▸ *#tourl · #catbox*
> Convertidor de imágen/video en urls.
▸ *#wiki · #wikipedia*
> Investigar temas a través de Wikipedia.
▸ *#dalle*
> Crear imágenes a partir de texto con IA.
▸ *#flux*
> Crear imágenes a partir de texto con IA mediante Flux.
▸ *#npmdl · #nmpjs*
> Descargar paquetes de NPMJS.
▸ *#google*
> Realizar búsquedas por Google.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('EVOGB')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos gratuitos de https://api.evogb.org (plan Free).
▸ *%deezer <enlace|búsqueda>* — Descarga o busca tracks de Deezer.
▸ *%bingimg <búsqueda>* — Imágenes de Bing.
▸ *%clima <ciudad>* — Clima actual.
▸ *%acortar <url> [alias]* — Acortador de enlaces.
▸ *%roblox <usuario>* — Perfil público de Roblox.
▸ *%convertimg <formato> [ancho] [alto]* — Convierte imagen adjunta/citada.
▸ *%filtroimg <filtro> [nivel]* — Filtros de imagen (blur, pixelate, wave, glitch, etc.).
▸ *%rank <usuario> [avatar] [currxp] [needxp] [level]* — Tarjeta de rango.
▸ *%iafree <pregunta>* — IA gratuita de EvoGB.
▸ *%copilot <pregunta>* — Copilot de EvoGB.
▸ *%ocr [url_imagen]* — OCR normal sobre imagen.
▸ *%wainfo <enlace o ID>* — Inspección de WhatsApp (canal/grupo/comunidad).
▸ *%pais <país>* — Información de país (modo resumen).
▸ *%checkban <número>* — Verifica si un número de WhatsApp está baneado.
╰×…───────────────────────────────

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('GAMES')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Juegos para jugar directo desde el chat.
▸ *%arkanoid*
> Rompé bloques y despejá la pantalla.
▸ *%arkanoid2*
> Jugá la segunda versión de Arkanoid.
▸ *%flappy*
> Volá entre obstáculos en Flappy Bird.
▸ *%flappy2*
> Jugá la segunda versión de Flappy Bird.
▸ *%ajedrez*
> Jugá una partida de ajedrez.
▸ *%bomberman*
> Poné bombas para abrirte paso y vencer a tus rivales.
▸ *%tateti*
> Jugá al tatetí clásico.
▸ *%tatetipro*
> Probá la versión avanzada del tatetí.
▸ *%astajump*
> Saltá plataformas con Asta y evitá caer.
▸ *%dinorunner*
> Corré con el dinosaurio y esquivá los obstáculos.
▸ *%mario*
> Jugá Super Mario Bros con controles en pantalla.
▸ *%colorrush*
> Reaccioná a tiempo y seguí el desafío de colores.
▸ *%neondodge*
> Esquivá obstáculos en una carrera de neón.
▸ *%kartrush*
> Corré en kart y tratá de llegar primero.
▸ *%golfito*
> Embocá la pelota con la menor cantidad de golpes.
▸ *%poupenales*
> Pateá penales y buscá convertir más goles.
▸ *%torresalien*
> Defendé las torres de las oleadas alienígenas.
▸ *%memoria*
> Encontrá las parejas de cartas iguales.
▸ *%memoria2*
> Jugá la segunda versión del juego de memoria.
▸ *%snake*
> Guiá a la serpiente, comé y evitá chocarte.
▸ *%viborita*
> Jugá la versión alternativa de la viborita.
▸ *%retom <apuesta>*
> Apostá monedas y competí contra otras personas.
▸ *%casinom <apuesta>*
> Apostá monedas en el juego de casino.
▸ *%topgames [juego]*
> Consultá quién tiene el récord y las medallas Top 1.
▸ *%salvapantallas*
> Abrí una pausa animada con frases y diseño de JOA-KING.
▸ *%akinator*
> Jugá Akinator en español respondiendo sus preguntas.
▸ *%geocapi*
> Adiviná la capital que corresponde al país.
▸ *%geomundi*
> Adiviná países y ganá aura.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('FUN')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos para divertirse.
▸ *.screenw · .screenwsp*
> Recrear una vista aproximada del grupo con los mensajes recientes que recibió el bot.
▸ *%topt [tema]*
> Armar un top aleatorio mencionando integrantes del grupo.
▸ *%top3 [tema]*
> Armar un top 3 aleatorio mencionando integrantes del grupo.
▸ *%top5 [tema]*
> Armar un top 5 aleatorio mencionando integrantes del grupo.
▸ *%top10 [tema]*
> Armar un top 10 aleatorio mencionando integrantes del grupo.
▸ *%top20 [tema]*
> Armar un top 20 aleatorio mencionando integrantes del grupo.
▸ *%misexo hombre|mujer*
> Elegirlo una vez; solo el owner puede cambiarlo mencionando al usuario.
▸ *%parejadeldia*
> Elegir la parejita del grupo; se mantiene hasta la medianoche de Argentina.
▸ *%topmujeres [cantidad] [tema]*
> Top aleatorio de mujeres con sexo registrado.
▸ *%tophombres [cantidad] [tema]*
> Top aleatorio de hombres con sexo registrado.
▸ *%topgays*
> Top 5 de gays del grupo.
▸ *#top*
> Ver el top de usuarios.
▸ *%sorteo*
> Elegir usuarios al azar.
▸ *#ship · #shippear · #formarpareja*
> Probar compatibilidad entre usuarios.
▸ *%pregunta · %preguntar <pregunta>*
> Consultar al oráculo y recibir una respuesta aleatoria.
▸ *%parejavotada*
> Votar por una pareja formada con integrantes que registraron su género; hasta 12 opciones por el límite de WhatsApp. Requiere que el bot sea administrador.
▸ *%reinicio parejavotada*
> Reiniciar los tiempos y cancelar la ronda actual para pruebas (solo owner principal).
▸ *%formarpnormal [cantidad]*
> Formar parejas al azar entre hombres y mujeres que registraron su sexo.
▸ *%formarpgay · %formargay [cantidad]*
> Formar parejas al azar entre hombres que registraron su sexo.
▸ *%formarplesbi · %formarlesbi [cantidad]*
> Formar parejas al azar entre mujeres que registraron su sexo.

◈ *TESTS DE PORCENTAJE*
▸ *%manco [@usuario]*
> Test de manco con resultado aleatorio.
▸ *%manca [@usuario]*
> Test de manca con resultado aleatorio.
▸ *%gay [@usuario]*
> Test de gay con resultado aleatorio.
▸ *%gato [@usuario]*
> Test de gato con resultado aleatorio.
▸ *%infiel [@usuario]*
> Test de infiel con resultado aleatorio.
▸ *%perra [@usuario]*
> Test de perra con resultado aleatorio.
▸ *%tonto [@usuario]*
> Test de tonto con resultado aleatorio.
▸ *%puto [@usuario]*
> Test de puto con resultado aleatorio.
▸ *%puta [@usuario]*
> Test de puta con resultado aleatorio.
▸ *%simp [@usuario]*
> Test de simp con resultado aleatorio.
▸ *%gay2 [@usuario]*
> Enviar la foto de perfil con una capa arcoíris y una presentación divertida.
▸ *%malapersona [@usuario]*
> Test de mala persona con resultado aleatorio.
▸ *%homofobico [@usuario]*
> Test de homofobico con resultado aleatorio.
▸ *%inteligente [@usuario]*
> Test de inteligente con resultado aleatorio.
▸ *%amable [@usuario]*
> Test de amable con resultado aleatorio.
▸ *%buitre [@usuario]*
> Test de buitre con resultado aleatorio.
▸ *%colafacil [@usuario]*
> Test de cola fácil con resultado aleatorio.
▸ *%cornudo [@usuario]*
> Test de cornudo con resultado aleatorio.
▸ *%cornuda [@usuario]*
> Test de cornuda con resultado aleatorio.
▸ *%tatiana [@usuario]*
> Test de tatiana con resultado aleatorio.
▸ *%pajero [@usuario]*
> Test de pajero con resultado aleatorio.
▸ *%pajera [@usuario]*
> Test de pajera con resultado aleatorio.
▸ *%antipala [@usuario]*
> Test de antipala con resultado aleatorio.
▸ *%peronista · %pernonista [@usuario]*
> Calcular al azar un porcentaje humorístico de peronista.
▸ *%lesbiana [@usuario]*
> Test de lesbiana con resultado aleatorio.
▸ *%rata [@usuario]*
> Test de rata con resultado aleatorio.
▸ *%vago [@usuario]*
> Test de vago con resultado aleatorio.
▸ *%prostituto [@usuario]*
> Test de prostituto con resultado aleatorio.
▸ *%prostituta [@usuario]*
> Test de prostituta con resultado aleatorio.
▸ *%intenso [@usuario]*
> Test de intenso con resultado aleatorio.
▸ *%chismoso [@usuario]*
> Test de chismoso con resultado aleatorio.
▸ *%dormilon [@usuario]*
> Test de dormilon con resultado aleatorio.
▸ *%fantasma [@usuario]*
> Test de fantasma con resultado aleatorio.
▸ *%despistado [@usuario]*
> Test de despistado con resultado aleatorio.
▸ *%otaku [@usuario]*
> Test de otaku con resultado aleatorio.
▸ *%gracioso [@usuario]*
> Test de gracioso con resultado aleatorio.
▸ *%toxico [@usuario]*
> Test de toxico con resultado aleatorio.
▸ *%dramatico [@usuario]*
> Test de dramatico con resultado aleatorio.
▸ *#personalidad*
> Descubrir tu personalidad.

◈ *PIROPOS Y CHISTES*
▸ *%addpiropo creador + piropo*
> Agregar un piropo a la lista.
▸ *%edit piropo número autor + piropo*
> Editar un piropo de la lista.
▸ *%eliminar piropo número*
> Eliminar un piropo de la lista.
▸ *%list piropo*
> Ver todos los piropos numerados.
▸ *%piropo @usuario*
> Dedicar un piropo aleatorio.
▸ *%add chiste autor + [categoria +] chiste*
> Agregar un chiste a la lista.
▸ *%edit chiste número autor + chiste*
> Editar un chiste de la lista.
▸ *%eliminar chiste número*
> Eliminar un chiste de la lista.
▸ *%list chiste*
> Ver todos los chistes numerados.
▸ *%chiste [@usuario] [categoria]*
> Dedicar un chiste; si no indicas categoría, elige entre todos.

◈ *OTROS*
▸ *%horoscopo signo hoy|ayer|mañana*
> Consultar el horóscopo traducido con su fecha.
▸ *#afk + [motivo]*
> Avisar que estás ausente.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('PROFILES')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos de *Perfil* para ver y configurar tu perfil.
▸ *#leaderboard · #lboard · #top + <Paginá>*
> Top de usuarios con más experiencia.
▸ *#level · #lvl + <@Mencion>*
> Ver tu nivel y experiencia actual.
▸ *%editprofile*
> Editar los datos de tu perfil.
▸ *%edit birth*
> Configurar la fecha de cumpleaños.
▸ *%edit genre*
> Configurar el género del perfil.
▸ *%edit pais*
> Configurar el país del perfil.
▸ *%edit desc*
> Configurar la descripción del perfil.
▸ *#marry · #casarse + <@Mencion>*
> Proponer matrimonio; responde #marry para aceptar una propuesta.
▸ *#profile + <@Mencion>*
> Ver tu perfil.
▸ *%edit pais + [país]*
> Elegir el país de tu perfil.
▸ *%edit pais auto*
> Detectar el país por el prefijo de tu número.
▸ *#editbirth · #edit birth + [fecha]*
> Establecer tu fecha de cumpleaños.
▸ *#editdescription · #editdesc · #edit description + [Descripcion]*
> Establecer tu descripcion.
▸ *#editgenre · #edit genre + Hombre | Mujer*
> Establecer tu genero.
▸ *#delgenre · #delgenero*
> Eliminar tu género.
▸ *#delbirth + [fecha]*
> Borrar tu fecha de cumpleaños.
▸ *#divorce*
> Divorciarte de tu pareja.
▸ *#deldescription · #deldesc*
> Eliminar tu descripción.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('GROUPS')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos para *Administradores* de grupos.

◈ *TEMAS Y APARIENCIA*
▸ *%edit theme [color/preset/reset]*
> Cambiar color, estilo de texto o fondo del grupo, o restablecerlo.
▸ *%list theme*
> Consultar los temas guardados.
▸ *%add theme <nombre> + <tema>*
> Guardar un tema del grupo.
▸ *%edit theme usar <nombre>*
> Aplicar un tema guardado.
▸ *%del theme <nombre>*
> Eliminar un tema guardado.
▸ *%add themeo <nombre> + <tema>*
> Guardar un tema global (owners; máximo 5).
▸ *%edit themeo usar <nombre>*
> Aplicar un tema global (owners).
▸ *%del themeo <nombre>*
> Eliminar un tema global (owners).

◈ *MENCIONES*
▸ *#tag · #hidetag · %todos · %invocar · %tagall + [mensaje]*
> Envía un mensaje mencionando a todos los usuarios del grupo.
▸ *#tagmujeres + [mensaje opcional]*
> Mencionar a las mujeres que registraron su género.
▸ *#taghombres + [mensaje opcional]*
> Mencionar a los hombres que registraron su género.
▸ *%tagios + [mensaje opcional]*
> Mencionar a los iPhone detectados; los no identificados se presumen iPhone.
▸ *%tagoid · %tagiod + [mensaje opcional]*
> Mencionar a los Android detectados.

◈ *PROTECCIÓN Y CONTROL*
▸ *%on alertas*
> Activar avisos de entradas, salidas, cambios de admin y solicitudes de ingreso.
▸ *%off alertas*
> Desactivar avisos de entradas, salidas, cambios de admin y solicitudes de ingreso.
▸ *%on antilink*
> Activar borrado de enlaces externos conservando los oficiales del bot.
▸ *%off antilink*
> Desactivar borrado de enlaces externos conservando los oficiales del bot.
▸ *%on antisticker [audio|simple]*
> Activar borrado de stickers con audio, sin audio o ambos.
▸ *%off antisticker [audio|simple]*
> Desactivar borrado de stickers con audio, sin audio o ambos.
▸ *%on bot*
> Activar el bot en el grupo.
▸ *%off bot*
> Desactivar el bot en el grupo.
▸ *%on @bot*
> Activar solo el bot mencionado.
▸ *%off @bot*
> Desactivar solo el bot mencionado.
▸ *#close · #cerrar*
> Cerrar el grupo para que solo los administradores puedan enviar mensajes.
▸ *#demote + <@usuario> | {mencion}*
> Descender a un usuario de administrador.

◈ *BIENVENIDAS Y DESPEDIDAS*
▸ *#welcome · #bienvenida + [enable/disable]*
> Activar/desactivar los mensajes cuando se une alguien.
▸ *#bye · #despedida + [enable/disable]*
> Activar/desactivar los mensajes cuando alguien se va o es removido.
▸ *#reset welcome*
> Restaurar el mensaje de bienvenida predeterminado.
▸ *#reset bye*
> Restaurar el mensaje de despedida predeterminado.
▸ *#editbye · #edit bye + [texto]*
> Personalizar la despedida; admite {user}, {group}, {members}, {date}, {time}, {desc} y sus alias en español.
▸ *#editprimary · #edit primary + [@bot]*
> Establece un bot como primario del grupo.
▸ *#editwelcome · #edit welcome + [texto]*
> Personalizar la bienvenida; admite {user}, {group}, {members}, {date}, {time}, {desc} y sus alias en español.

◈ *MENSAJES PROGRAMADOS*
▸ *%on botamigo*
> Activar cuatro saludos fijos y hasta seis mensajes programados por admins.
▸ *%off botamigo*
> Desactivar cuatro saludos fijos y hasta seis mensajes programados por admins.
▸ *%add botamigo HH:MM + mensaje*
> Programar un mensaje personalizado.
▸ *%edit botamigo número + HH:MM + mensaje*
> Modificar un mensaje programado.
▸ *%del botamigo número*
> Borrar un mensaje personalizado; los cuatro saludos fijos no se editan.
▸ *%list botamigo*
> Consultar mensajes y horarios.

◈ *GESTIÓN DE INTEGRANTES*
▸ *#kick + <@usuario> | {mencion}*
> Expulsar a un usuario del grupo.
▸ *%ban + <@usuario> | {responder mensaje}*
> Impedir que un usuario use los comandos del bot.
▸ *%list ban*
> Ver usuarios y chats baneados.
▸ *%unban + <@usuario> | {responder mensaje}*
> Restaurar el acceso a los comandos del bot.
▸ *%on onlyadmin*
> Activar modo de respuesta exclusiva a admins y owners del grupo.
▸ *%off onlyadmin*
> Desactivar modo de respuesta exclusiva a admins y owners del grupo.
▸ *#open · #abrir*
> Abrir el grupo para que todos los usuarios puedan enviar mensajes.
▸ *#promote + <@usuario> | {mencion}*
> Ascender a un usuario a administrador.
▸ *#add · #añadir · #agregar + {número}*
> Invita a un usuario a tu grupo.
▸ *admins · %admins + [texto]*
> Mencionar a los admins para solicitar ayuda.
▸ *#restablecer · #revoke*
> Restablecer enlace del grupo.
▸ *#addwarn · #warn + <@usuario> | {mencion}*
> Advertir aún usuario.
▸ *#unwarn · #delwarn + <@usuario> | {mencion}*
> Quitar advertencias de un usuario.
▸ *#advlist · #listadv*
> Ver lista de usuarios advertidos.
▸ *#inactivos*
> Consultar usuarios inactivos.
▸ *#kickinactivos*
> Expulsar usuarios inactivos.
▸ *#listnum [texto]*
> Consultar usuarios con un prefijo de país.
▸ *#kicknum [texto]*
> Expulsar usuarios con un prefijo de país.

◈ *DATOS DEL GRUPO*
▸ *#gpbanner · #groupimg*
> Cambiar la imagen del grupo.
▸ *#gpname · #groupname [texto]*
> Cambiar la nombre del grupo.
▸ *#gpdesc · #groupdesc [texto]*
> Cambiar la descripción del grupo.
▸ *#del · #delete + {citar un mensaje}*
> Eliminar un mensaje.
▸ *%linea*
> Ver quién aparece en línea según la presencia de WhatsApp.
▸ *%linea2*
> Consultar los mensajes en memoria.
▸ *#gp · #infogrupo*
> Ver la Informacion del grupo.

◈ *COMANDOS PERSONALIZADOS*
▸ *%add cmd <nombre> + <respuesta>*
> Crear una respuesta personalizada para el grupo (admins).
▸ *%list cmd*
> Listar las respuestas personalizadas del grupo (admins).
▸ *%edit cmd <nombre> + <respuesta>*
> Editar una respuesta personalizada (admins).
▸ *%del cmd <nombre>*
> Borrar una respuesta personalizada (admins).

◈ *MÓDULOS DEL GRUPO*
▸ *%on economy · %on economia*
> Activar trabajos, recompensas, banco y apuestas con coins.
▸ *%off economy · %off economia*
> Desactivar trabajos, recompensas, banco y apuestas con coins.
▸ *%on gacha*
> Activar tiradas, reclamos e intercambio de personajes Gacha.
▸ *%off gacha*
> Desactivar tiradas, reclamos e intercambio de personajes Gacha.
▸ *%on nsfw*
> Activar comandos de contenido para adultos (aparecen en el menú al activarlos).
▸ *%off nsfw*
> Desactivar comandos de contenido para adultos (aparecen en el menú al activarlos).
▸ *#link*
> Ver enlace de invitación del grupo.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───ׅ

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('IMPOSTOR')}✰*.:｡✧*.｡:｡*.｡✱ ───
> El juego de deducción secreto para jugar en grupo.
▸ *%menuimpostor*
> Guía completa de la sala, los roles, las rondas, los votos y la administración.
▸ *%impostor crear [categoría|random]*
> Crear sala; sin categoría se anuncia la elegida y con random el impostor recibe tres opciones.
▸ *%impostor entrar*
> Unirte a una sala.
▸ *%impostor salir*
> Salir de la sala.
▸ *%impostor iniciar*
> Iniciar la partida con al menos 3 personas.
▸ *%impostor rol código [once]*
> Consultar el rol privado; se borra en 10 segundos. Con once, recibí una imagen de una vista.
▸ *%impostor decir <pista>*
> Dar una pista en el orden aleatorio.
▸ *%impostor votar @persona*
> Votar para encontrar al impostor.
▸ *%impostor cambiar categoria [categoria]*
> Cambiar categoría antes de iniciar o entre partidas; sin categoría, el bot elige al azar.
▸ *%impostor skip*
> Reiniciar la palabra.
▸ *%impostor quitar @persona*
> Quitar un jugador.
▸ *%impostor agregar @persona*
> Agregar un jugador.
▸ *%impostor finalizar*
> Cerrar la sala.
▸ *%add impostor <palabra> + <categoría>*
> Agregar una palabra al catálogo compartido (admins y owner).
▸ *%add impostorc <categoría>*
> Crear una categoría (admins y owner).
▸ *%list impostorc*
> Listar las categorías del catálogo.
▸ *%del impostor <palabra>*
> Eliminar una palabra del catálogo (admins y owner).
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('MUDAE')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Coleccioná personajes en este grupo.
▸ *%menumudae*
> Ver comandos e instrucciones de Mudae.
▸ *%casinom <cantidad>*
> Apostar hasta 500 de la moneda configurada en Mudae: podés duplicarla o perder la apuesta.
▸ *%retom <apuesta>*
> Abrir un reto con la moneda de Mudae.
▸ *%retom <apuesta> entrar*
> Unirte al reto; todos apuestan lo mismo y eligen del 1 al 10.
▸ *%retom iniciar*
> Iniciar la ronda (creador del reto).
▸ *%retom número <1-10>*
> Elegir un número; el pozo se reparte entre quienes acierten.
▸ *%list mudae hechizos*
> Ver las diez cartas temporales, sus efectos y quién las tiene.

◈ *TIRADAS Y PERSONAJES*
▸ *%rw*
> Hacer una tirada para reclamar personajes.
▸ *%quitarp*
> Liberar un personaje propio.
▸ *%regalarp*
> Regalar un personaje propio.
▸ *%suertep*
> Cambiar un personaje propio por suerte cada 12 horas.
▸ *%muterw*
> Ocultar las menciones de tus reclamos.
▸ *%unmuterw*
> Reactivar las menciones de tus reclamos.
▸ *%topk*
> Consultar el ranking de monedas.
▸ *%clashr <tag de jugador>*
> Consultar perfil, estadísticas y mazo actual de Clash Royale.
▸ *%cd*
> Consultar los tiempos de espera.
▸ *%votarp <personaje>*
> Votar para habilitar tiradas.
▸ *%probabilidad gift [nombre] + subir|bajar*
> Consultar o ajustar la probabilidad de gifts (owner).
▸ *%probabilidad esfera + subir|bajar*
> Consultar o ajustar la probabilidad de esferas (owner).
▸ *%adivinarp*
> Adiviná el personaje en 4 minutos; al terminar, esperá 2 minutos para iniciar otra ronda.

◈ *INTERCAMBIOS Y COLECCIÓN*
▸ *%cambiarp · %tradepj · %acambio*
> Intercambiá personajes; la otra persona tiene 1 minuto para aceptar.
▸ *%cambiarp <cantidad> + <pj ajeno>*
> Ofrecer moneda por un personaje.
▸ *%cambiarp <tu pj> + <cantidad> + @usuario*
> Ofrecer tu personaje a cambio de moneda.
▸ *%personajes [página] [@usuario] · %pjs · %inv [página] [@usuario]*
> Ver tu colección o consultar la de otra persona, en partes de hasta 100 (ej.: *%pjs 2 @usuario*).
▸ *%topp [ + álbum ] · %toppj [ + álbum ]*
> Consultar rankings de personajes, opcionalmente por álbum.
▸ *%gpjs*
> Ver el top 50 por valor; oculta los GIF no reclamados.
▸ *%vp <personaje>*
> Ver la ficha de un personaje.
▸ *%overp <personaje>*
> Ver el GIF antes del reclamo (owner).
▸ *%info mudae · %infomudae*
> Consultar estadísticas del grupo.
▸ *%infop <personaje>*
> Consultar ficha y número de quien agregó el personaje.
▸ *%ainfo <álbum> [página]*
> Consultar personajes de un álbum.
▸ *%albumesp [página] · %albumesp asc · %albumesp desc*
> Consultar álbumes ordenados por cantidad; asc incluye primero los que tienen 0 personajes.

◈ *CONTRIBUCIONES AL CATÁLOGO*
▸ *%buscarpjs <serie>*
> Buscar una serie en Mudae.net y mostrar hasta 100 nombres de personajes.
▸ *%nuevoalbum [nombre]*
> Owner: responde al resultado de %buscarpjs para crear un álbum con esos personajes sin imagen.
▸ *%addalbum <nombre>*
> Sugerir un álbum.
▸ *%addpj <álbum> + <nombre>*
> Sugerir un personaje; admins y owners pueden agregarlo directamente. Cada aceptado suma 1 RW extra, hasta 10 guardados.
▸ *%pjsimg [página]*
> Listar personajes pendientes de imagen.
▸ *%pjsimg + <álbum>*
> Listar pendientes de imagen de un álbum.
▸ *%imgpj [nombre] · %imgp [nombre]*
> Buscar una imagen aleatoria o para ese personaje; reaccioná ❤️ para guardar cualquiera de las imágenes mostradas o 😂 para ver otra durante 1 minuto.
▸ *%addimg <nombre>*
> Responde a una imagen para completar personajes pendientes; cada 3 imágenes agregadas suma 1 RW extra, hasta 10 guardados.
▸ *%albumesp*
> Ver todos los álbumes y cuántos personajes tiene cada uno.

◈ *DESEADOS Y VOTOS*
▸ *%wish*
> Guardar un personaje deseado (máximo 3); ganás monedas extra si lo reclamás cuando aparece.
▸ *%wishremove*
> Quitar un personaje deseado.
▸ *%wishlist*
> Consultar tus personajes deseados.
▸ *%votarp <personaje>*
> Votar una vez cada 24 horas para sumar 125 (50 si ya está reclamado) y habilitar una tirada.

◈ *ADMINISTRACIÓN DEL CATÁLOGO*
▸ *%sugp*
> Sugerir un personaje.
▸ *%aprobarp*
> Aprobar una sugerencia de personaje (owner).
▸ *%denegarp*
> Rechazar una sugerencia de personaje (owner).
▸ *%sugalb*
> Sugerir un álbum.
▸ *%aprobaralb*
> Aprobar una sugerencia de álbum (owner).
▸ *%denegaralb*
> Rechazar una sugerencia de álbum (owner).
▸ *%editp álbum + nombre + álbum nuevo + nombre nuevo / nombre exacto + nombre nuevo*
> Editar un personaje (owner).
▸ *%delp*
> Eliminar un personaje (owner).
▸ *%editalbum nombre actual + nombre nuevo*
> Renombrar un álbum y actualizar sus personajes (admin).
▸ *%delalbum*
> Eliminar un álbum (owner).
> Agregar gifts con GIF/video es exclusivo del owner principal +5493513117202.
▸ *%penelizar @usuario + razón*
> Bloquear a una persona de %rw durante 50 minutos (owner).
▸ *%delpena @usuario*
> Quitar la penalización (owner).
▸ *%excluiralb <album>*
> Excluir un álbum por 1 día: cuesta 76 monedas, permite hasta 3 y repetirlo acumula tiempo.
▸ *%onmudae*
> Activar Mudae en este grupo (owner).
▸ *%offmudae*
> Desactivar Mudae en este grupo (owner).
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('ANIME')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos de reacciones de anime.
▸ *#angry · #enojado + <mencion>*
> Estar enojado
▸ *#bath · #bañarse + <mencion>*
> Bañarse
▸ *#bite · #morder + <mencion>*
> Muerde a alguien
▸ *#bleh · #lengua + <mencion>*
> Sacar la lengua
▸ *#blush · #sonrojarse + <mencion>*
> Sonrojarte
▸ *#bored · #aburrido + <mencion>*
> Estar aburrido
▸ *#clap · #aplaudir + <mencion>*
> Aplaudir
▸ *#coffee · #cafe · #café + <mencion>*
> Tomar café
▸ *#cry · #llorar + <mencion>*
> Llorar por algo o alguien
▸ *#cuddle · #acurrucarse + <mencion>*
> Acurrucarse
▸ *#dance · #bailar + <mencion>*
> Sacate los pasitos prohíbidos
▸ *#dramatic · #drama + <mencion>*
> Drama
▸ *#drunk · #borracho + <mencion>*
> Estar borracho
▸ *#eat · #comer + <mencion>*
> Comer algo delicioso
▸ *#facepalm · #palmada + <mencion>*
> Darte una palmada en la cara
▸ *#happy · #feliz + <mencion>*
> Salta de felicidad
▸ *#hug · #abrazar + <mencion>*
> Dar un abrazo
▸ *#impregnate · #preg · #preñar · #embarazar + <mencion>*
> Embarazar a alguien
▸ *#kill · #matar + <mencion>*
> Toma tu arma y mata a alguien
▸ *#kiss · #muak + <mencion>*
> Dar un beso
▸ *#kisscheek · #beso + <mencion>*
> Beso en la mejilla
▸ *#laugh · #reirse + <mencion>*
> Reírte de algo o alguien
▸ *#lick · #lamer + <mencion>*
> Lamer a alguien
▸ *#love · #amor · #enamorado · #enamorada + <mencion>*
> Sentirse enamorado
▸ *#pat · #palmadita · #palmada + <mencion>*
> Acaricia a alguien
▸ *#poke · #picar + <mencion>*
> Picar a alguien
▸ *#pout · #pucheros + <mencion>*
> Hacer pucheros
▸ *#punch · #pegar · #golpear + <mencion>*
> Dar un puñetazo
▸ *#run · #correr + <mencion>*
> Correr
▸ *#sad · #triste + <mencion>*
> Expresar tristeza
▸ *#scared · #asustado · #asustada + <mencion>*
> Estar asustado
▸ *#seduce · #seducir + <mencion>*
> Seducir a alguien
▸ *#shy · #timido · #timida + <mencion>*
> Sentir timidez
▸ *#slap · #bofetada + <mencion>*
> Dar una bofetada
▸ *#sleep · #dormir + <mencion>*
> Tumbarte a dormir
▸ *#smoke · #fumar + <mencion>*
> Fumar
▸ *#spit · #escupir + <mencion>*
> Escupir
▸ *#step · #pisar + <mencion>*
> Pisar a alguien
▸ *#think · #pensar + <mencion>*
> Pensar en algo
▸ *#walk · #caminar + <mencion>*
> Caminar
▸ *#wink · #guiñar + <mencion>*
> Guiñar el ojo
▸ *#cringe · #avergonzarse + <mencion>*
> Sentir vergüenza ajena
▸ *#smug · #presumir + <mencion>*
> Presumir con estilo
▸ *#smile · #sonreir + <mencion>*
> Sonreír con ternura
▸ *#highfive · #5 + <mencion>*
> Chocar los cinco
▸ *#bully · #bullying + <mencion>*
> Molestar a alguien
▸ *#handhold · #mano + <mencion>*
> Tomarse de la mano
▸ *#wave · #ola · #hola + <mencion>*
> Saludar con la mano
▸ *#ppcouple · #ppcp*
> Genera imágenes para amistades o parejas.
╰ׅ͜─֟͜─͜─ٞ͜─͜─๊͜─͜─๋͜─⃔═̶፝֟͜═̶⃔─๋͜─͜─͜─๊͜─ٞ͜─͜─֟͜┈ࠢ͜╯


╭───✱*.｡:｡✱*.:｡✧*✰GACHA✰*.:｡✧*.｡:｡*.｡✱ ───
> Gacha clasica: activala con *${usedPrefix}on gacha*. Usa *${usedPrefix}menumudae* para la coleccion Mudae del bot.

◈ *TIRADAS Y COLECCIÓN*
▸ *%rollwaifu*
> Lanza un personaje aleatorio para que el grupo pueda reclamarlo.
▸ *%claim · %c · %reclamar (responde al personaje)*
> Reclama el personaje que salio en una tirada.
▸ *%harem · %waifus · %claims*
> Consulta tu coleccion de personajes reclamados.

◈ *PERSONAJES Y CAMBIOS*
▸ *%givechar · %givewaifu · %regalar + @usuario + personaje*
> Regala uno de tus personajes a otro usuario.
▸ *%robwaifu · %robarwaifu + @usuario*
> Intenta robar un personaje de la coleccion de otro usuario.
▸ *%trade · %intercambiar + personajes*
> Intercambia personajes con otro usuario.
▸ *%sell · %vender + personaje + precio*
> Poner un personaje a la venta.
▸ *%buychar · %buyc + personaje*
> Comprar un personaje disponible.
▸ *%removesale · %removerventa*
> Retirar de la venta un personaje propio.
▸ *%haremshop · %wshop*
> Consultar la tienda.
▸ *%giveallharem + @usuario*
> Regala toda tu coleccion a otro usuario.

◈ *INFORMACIÓN Y FAVORITOS*
▸ *%ginfo · %infogacha · %gachainfo*
> Consulta tus datos y progreso en la Gacha.
▸ *%serielist · %animelist*
> Muestra las series disponibles en la coleccion.
▸ *%charinfo · %winfo + personaje*
> Consulta la informacion de un personaje.
▸ *%charimage · %waifuimage + personaje*
> Buscar imágenes de un personaje.
▸ *%charvideo + personaje*
> Buscar videos de un personaje.
▸ *%setfav*
> Configurar tu personaje favorito.
▸ *%favtop · %favboard*
> Consultar el ranking de personajes favoritos.
▸ *%deletefav · %delfav*
> Eliminar tu favorito.
▸ *%waifusboard · %waifustop · %topwaifus · %wtop*
> Consulta el ranking de personajes por valor.

◈ *ADMINISTRACIÓN*
▸ *%delchar · %deletewaifu · %delwaifu*
> Elimina un personaje de la coleccion (administracion).
▸ *%setclaimmsg · %setclaim*
> Configurar el mensaje que aparece al reclamar.
▸ *%delclaimmsg · %resetclaimmsg*
> Restablecer el mensaje de reclamo.
\u2570\u2500\u2500\u2500\u2500\u2500\u2500`.trim()
const nsfwSection = `\u256d--- ${toRegionalText('NSFW')}\u2730---
> Contenido para adultos; aparece al activar *${usedPrefix}on nsfw*.
▸ *%xvideos <búsqueda>* — Xvideos Search (EvoGB).
▸ *%danbooru <keyword>* — Danbooru (EvoGB).
▸ *%gelbooru <keyword> [json]* — Gelbooru (EvoGB).
▸ *%safebooru <keyword>* — Safebooru (EvoGB).
▸ *%femboy* — Femboy Anime aleatorio (EvoGB).
▸ *%furro [type]* — Furro aleatorio (EvoGB).
▸ *%hentai [type]* — Hentai aleatorio (EvoGB).
▸ *%yuri [type]* — Yuri aleatorio (EvoGB).
▸ *%yuri2 [type]* — Yuri V2 aleatorio (EvoGB).
▸ *%nsfwinteraction <type>* — Interacción NSFW (EvoGB).
▸ *%porngay [type]* — Imagen Porn Gay (EvoGB).
▸ *%pornvideo* — Video Porn Gay aleatorio (EvoGB).
▸ *%detectnsfw [url_imagen]* — Detector NSFW Lite (EvoGB).
\u2570\u2500\u2500\u2500\u2500\u2500`.trim()

if (chat?.nsfw === true) {
  const gachaHeading = txt.indexOf('GACHA')
  const gachaStart = gachaHeading >= 0 ? txt.lastIndexOf('\n', gachaHeading) : -1
  if (gachaStart >= 0) txt = `${txt.slice(0, gachaStart)}\n\n${nsfwSection}${txt.slice(gachaStart)}`
}
if (requestedSection && !['all', 'allmenu', 'todo', 'completo'].includes(requestedSection)) {
const sectionAliases = {
descargar: 'DESCARGAS',
sticker: 'STICKER STUDIO',
stickers: 'STICKER STUDIO',
'sticker studio': 'STICKER STUDIO',
stickerstudio: 'STICKER STUDIO',
descargas: 'DESCARGAS',
download: 'DESCARGAS',
downloads: 'DESCARGAS',
socket: 'SOCKETS',
sockets: 'SOCKETS',
util: 'UTILITIES',
utilities: 'UTILITIES',
tools: 'UTILITIES',
fun: 'FUN',
diversion: 'FUN',
diversiones: 'FUN',
game: 'GAMES',
games: 'GAMES',
perfil: 'PROFILES',
perfiles: 'PROFILES',
profile: 'PROFILES',
profiles: 'PROFILES',
grupo: 'GROUPS',
grupos: 'GROUPS',
groups: 'GROUPS',
mudae: 'MUDAE',
gacha: 'GACHA',
impostor: 'IMPOSTOR',
nsfw: 'NSFW',
}
const sectionName = sectionAliases[requestedSection]
if (!sectionName) {
return conn.reply(
  m.chat,
  `Sección no encontrada. Probá: *${usedPrefix}menu descargar*, *${usedPrefix}menu sticker*, *${usedPrefix}menu sockets*, *${usedPrefix}menu games*, *${usedPrefix}menu fun*, *${usedPrefix}menu perfiles*, *${usedPrefix}menu grupos*, *${usedPrefix}menu impostor*, *${usedPrefix}menu mudae* o *${usedPrefix}menu nsfw* (si est? activado).`,
  m
)
}
const regionalHeadingIndex = txt.indexOf(`${toRegionalText(sectionName)}✰`)
const headingIndex = regionalHeadingIndex >= 0 ? regionalHeadingIndex : txt.indexOf(`${sectionName}✰`)
const sectionStart = txt.lastIndexOf('\n╭', headingIndex)
const sectionEnd = txt.indexOf('\n╰', headingIndex)
const firstSectionStart = txt.indexOf('\n╭')
if (headingIndex < 0 || sectionStart < 0 || sectionEnd < 0 || firstSectionStart < 0) {
return conn.reply(m.chat, `No pude cargar la sección ${requestedSection} del menú.`, m)
}
const intro = txt.slice(0, firstSectionStart)
const footerEnd = txt.indexOf('\n', sectionEnd + 1)
const section = txt.slice(sectionStart + 1, footerEnd < 0 ? txt.length : footerEnd)
txt = `${intro}

${section}`
}
 const customAppsPath = path.resolve('lib/custom-html-apps.json')
 let customApps = []
 try {
   const registry = JSON.parse(await fs.readFile(customAppsPath, 'utf8'))
   customApps = Array.isArray(registry.apps) ? registry.apps : []
 } catch (error) {
   if (error.code !== 'ENOENT') console.error('[MENU] No se pudieron cargar las mini apps:', error?.message || error)
 }
 for (const app of customApps) {
   const headingIndex = txt.indexOf(`${toRegionalText(String(app.section || '').toUpperCase())}✰`)
   if (headingIndex < 0) continue
   const sectionEnd = txt.indexOf('\n╰', headingIndex)
   if (sectionEnd < 0) continue
   const menuLine = `
 ✿  *${usedPrefix}${app.name}*
> 𓃦 ${app.description || 'Abrir mini app interactiva.'}`
   txt = `${txt.slice(0, sectionEnd)}${menuLine}${txt.slice(sectionEnd)}`
 }
const menuPayload = withNewsletterForwardContext({
 text: formatMenuCopy(txt.replaceAll('#', usedPrefix)),
 contextInfo: { mentionedJid: [userId] },
})
if (['menu', 'menú', 'help', 'vercatagorias', 'vercategorias', 'allmenu'].includes(invokedCommand)) {
  return sendMenuMessage(conn, m.chat, menuPayload.text, {
    quoted: m,
    mentions: [userId],
    contextInfo: menuPayload.contextInfo,
  })
}
await conn.sendMessage(m.chat, menuPayload, { quoted: m })
}

handler.help = ['menu [sección]', 'menu all', 'allmenu']
handler.tags = ['main']
handler.command = ['menu', 'menú', 'help', 'vercatagorias', 'vercategorias', 'allmenu']

export default handler
