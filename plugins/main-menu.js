import fs from 'fs/promises'
import path from 'path'
import { withNewsletterForwardContext } from '../lib/newsletter-forward.js'
import { formatMenuCopy } from '../lib/menu-typography.js'
import { sendInteractiveList } from '../lib/interactive-menus.js'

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
let mentionedJid = await m.mentionedJid
let userId = mentionedJid && mentionedJid[0] ? mentionedJid[0] : m.sender
const settings = global.db.data.settings?.[conn.user.jid]
const groupLink = settings?.menugrupo || global.group || 'Por configurar'
const channelLink = settings?.menucanal || global.channel || 'Por configurar'

let txt = `
✦ *𝑩𝒊𝒆𝒏𝒗𝒆𝒏𝒊𝒅𝒂* ✦
¡Hola, @${userId.split('@')[0]}! Soy *${botname}*.

❀ *Grupo principal* » ${groupLink}
❀ *Canal* » ${channelLink}

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('DESCARGAS')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos de *Descargas* para descargar archivos de varias fuentes.
 ✿  *#tiktok • #tt* + [Link] / [busqueda]
> 𓃦 Descargar un video de TikTok.
 ✿  *#wagroups • #wpgroups* + [tema]
> 𓃦 Buscar enlaces de grupos públicos de WhatsApp.
 ✿  *#mediafire • #mf* + [Link]
> 𓃦 Descargar un archivo de MediaFire.
 ✿  *#mega • #mg* + [Link]
> 𓃦 Descargar un archivo de MEGA.
 ✿  *%playc • %playv* + [Canción / Link]
> 𓃦 Descargar audio (%playc) o vídeo (%playv) de YouTube.
 ✿  *#facebook • #fb* + [Link]
> 𓃦 Descargar un video de Facebook.
 ✿  *#twitter • #x* + [Link]
> 𓃦 Descargar un video de Twitter/X.
 ✿  *#ig • #instagram* + [Link]
> 𓃦 Descargar un reel de Instagram.
 ✿  *#pinterest • #pin* + [busqueda] / [Link]
> 𓃦 Buscar y descargar imagenes de Pinterest.
 ✿  *#image • #imagen* + [busqueda]
> 𓃦 Buscar y descargar imagenes de Google.
 ✿  *%imgg [busqueda]*
> 𓃦 Buscar una imagen en Google Imágenes.
 ✿  *#apk • #modapk* + [busqueda]
> 𓃦 Descargar un apk de Aptoide.
 ✿  *#ytsearch • #search* + [busqueda]
> 𓃦 Buscar videos de YouTube.
 ✿  *#spotify • #splay* + [Link / busqueda]
> 𓃦 Descargar música de Spotify.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('SOCKETS')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos para registrar tu propio Bot.
 ✿  *#qr • #code*
> 𓃦 Crear un Sub-Bot con un codigo QR/Code
 ✿  *#bots*
> 𓃦 Ver cuántos bots están conectados y los números de sus subbots.
 ✿  *#subbots • #subbot [id] grupos*
> 𓃦 Consultar subbots conectados y los grupos de uno.
 ✿  *#editsubbot [número]*
> 𓃦 Cambiar el máximo de subbots (owner principal).
 ✿  *#disconnectbot [@subbot]*
> 𓃦 Desconectar un subbot (owner) o tu propio subbot.
 ✿  *#status • #estado*
> 𓃦 Ver estado del bot.
 ✿  *#p • #ping*
> 𓃦 Medir tiempo de respuesta.
 ✿  *#join* + [Invitacion]
> 𓃦 Unir al bot a un grupo.
 ✿  *#leave • #salir*
> 𓃦 Salir de un grupo.
 ✿  *#logout*
> 𓃦 Cerrar sesion del bot.
 ✿  *#editpfp • #editimage • #edit pfp*
> 𓃦 Cambiar la imagen de perfil
 ✿  *#editstatus • #editbio • #edit status* + [estado]
> 𓃦 Cambiar el estado del bot
 ✿  *#editusername • #edituser • #edit username* + [nombre]
> 𓃦 Cambiar el nombre de usuario
 ✿  *#edit menucanal • #edit menugrupo* + [enlace]
> 𓃦 Cambiar los enlaces de la bienvenida (owner o socket).
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('STICKER')}✰*.:｡✧*.｡:｡*.｡✱ ───
> Comandos para crear, editar y compartir stickers.
 ✿  *#editmeta* + [autor] | [pack] • *#delmeta*
> Cambiar o restablecer el pack y autor por defecto.
 ✿  *#sticker • #s • #wm* + {citar imagen/video}
> Convertir una imagen o video a sticker.
 ✿  *%s2 • %sa2 • %sticker2* + {responder a video/GIF}
> Crear un sticker animado de hasta 10 segundos.
 ✿  *%audiosticker* + {responder a un audio/video}
> Marcar una pista por 5 minutos; se usa una vez.
 ✿  *%sa audio • %sa3 audio • %sa2 audio* + {video, imagen o sticker citado}
> Crear stickers sonoros; SA2 es premium y SA3 no.
 ✿  *+ cuadro [+ arriba|centro|abajo]* al final de un comando compatible
> Recortar el medio a un sticker cuadrado; si omitís la posición, usa el centro.
 ✿  *%stickerreact • %rst • %add reaccion • %edit reaccion • %del reaccion • %list reaccion*
> Guardar stickers como reacciones automáticas o nativas.
 ✿  *%repoststicker • %copiarsticker • #toimg • #img • #take • #wm*
> Reenviar, convertir o cambiar el pack de un sticker.
 ✿  *#brat • #bratv • #abrat • #abratv • #lbrat • #lbratv • #l2brat • #l2bratv • #qc • #emojimix • .fms*
> Crear stickers con texto y audio en voces argentinas, Loquendo o Loquendo2.
╰×…───────────────────────────────

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('UTILITIES')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos de *Útilidades*.
 ✿  *#help • #menu*
> 𓃦 Ver el menú de comandos.
 ✿  *#menu <sección>*
 ✿  *%uactualizacion • %uact*
> Ver las últimas novedades del bot.
> 𓃦 Ver una parte del menú, por ejemplo *#menu descargar* o *#menu mudae*.
 ✿  *#sc • #script*
> 𓃦 Link del repositorio oficial del Bot.
 ✿  *#sug • #suggest • %sugerir*
> 𓃦 Sugerir nuevas funciones al desarrollador.
 ✿  *#reporte • #reportar*
> 𓃦 Reportar fallas o problemas del bot.
 ✿  *#calcular • #cal*
> 𓃦 Calcular tipos de ecuaciones.
 ✿  *#getpic • #pfp* + [@usuario]
> 𓃦 Ver la foto de perfil de un usuario.
 ✿  *#say* + [texto]
> 𓃦 Repetir un mensaje
 ✿  *%fakemsg* [texto ficticio + respuesta del bot] {respondiendo a un mensaje}
> 𓃦 Probar el texto citado y la respuesta visible del bot.
 ✿  *%fakemsg2* [texto] {respondiendo a un mensaje}
> 𓃦 Editar un mensaje citado (admins del grupo o owner).
 ✿  *%rev @persona|número* {o respondiendo a un mensaje suyo}
> 𓃦 Recuperar el último mensaje borrado de esa persona en este chat; admite texto, imágenes y videos.
 ✿  *%owner*
> 𓃦 Recibir el contacto del owner con su Instagram.
 ✿  *%owners*
> 𓃦 Recibir los contactos de todos los owners del bot.
 *%gruposbot | %botgrupos*
> Consultar los grupos donde esta el bot (owner).
 ✿  *%addowner @usuario • %delowner @usuario*
> 𓃦 El owner principal puede agregar o quitar owners del bot.
 ✿  *%edit canalmsg <link> + <nombre>*
> 𓃦 Elegir el canal que aparecerá como origen en RW, fichas de personajes y menús (owner).
 ✿  *%vozarg • %vozloquendo • %vozloquendo2 • %vozanime* + [texto]
> 𓃦 Un audio por minuto y usuario; máximo 1200 caracteres.
 ✿  *%vozfemenina • %vozmasculina • %vozniño • %vozanciano*
> 𓃦 Responde a una nota de voz para aplicarle un efecto local.
 ✿  *#ejecutar* + [HTML] o respondiendo a un mensaje con HTML
> 𓃦 Enviar una mini-app interactiva para WhatsApp Android.
 ✿  *#ejecutar2* + [HTML] o respondiendo a un mensaje con HTML
> Enviar una mini-app con la presentación AIRich de los juegos.
 ✿  *%codi* {respondiendo a un mensaje}
> 𓃦 Extraer el codigo de un mensaje citado.
 ✿  *%intcode <nombre> + <seccion> + <descripcion>* {owner; respondiendo a HTML o .txt}
> 𓃦 Registrar una mini-app HTML desde un codigo citado o un documento de texto.
 ✿  *%on noveruna • %off noveruna*
> 𓃦 Activar o desactivar la captura de mensajes de una sola vez en este chat (owner).
 ✿  *%set noveruna • %info noveruna*
> 𓃦 Usá %set noveruna dentro del chat o grupo elegido para configurar el destino; %info consulta el estado (owner creador).
 ✿  *%on antidelete private • %off antidelete private*
> 𓃦 Recuperar en el grupo destino los mensajes borrados en este grupo, con el nombre del grupo y de quien lo borró (admin).
 ✿  *%set antideleteprivate • %info antideleteprivate*
> 𓃦 Usá %set dentro del grupo donde querés recibirlos; %info muestra el destino. Luego activá antidelete private en cada grupo vigilado (owner).
 ✿  *%leerqr* + {imagen con QR} • *%createqr* + [texto o enlace]
> 𓃦 Leer el contenido de un QR o crear un código QR como imagen.
 ✿  *#gitclone* + [Link]
> 𓃦 Descargar un repositorio de Github.
 ✿  *#enhance • #remini • #hd*
> 𓃦 Mejorar calidad de una imagen.
 ✿  *#letra • #style* 
> 𓃦 Cambia la fuente de las letras.
 ✿  *%textgirar • %textblack*
> 𓃦 Girar el texto o convertirlo en letras cuadradas.
 ✿  *#read • #readviewonce*
> 𓃦 Ver imágenes viewonce.
 ✿  *#ss • #ssweb*
> 𓃦 Ver el estado de una página web.
 ✿  *#translate • #traducir • #trad*
> 𓃦 Traducir palabras en otros idiomas.
 ✿  *#whatmusic • #shazam* + {citar audio}
> 𓃦 Identificar una canción.
 ✿  *#tenor • #tenorsearch* + [busqueda]
> 𓃦 Buscar GIFs.
 ✿  *#lyrics* + [cancion]
> 𓃦 Buscar la letra de una canción.
 ✿  *#averiguar* + [nombre o CUIT | edad | provincia | localidad]
> 𓃦 Consultar información disponible.
 ✿  *%geoip [IP]*
> 𓃦 Consultar datos aproximados de una IP pública y ver su ubicación en un mapa.
 ✿  *#igstalk* + [usuario]
> 𓃦 Consultar un perfil de Instagram.
 ✿  *#ignofollow* + [usuario]
> 𓃦 Comparar seguidores y seguidos de Instagram.
 ✿  *#ia • #gemini*
> 𓃦 Preguntar a Chatgpt.
 ✿  *#iavoz • #aivoz*
> 𓃦 Hablar o preguntar a chatgpt mexicano modo voz.
 ✿  *#tourl • #catbox*
> 𓃦 Convertidor de imágen/video en urls.
 ✿  *#wiki • #wikipedia*
> 𓃦 Investigar temas a través de Wikipedia.
 ✿  *#dalle • #flux*
> 𓃦 Crear imágenes con texto mediante IA.
 ✿  *#npmdl • #nmpjs*
> 𓃦 Descargar paquetes de NPMJS.
 ✿  *#google*
> 𓃦 Realizar búsquedas por Google.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('GAMES')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Juegos para jugar directo desde el chat.
 ✿  *%arkanoid*
> Rompé bloques y despejá la pantalla.
 ✿  *%arkanoid2*
> Jugá la segunda versión de Arkanoid.
 ✿  *%flappy*
> Volá entre obstáculos en Flappy Bird.
 ✿  *%flappy2*
> Jugá la segunda versión de Flappy Bird.
 ✿  *%ajedrez*
> Jugá una partida de ajedrez.
 ✿  *%bomberman*
> Poné bombas para abrirte paso y vencer a tus rivales.
 ✿  *%tateti*
> Jugá al tatetí clásico.
 ✿  *%tatetipro*
> Probá la versión avanzada del tatetí.
 ✿  *%astajump*
> Saltá plataformas con Asta y evitá caer.
 ✿  *%dinorunner*
> Corré con el dinosaurio y esquivá los obstáculos.
 ✿  *%mario*
> Jugá Super Mario Bros con controles en pantalla.
 ✿  *%colorrush*
> Reaccioná a tiempo y seguí el desafío de colores.
 ✿  *%neondodge*
> Esquivá obstáculos en una carrera de neón.
 ✿  *%kartrush*
> Corré en kart y tratá de llegar primero.
 ✿  *%golfito*
> Embocá la pelota con la menor cantidad de golpes.
 ✿  *%poupenales*
> Pateá penales y buscá convertir más goles.
 ✿  *%torresalien*
> Defendé las torres de las oleadas alienígenas.
 ✿  *%memoria*
> Encontrá las parejas de cartas iguales.
 ✿  *%memoria2*
> Jugá la segunda versión del juego de memoria.
 ✿  *%snake*
> Guiá a la serpiente, comé y evitá chocarte.
 ✿  *%viborita*
> Jugá la versión alternativa de la viborita.
 ✿  *%retom <apuesta>*
> Apostá monedas y competí contra otras personas.
 ✿  *%casinom <apuesta>*
> Apostá monedas en el juego de casino.
 ✿  *%topgames [juego]*
> Consultá quién tiene el récord y las medallas Top 1.
 ✿  *%salvapantallas*
> Abrí una pausa animada con frases y diseño de JOA-KING.
 ✿  *%akinator*
> Jugá Akinator en español respondiendo sus preguntas.
 ✿  *%geocapi*
> Adiviná la capital que corresponde al país.
 ✿  *%geomundi*
> Adiviná países y ganá aura.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('FUN')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos para divertirse.
 ✿  *.screenw • .screenwsp*
> 𓃦 Recrear una vista aproximada del grupo con los mensajes recientes que recibió el bot.
 ✿  *%topt [tema] • %top3 • %top5 • %top10 • %top20 [tema]*
> 𓃦 Armar un top aleatorio mencionando a integrantes del grupo.
 ✿  *%misexo hombre|mujer*
> 𓃦 Elegirlo una vez; solo el owner puede cambiarlo mencionando al usuario.
 ✿  *%parejadeldia*
> 𓃦 Elegir la parejita del grupo; se mantiene hasta la medianoche de Argentina.
 ✿  *%topmujeres [cantidad] [tema] • %tophombres [cantidad] [tema]*
> 𓃦 Tops aleatorios con quienes registraron su sexo.
 ✿  *%topgays*
> 𓃦 Top 5 de gays del grupo.
 ✿  *#top*
> 𓃦 Ver el top de usuarios.
 ✿  *%sorteo*
> 𓃦 Elegir usuarios al azar.
 ✿  *#ship • #shippear • #formarpareja*
> 𓃦 Probar compatibilidad entre usuarios.
 ✿  *%pregunta • %preguntar <pregunta>*
> 𓃦 Consultar al oráculo y recibir una respuesta aleatoria.
 ✿  *%parejavotada*
> 𓃦 Votar por una pareja formada con integrantes que registraron su género; hasta 12 opciones por el límite de WhatsApp. Requiere que el bot sea administrador.
 ✿  *%reinicio parejavotada*
> 𓃦 Reiniciar los tiempos y cancelar la ronda actual para pruebas (solo owner principal).
 ✿  *%formarpnormal [cantidad]*
> 𓃦 Formar parejas al azar entre hombres y mujeres que registraron su sexo.
 ✿  *%formarpgay • %formargay [cantidad]*
> 𓃦 Formar parejas al azar entre hombres que registraron su sexo.
 ✿  *%formarplesbi • %formarlesbi [cantidad]*
> 𓃦 Formar parejas al azar entre mujeres que registraron su sexo.
 ✿  *%manco • %manca • %gay • %gato • %infiel • %perra • %tonto • %puto • %puta • %simp*
> 𓃦 Calcular un porcentaje divertido para vos o para alguien con @mención.
 ✿  *%gay2 [@usuario]*
> 𓃦 Enviar la foto de perfil con una capa arcoíris y una presentación divertida.
 ✿  *%malapersona • %homofobico • %inteligente • %amable • %buitre • %colafacil • %cornudo • %cornuda*
> 𓃦 Más tests de porcentaje para reírse entre amigos.
 ✿  *%tatiana • %pajero • %pajera • %antipala • %peronista • %pernonista • %lesbiana • %rata • %vago*
> 𓃦 También podés probar estos porcentajes con vos o mencionando a alguien.
 ✿  *%prostituto • %prostituta • %intenso • %chismoso • %dormilon • %fantasma • %despistado • %otaku • %gracioso • %toxico • %dramatico*
> 𓃦 Y más resultados graciosos, siempre entre amigos.
 ✿  *#personalidad*
> 𓃦 Descubrir tu personalidad.
 ✿  *%addpiropo creador + piropo*
> 𓃦 Agregar un piropo a la lista.
 ✿  *%edit piropo número autor + piropo*
> 𓃦 Editar un piropo de la lista.
 ✿  *%eliminar piropo número*
> 𓃦 Eliminar un piropo de la lista.
 ✿  *%list piropo*
> 𓃦 Ver todos los piropos numerados.
 ✿  *%piropo @usuario*
> 𓃦 Dedicar un piropo aleatorio.
 ✿  *%add chiste autor + [categoria +] chiste*
> 𓃦 Agregar un chiste a la lista.
 ✿  *%edit chiste número autor + chiste*
> 𓃦 Editar un chiste de la lista.
 ✿  *%eliminar chiste número*
> 𓃦 Eliminar un chiste de la lista.
 ✿  *%list chiste*
> 𓃦 Ver todos los chistes numerados.
 ✿  *%chiste [@usuario] [categoria]*
> 𓃦 Dedicar un chiste; si no indicas categoría, elige entre todos.
 ✿  *%horoscopo signo hoy|ayer|mañana*
> 𓃦 Consultar el horóscopo traducido con su fecha.
 ✿  *#afk* + [motivo]
> 𓃦 Avisar que estás ausente.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('PROFILES')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos de *Perfil* para ver y configurar tu perfil.
 ✿  *#leaderboard • #lboard • #top* + <Paginá>
> 𓃦 Top de usuarios con más experiencia.
 ✿  *#level • #lvl* + <@Mencion>
> 𓃦 Ver tu nivel y experiencia actual.
 ✿  *%editprofile • %edit birth • %edit genre • %edit pais • %edit desc*
> 𓃦 Editar la fecha de cumpleaños, género, país o descripción de tu perfil.
 ✿  *#marry • #casarse* + <@Mencion>
> 𓃦 Proponer matrimonio; responde #marry para aceptar una propuesta.
 ✿  *#profile* + <@Mencion>
> 𓃦 Ver tu perfil.
 ✿  *%edit pais* + [país] | *%edit pais auto*
> 𓃦 Elegir el país de tu perfil o volver a detectarlo por el prefijo del número.
 ✿  *#editbirth • #edit birth* + [fecha]
> 𓃦 Establecer tu fecha de cumpleaños.
 ✿  *#editdescription • #editdesc • #edit description* + [Descripcion]
> 𓃦 Establecer tu descripcion.
 ✿  *#editgenre • #edit genre* + Hombre | Mujer
> 𓃦 Establecer tu genero.
 ✿  *#delgenre • #delgenero*
> 𓃦 Eliminar tu género.
 ✿  *#delbirth* + [fecha]
> 𓃦 Borrar tu fecha de cumpleaños.
 ✿  *#divorce*
> 𓃦 Divorciarte de tu pareja.
 ✿  *#deldescription • #deldesc*
> 𓃦 Eliminar tu descripción.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('GROUPS')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos para *Administradores* de grupos.
 ✿  *%edit theme [color/preset/reset]* • *%list theme*
 ✿  *%add theme <nombre> + <tema>* • *%edit theme usar <nombre>* • *%del theme <nombre>*
 ✿  *%add themeo <nombre> + <tema>* • *%edit themeo usar <nombre>* • *%del themeo <nombre>* (owners; hasta 5 temas globales)
> 𓃦 Cambiar color, estilo del texto o fondo del grupo; guardar temas.
 ✿  *#tag • #hidetag • %todos • %invocar • %tagall* + [mensaje]
> 𓃦 Envía un mensaje mencionando a todos los usuarios del grupo.
 ✿  *#tagmujeres • #taghombres* + [mensaje opcional]
> 𓃦 Mencionar a los integrantes que registraron su género.
 ✿  *%tagios • %tagoid • %tagiod* + [mensaje opcional]
> Menciona iPhone y Android detectados; los no identificados se presumen iPhone.
 ✿  *%on alertas • %off alertas*
> 𓃦 Avisar sobre entradas, salidas, cambios de administradores y solicitudes de ingreso.
 ✿  *%on antilink • %off antilink*
> 𓃦 Borrar enlaces externos y conservar los enlaces oficiales del bot.
 ✿  *%on antisticker [audio|simple] • %off antisticker [audio|simple]*
> 𓃦 Borrar stickers con audio, sin audio o ambos.
 ✿  *%off bot • %on bot*
> 𓃦 Activar/desactivar al bot
 ✿  *%off @bot • %on @bot*
> 𓃦 Activar/desactivar solo al bot mencionado.
 ✿  *#close • #cerrar*
> 𓃦 Cerrar el grupo para que solo los administradores puedan enviar mensajes.
 ✿  *#demote* + <@usuario> | {mencion}
> 𓃦 Descender a un usuario de administrador.
 ✿  *#welcome • #bienvenida* + [enable/disable]
> 𓃦 Activar/desactivar los mensajes cuando se une alguien.
 ✿  *#bye • #despedida* + [enable/disable]
> 𓃦 Activar/desactivar los mensajes cuando alguien se va o es removido.
 ✿  *#reset welcome • #reset bye*
> 𓃦 Restaurar el texto predeterminado de bienvenida o despedida.
 ✿  *#editbye • #edit bye* + [texto]
> 𓃦 Personalizar la despedida; admite {user}, {group}, {members}, {date}, {time}, {desc} y sus alias en español.
 ✿  *#editprimary • #edit primary* + [@bot]
> 𓃦 Establece un bot como primario del grupo.
 ✿  *#editwelcome • #edit welcome* + [texto]
> 𓃦 Personalizar la bienvenida; admite {user}, {group}, {members}, {date}, {time}, {desc} y sus alias en español.
 ✿  *%on botamigo • %off botamigo*
> 𓃦 Activar/desactivar cuatro saludos fijos y hasta seis mensajes programados por administradores.
 ✿  *%add botamigo HH:MM + mensaje*
> 𓃦 Agregar un mensaje; *%edit botamigo número + HH:MM + mensaje* lo modifica.
 ✿  *%del botamigo número • %list botamigo*
> 𓃦 Borrar un mensaje personalizado o consultar la lista y sus horarios. Los cuatro saludos fijos no se editan.
 ✿  *#kick* + <@usuario> | {mencion}
> 𓃦 Expulsar a un usuario del grupo.
 ✿  *%ban* + <@usuario> | {responder mensaje}
> 𓃦 Impedir que un usuario use los comandos del bot.
 ✿  *%list ban*
> 𓃦 Ver usuarios y chats baneados.
 ✿  *%unban* + <@usuario> | {responder mensaje}
> 𓃦 Restaurar el acceso a los comandos del bot.
 ✿  *%on onlyadmin • %off onlyadmin*
> 𓃦 Hacer que el bot solo responda a administradores y owners del grupo.
 ✿  *#open • #abrir*
> 𓃦 Abrir el grupo para que todos los usuarios puedan enviar mensajes.
 ✿  *#promote* + <@usuario> | {mencion}
> 𓃦 Ascender a un usuario a administrador.
 ✿  *#add • #añadir • #agregar* + {número}
> 𓃦 Invita a un usuario a tu grupo.
 ✿  *admins • %admins* + [texto]
> 𓃦 Mencionar a los admins para solicitar ayuda.
 ✿  *#restablecer • #revoke*
> 𓃦 Restablecer enlace del grupo.
 ✿  *#addwarn • #warn* + <@usuario> | {mencion}
> 𓃦 Advertir aún usuario.
 ✿  *#unwarn • #delwarn* + <@usuario> | {mencion}
> 𓃦 Quitar advertencias de un usuario.
 ✿  *#advlist • #listadv*
> 𓃦 Ver lista de usuarios advertidos.
 ✿  *#inactivos • #kickinactivos*
> 𓃦 Ver y eliminar a usuarios inactivos.
 ✿  *#listnum • #kicknum* [texto]
> 𓃦 Eliminar usuarios con prefijo de país.
 ✿  *#gpbanner • #groupimg*
> 𓃦 Cambiar la imagen del grupo.
 ✿  *#gpname • #groupname* [texto]
> 𓃦 Cambiar la nombre del grupo.
 ✿  *#gpdesc • #groupdesc* [texto]
> 𓃦 Cambiar la descripción del grupo.
 ✿  *#del • #delete* + {citar un mensaje}
> 𓃦 Eliminar un mensaje.
 ✿  *%linea • %linea2*
> 𓃦 Ver quiénes aparecen en línea según la presencia de WhatsApp (%linea) o consultar los mensajes en memoria (%linea2).
 ✿  *#gp • #infogrupo*
> 𓃦 Ver la Informacion del grupo.
 ✿  *%add cmd <nombre> + <respuesta> • %list cmd*
> 𓃦 Crear y listar respuestas personalizadas para este grupo (admins).
 ✿  *%edit cmd <nombre> + <respuesta> • %del cmd <nombre>*
> 𓃦 Editar o borrar una respuesta personalizada de este grupo (admins).
 - *%on economy / %off economy*; tambien *economia*
> Activar o desactivar trabajos, recompensas, banco y apuestas con coins.
 - *%on gacha / %off gacha*
> Activar o desactivar tiradas, reclamos e intercambio de personajes Gacha.
 - *%on nsfw / %off nsfw*
> Activar o desactivar los comandos de contenido para adultos; al activarlo aparecen en el menu.
 ✿  *#link*
> 𓃦 Ver enlace de invitación del grupo.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───ׅ

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('IMPOSTOR')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ El juego de deducción secreto para jugar en grupo.
 ✿  *%menuimpostor*
> 𓃦 Guía completa de la sala, los roles, las rondas, los votos y la administración.
 ✿  *%impostor crear [categoría|random] • %impostor entrar • %impostor salir*
> Crear una sala; sin categoría se anuncia la elegida y con random el impostor recibe tres opciones.
 ✿  *%impostor iniciar • %impostor rol código [once]*
> Iniciar con 3 personas; el rol privado se borra en 10 segundos. Agrega once para recibir la imagen de una vista.
 ✿  *%impostor decir <pista> • %impostor votar @persona*
> 𓃦 Dar pistas en el orden aleatorio y votar para encontrar al impostor.
 ✿  *%impostor cambiar categoria [categoria]*
> Cambia la categoria antes de iniciar o entre partidas; si se omite, el bot elige una al azar.
 ✿  *%impostor skip • %impostor quitar @persona • %impostor agregar @persona • %impostor finalizar*
> 𓃦 Reiniciar palabra, administrar jugadores o cerrar la sala.
 ✿  *%add impostor <palabra> + <categoría> • %add impostorc <categoría> • %list impostorc • %del impostor <palabra>*
> 𓃦 Admins y owner pueden editar el catálogo compartido de palabras y categorías.
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('MUDAE')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Coleccioná personajes en este grupo.
 ✿  *%menumudae*
> 𓃦 Ver comandos e instrucciones de Mudae.
 ✿  *%casinom <cantidad>*
> Apostar hasta 500 de la moneda configurada en Mudae: podés duplicarla o perder la apuesta.
 ✿  *%retom <apuesta> • %retom <apuesta> entrar*
> Abrir o unirse a un reto con la moneda de Mudae; todos apuestan lo mismo y eligen del 1 al 10.
 ✿  *%retom iniciar • %retom número <1-10>*
> Quien creó el reto inicia la ronda; se reparte el pozo entre quienes acierten.
 ✿  *%list mudae hechizos*
> Ver las diez cartas temporales, sus efectos y quien las tiene.
> Listar integrantes del grupo sin sexo registrado.
 ✿  *%rw • %quitarp • %regalarp • %suertep*
> 𓃦 Votá y tirá; reclamá, liberá, regalá o cambiá uno propio por suerte cada 12 horas.
 ✿  *%muterw • %unmuterw • %topk*
> 𓃦 Ocultar o reactivar menciones de tus reclamos y ver el ranking de monedas.
 ✿  *%clashr <tag de jugador>*
> 𓃦 Consultar perfil, estadísticas y mazo actual de Clash Royale.
 ✿  *%cd • %votarp <personaje>*
> 𓃦 Ver cooldowns y votos para habilitar tiradas.
 ✿  *%probabilidad gift [nombre] + subir|bajar* · *%probabilidad esfera + subir|bajar*
> 𓃦 Consultar o ajustar la probabilidad de gifts y esferas (owner).
 ✿  *%adivinarp*
> 𓃦 Adiviná el personaje en 4 minutos; al terminar, esperá 2 minutos para iniciar otra ronda.
 ✿  *%cambiarp • %tradepj • %aceptarcambio*
> 𓃦 Intercambiá personajes; la otra persona tiene 1 minuto para aceptar.
 ✿  *%cambiarp <cantidad> + <pj ajeno> • %cambiarp <tu pj> + <cantidad> + @usuario*
> 𓃦 Ofrecé moneda por un personaje o tu personaje por moneda.
 ✿  *%personajes [página] [@usuario] • %pjs / %inv [página] [@usuario]*
> 𓃦 Ver tu colección o consultar la de otra persona, en partes de hasta 100 (ej.: *%pjs 2 @usuario*).
 ✿  *%topp [ + álbum ] • %toppj [ + álbum ] • %gpjs • %vp <personaje> • %overp <personaje>*
> 𓃦 Ver rankings y fichas; %gpjs muestra el top 50 por valor y oculta los GIF no reclamados; %overp muestra GIF antes del reclamo (owner).
 ✿  *%info mudae • %infomudae • %infop <personaje>*
> 𓃦 Consultar estadísticas del grupo y la ficha con el número de quien agregó cada personaje.
 ✿  *%ainfo <álbum> [página] • %albumesp*
> 𓃦 Consultar personajes de un álbum y ver los álbumes con sus cantidades.
 ✿  *%buscarpjs <serie>*
> 𓃦 Buscar una serie en Mudae.net y mostrar hasta 100 nombres de personajes.
 ✿  *%nuevoalbum [nombre]*
> 𓃦 Owner: responde al resultado de %buscarpjs para crear un álbum con esos personajes sin imagen.
 ✿  *%addalbum <nombre> • %addp <álbum> + <nombre>*
> 𓃦 Cualquier integrante puede sugerir un álbum o personaje; admins y owners pueden agregar personajes directamente. Cada 8 aceptados suma progreso para un reclamo extra.
 ✿  *%pjsimg [página] • %pjsimg + <álbum>*
> 𓃦 Listar personajes pendientes de imagen, en general o por álbum.
 ✿  *%imgp [nombre] • %imgp [nombre]*
> 𓃦 Buscar una imagen aleatoria o para ese personaje; reaccioná ❤️ para guardar cualquiera de las imágenes mostradas o 😂 para ver otra durante 1 minuto.
 ✿  *%addimg <nombre>*
> 𓃦 Responde a una imagen para completar personajes pendientes; cada 15 imágenes aceptadas suma progreso para un reclamo extra.
 ✿  *%albumesp*
> 𓃦 Ver todos los álbumes y cuántos personajes tiene cada uno.
 ✿  *%wish • %wishremove • %wishlist*
> 𓃦 Guardar hasta 3 deseados y ganar monedas extra si lo reclamás cuando aparece.
 ✿  *%votarp <personaje>*
> 𓃦 Votar una vez cada 24 horas para sumar 125 (50 si ya está reclamado) y habilitar una tirada.
 ✿  *%sugp / %aprobarp / %denegarp • %sugalb / %aprobaralb / %denegaralb*
> 𓃦 Los owners revisan y resuelven las sugerencias de personajes y álbumes.
 ✿  *%editp álbum + nombre + álbum nuevo + nombre nuevo / nombre exacto + nombre nuevo*
 ✿  *%delp / %delalbum*
> 𓃦 Administrar personajes y álbumes (owner); agregar gifts con GIF/video es exclusivo del owner principal +5493513117202.
 ✿  *%penelizar @usuario + razón • %delpena @usuario*
> 𓃦 Owner: bloquear a una persona de %rw durante 50 minutos o quitar la penalización.
 ✿  *%onmudae • %offmudae*
> 𓃦 Activar o desactivar Mudae en este grupo (owner).
╰ׅ───✱*.｡:｡✱*.:｡✧*.｡✰*.:｡✧*.｡:｡*.｡✱ ───

╭───✱*.｡:｡✱*.:｡✧*✰${toRegionalText('ANIME')}✰*.:｡✧*.｡:｡*.｡✱ ───
> ✿ Comandos de reacciones de anime.
 ✿  *#angry • #enojado* + <mencion>
> 𓃦 Estar enojado
 ✿  *#bath • #bañarse* + <mencion>
> 𓃦 Bañarse
 ✿  *#bite • #morder* + <mencion>
> 𓃦 Muerde a alguien
 ✿  *#bleh • #lengua* + <mencion>
> 𓃦 Sacar la lengua
 ✿  *#blush • #sonrojarse* + <mencion>
> 𓃦 Sonrojarte
 ✿  *#bored • #aburrido* + <mencion>
> 𓃦 Estar aburrido
 ✿  *#clap • #aplaudir* + <mencion>
> 𓃦 Aplaudir
 ✿  *#coffee • #cafe • #café* + <mencion>
> 𓃦 Tomar café
 ✿  *#cry • #llorar* + <mencion>
> 𓃦 Llorar por algo o alguien
 ✿  *#cuddle • #acurrucarse* + <mencion>
> 𓃦 Acurrucarse
 ✿  *#dance • #bailar* + <mencion>
> 𓃦 Sacate los pasitos prohíbidos
 ✿  *#dramatic • #drama* + <mencion>
> 𓃦 Drama
 ✿  *#drunk • #borracho* + <mencion>
> 𓃦 Estar borracho
 ✿  *#eat • #comer* + <mencion>
> 𓃦 Comer algo delicioso
 ✿  *#facepalm • #palmada* + <mencion>
> 𓃦 Darte una palmada en la cara
 ✿  *#happy • #feliz* + <mencion>
> 𓃦 Salta de felicidad
 ✿  *#hug • #abrazar* + <mencion>
> 𓃦 Dar un abrazo
 ✿  *#impregnate • #preg • #preñar • #embarazar* + <mencion>
> 𓃦 Embarazar a alguien
 ✿  *#kill • #matar* + <mencion>
> 𓃦 Toma tu arma y mata a alguien
 ✿  *#kiss • #muak* + <mencion>
> 𓃦 Dar un beso
 ✿  *#kisscheek • #beso* + <mencion>
> 𓃦 Beso en la mejilla
 ✿  *#laugh • #reirse* + <mencion>
> 𓃦 Reírte de algo o alguien
 ✿  *#lick • #lamer* + <mencion>
> 𓃦 Lamer a alguien
 ✿  *#love • #amor • #enamorado • #enamorada* + <mencion>
> 𓃦 Sentirse enamorado
 ✿  *#pat • #palmadita • #palmada* + <mencion>
> 𓃦 Acaricia a alguien
 ✿  *#poke • #picar* + <mencion>
> 𓃦 Picar a alguien
 ✿  *#pout • #pucheros* + <mencion>
> 𓃦 Hacer pucheros
 ✿  *#punch • #pegar • #golpear* + <mencion>
> 𓃦 Dar un puñetazo
 ✿  *#run • #correr* + <mencion>
> 𓃦 Correr
 ✿  *#sad • #triste* + <mencion>
> 𓃦 Expresar tristeza
 ✿  *#scared • #asustado • #asustada* + <mencion>
> 𓃦 Estar asustado
 ✿  *#seduce • #seducir* + <mencion>
> 𓃦 Seducir a alguien
 ✿  *#shy • #timido • #timida* + <mencion>
> 𓃦 Sentir timidez
 ✿  *#slap • #bofetada* + <mencion>
> 𓃦 Dar una bofetada
 ✿  *#sleep • #dormir* + <mencion>
> 𓃦 Tumbarte a dormir
 ✿  *#smoke • #fumar* + <mencion>
> 𓃦 Fumar
 ✿  *#spit • #escupir* + <mencion>
> 𓃦 Escupir
 ✿  *#step • #pisar* + <mencion>
> 𓃦 Pisar a alguien
 ✿  *#think • #pensar* + <mencion>
> 𓃦 Pensar en algo
 ✿  *#walk • #caminar* + <mencion>
> 𓃦 Caminar
 ✿  *#wink • #guiñar* + <mencion>
> 𓃦 Guiñar el ojo
 ✿  *#cringe • #avergonzarse* + <mencion>
> 𓃦 Sentir vergüenza ajena
 ✿  *#smug • #presumir* + <mencion>
> 𓃦 Presumir con estilo
 ✿  *#smile • #sonreir* + <mencion>
> 𓃦 Sonreír con ternura
 ✿  *#highfive • #5* + <mencion>
> 𓃦 Chocar los cinco
 ✿  *#bully • #bullying* + <mencion>
> 𓃦 Molestar a alguien
 ✿  *#handhold • #mano* + <mencion>
> 𓃦 Tomarse de la mano
 ✿  *#wave • #ola • #hola* + <mencion>
> 𓃦 Saludar con la mano
 ✿  *#ppcouple • #ppcp*
> 𓃦 Genera imágenes para amistades o parejas.
╰ׅ͜─֟͜─͜─ٞ͜─͜─๊͜─͜─๋͜─⃔═̶፝֟͜═̶⃔─๋͜─͜─͜─๊͜─ٞ͜─͜─֟͜┈ࠢ͜╯


╭───✱*.｡:｡✱*.:｡✧*✰GACHA✰*.:｡✧*.｡:｡*.｡✱ ───
> Gacha clasica: activala con *${usedPrefix}on gacha*. Usa *${usedPrefix}menumudae* para la coleccion Mudae del bot.

*TIRADAS Y COLECCION*
 - *%rollwaifu*
> Lanza un personaje aleatorio para que el grupo pueda reclamarlo.
 - *%claim / %c / %reclamar* (responde al personaje)
> Reclama el personaje que salio en una tirada.
 - *%harem / %waifus / %claims*
> Consulta tu coleccion de personajes reclamados.

*PERSONAJES Y CAMBIOS*
 - *%givechar / %givewaifu / %regalar* + @usuario + personaje
> Regala uno de tus personajes a otro usuario.
 - *%robwaifu / %robarwaifu* + @usuario
> Intenta robar un personaje de la coleccion de otro usuario.
 - *%trade / %intercambiar* + personajes
> Intercambia personajes con otro usuario.
 - *%sell / %vender* + personaje + precio; *%buychar / %buyc* + personaje
> Pon un personaje a la venta o compra uno disponible.
 - *%removesale / %removerventa / %haremshop / %wshop*
> Revisa la tienda o retira un personaje que pusiste en venta.
 - *%giveallharem* + @usuario
> Regala toda tu coleccion a otro usuario.

*INFORMACION Y FAVORITOS*
 - *%ginfo / %infogacha / %gachainfo*
> Consulta tus datos y progreso en la Gacha.
 - *%serielist / %animelist*
> Muestra las series disponibles en la coleccion.
 - *%charinfo / %winfo* + personaje
> Consulta la informacion de un personaje.
 - *%charimage / %waifuimage / %charvideo* + personaje
> Busca imagenes o videos de un personaje.
 - *%setfav / %favtop / %favboard / %deletefav / %delfav*
> Configura tu favorito o consulta los personajes favoritos.
 - *%waifusboard / %waifustop / %topwaifus / %wtop*
> Consulta el ranking de personajes por valor.

*ADMINISTRACION*
 - *%delchar / %deletewaifu / %delwaifu*
> Elimina un personaje de la coleccion (administracion).
 - *%setclaimmsg / %setclaim / %delclaimmsg / %resetclaimmsg*
> Configura o restablece el mensaje que aparece al reclamar.
\u2570\u2500\u2500\u2500\u2500\u2500\u2500`.trim()
const nsfwSection = `\u256d--- ${toRegionalText('NSFW')}\u2730---
> Contenido para adultos; aparece al activar *${usedPrefix}on nsfw*.
- *%r34 / %rule34 / %rule* + [etiqueta]
> Busca imagenes o videos por etiqueta en Rule34 y sitios compatibles.
- *%danbooru / %dbooru / %gelbooru / %gbooru* + [etiqueta]
> Busca contenido por etiqueta en Booru.
- *%xvideos / %xvsearch / %xvid* + [busqueda o enlace]
> Busca videos o descarga uno a partir de su enlace.
- *%xnxx / %xnxxsearch / %xnxxdl* + [busqueda o enlace]
> Busca videos o descarga uno a partir de su enlace.
\u2570\u2500\u2500\u2500\u2500\u2500`.trim()
if (chat?.nsfw === true) {
  const gachaHeading = txt.indexOf('GACHA')
  const gachaStart = gachaHeading >= 0 ? txt.lastIndexOf('\n', gachaHeading) : -1
  if (gachaStart >= 0) txt = `${txt.slice(0, gachaStart)}\n\n${nsfwSection}${txt.slice(gachaStart)}`
}
const requestedSection = Array.isArray(args) ? args.join(' ').trim().toLowerCase() : ''
if (requestedSection) {
const sectionAliases = {
descargar: 'DESCARGAS',
sticker: 'STICKER',
stickers: 'STICKER',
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
if (!requestedSection && String(user?.observedDevicePlatform || '').trim().toLowerCase() === 'android') {
  const sections = [
    {
      title: 'General',
      rows: [
        { title: 'Descargas', description: 'YouTube, redes y archivos', id: 'joa_menu_section_descargar' },
        { title: 'Stickers', description: 'Crear y transformar stickers', id: 'joa_menu_section_sticker' },
        { title: 'Sockets', description: 'Bots y conexiones', id: 'joa_menu_section_sockets' },
        { title: 'Herramientas', description: 'Utilidades y funciones', id: 'joa_menu_section_tools' },
        { title: 'Diversión', description: 'Entretenimiento y reacciones', id: 'joa_menu_section_fun' },
        { title: 'Juegos', description: 'Juegos, retos e impostor', id: 'joa_menu_section_games' },
        { title: 'Perfiles', description: 'Perfil, niveles y actividad', id: 'joa_menu_section_profiles' },
        { title: 'Grupos', description: 'Administración del grupo', id: 'joa_menu_section_groups' },
      ],
    },
    {
      title: 'Colecciones',
      rows: [
        { title: 'Gacha', description: 'Colección clásica', id: 'joa_menu_section_gacha' },
        { title: 'Mudae', description: 'Personajes, álbumes y reclamos', id: 'joa_menu_section_mudae' },
      ],
    },
  ]
  try {
    const actions = Object.fromEntries(sections.flatMap((section) => section.rows.map((row) => [row.id, {
      joa_menu_section_descargar: `${usedPrefix}menu descargar`,
      joa_menu_section_sticker: `${usedPrefix}menu sticker`,
      joa_menu_section_sockets: `${usedPrefix}menu sockets`,
      joa_menu_section_tools: `${usedPrefix}menu tools`,
      joa_menu_section_fun: `${usedPrefix}menu fun`,
      joa_menu_section_games: `${usedPrefix}menu games`,
      joa_menu_section_profiles: `${usedPrefix}menu perfiles`,
      joa_menu_section_groups: `${usedPrefix}menu grupos`,
      joa_menu_section_gacha: `${usedPrefix}menu gacha`,
      joa_menu_section_mudae: `${usedPrefix}menu mudae`,
    }[row.id]])))
    await sendInteractiveList(conn, m.chat, {
      title: 'JOA-KING · Menú de opciones',
      body: 'Elegí una sección para abrir sus comandos.',
      footer: 'Tocá el botón y seleccioná una opción',
      buttonText: 'Menú de opciones',
      sections,
    }, { quoted: m, owner: m.sender, actions })
    return
  } catch (error) {
    console.warn('[MENU] No se pudo enviar la lista Android:', error?.message || error)
  }
}
await conn.sendMessage(m.chat, withNewsletterForwardContext({
 text: formatMenuCopy(txt.replaceAll('#', usedPrefix)),
 contextInfo: { mentionedJid: [userId] },
}), { quoted: m })
}

handler.help = ['menu']
handler.tags = ['main']
handler.command = ['menu', 'menú', 'help']

export default handler
