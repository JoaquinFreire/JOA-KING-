const updates = [
  {
    date: '16/12/2026',
    text: [
      '🔗 *EvoGB × JOA-KING:* integración completa de la API gratuita de https://api.evogb.org (plan Free, 250 solicitudes disponibles). Se añadió adaptador central en lib/evogb-client.js con allowlist de endpoints y comando %uact actualizado.',
      '▸ *%deezer <enlace|búsqueda>* — Descarga o busca tracks de Deezer.',
      '▸ *%bingimg <búsqueda>* — Imágenes de Bing.',
      '▸ *%clima <ciudad>* — Clima actual (auto).',
      '▸ *%acortar <url> [alias]* — Acortador de enlaces.',
      '▸ *%roblox <usuario>* — Perfil público de Roblox.',
      '▸ *%convertimg <formato> [ancho] [alto]* — Convierte imagen adjunta/citada (jpeg, png, webp, avif, tiff, gif, bmp, ico).',
      '▸ *%filtroimg <filtro> [nivel]* — Filtros de imagen: blur, pixelate, wave, glitch, sticker, gay, greyscale, invert, sepia.',
      '▸ *%rank <usuario> [avatar] [currxp] [needxp] [level]* — Tarjeta de rango.',
      '▸ *%iafree <pregunta>* — IA gratuita de EvoGB.',
      '▸ *%copilot <pregunta>* — Copilot de EvoGB.',
      '▸ *%ocr [url_imagen]* — OCR normal sobre imagen adjunta, citada o URL.',
      '▸ *%wainfo <enlace o ID>* — Inspección de canal/grupo/comunidad de WhatsApp.',
      '▸ *%pais <país>* — Información de país (modo resumen).',
      '▸ *%checkban <número>* — Verifica si un número de WhatsApp está baneado.',
      '🔞 *Comandos NSFW (activar con %on nsfw):*',
      '▸ *%xvideos <búsqueda>* — Xvideos Search (EvoGB).',
      '▸ *%danbooru <keyword>* — Danbooru (EvoGB).',
      '▸ *%gelbooru <keyword> [json]* — Gelbooru (EvoGB).',
      '▸ *%safebooru <keyword>* — Safebooru (EvoGB).',
      '▸ *%femboy* — Femboy Anime aleatorio (EvoGB).',
      '▸ *%furro [type]* — Furro aleatorio (EvoGB).',
      '▸ *%hentai [type]* — Hentai aleatorio (EvoGB).',
      '▸ *%yuri [type]* — Yuri aleatorio (EvoGB).',
      '▸ *%yuri2 [type]* — Yuri V2 aleatorio (EvoGB).',
      '▸ *%nsfwinteraction <type>* — Interacción NSFW (EvoGB).',
      '▸ *%porngay [type]* — Imagen Porn Gay (EvoGB).',
      '▸ *%pornvideo* — Video Porn Gay aleatorio (EvoGB).',
      '▸ *%detectnsfw [url_imagen]* — Detector NSFW Lite (EvoGB).',
      '⚠️ Todos los comandos EvoGB usan la clave guardada en .env (EVOGB_API_KEY). No compartir ni exponer en logs.',
    ].join('\n'),
  },
  {
    date: '15/12/2026',
    text: [
      '🎨 *Sticker Studio:* nuevos stickers de texto estáticos y animados, además de 20 diseños con fotos disponibles como sticker WebP o imagen PNG. Usa una foto adjunta o citada, menciona usuarios o agrega texto. También se pueden crear stickers de texto con audio usando --vozarg, --loquendo o --loquendo2. Mira los comandos en %menu sticker.',
      '🎵 *Spotify:* %splay acepta canciones y enlaces de Spotify; con álbumes y playlists descarga hasta 5 canciones. Resuelve la música con las herramientas de descarga del bot.',
      '👤 *Perfil:* el estado civil ahora concuerda con el género configurado: "Casado" para hombre y "Casada" para mujer.',
      '📣 *Canales:* corregidos %upcanal y %edit canal para configurar el canal del grupo y publicar allí.',
      '📱 *Estado de grupo:* %emusica publica el audio citado como estado de audio del grupo, hasta 60 segundos.',
      '🎲 *RW de Mudae:* gastar una RW adicional ya no activa el reinicio de 30 minutos de las tiradas normales.',
      '🚫 *Excluir álbum:* %excluiralb <album> cuesta 76 monedas y excluye ese álbum por 24 horas. Permite hasta 3 álbumes activos; repetir el comando para uno activo acumula otras 24 horas.',
      '⏳ *Esperas de Mudae:* %cd también muestra cuánto falta para %cajam y %suertep.',
    ].join('\n'),
  },
  {
    date: '10/12/2026',
    text: [
      '🐾 *Mascotas de Mudae:* ahora podés tener varias. La primera cuesta 1000 monedas y cada mascota adicional suma 500 al precio. %alimentarp <mascota> cuesta 200 y protege solo a esa mascota durante 3 días.',
      '🎮 *Juegos:* ya está disponible %memoria3, con 12 parejas para encontrar.',
      '📋 *Menús:* %menu muestra secciones interactivas en Android y %menup abre el catálogo desplegable con la descripción de cada comando.',
      '🧹 *Mini apps HTML:* %uintcode <nombre> elimina una mini app creada con %intcode, incluido su comando dinámico.',
    ].join('\n'),
  },
  {
    date: '09/12/2026',
    text: [
      '*WhatsApp / dispositivos:* %infouser <numero o LID> consulta el directorio y los dispositivos que USync expone. %checkban indica que WhatsApp no expone desde el bot el estado de baneo de otra cuenta.',
      '*Economia de prueba:* %bonuspro suma 1 moneda y se puede reclamar una vez cada 24 horas; no aparece en el menu.',
      '*Mudae:* %ainfo2 <album> agrega un carrusel con hasta 10 personajes de mayor valor e indica quien los tiene. %pjs2 [pagina] [@usuario] muestra la coleccion normal y suma un carrusel con sus 10 personajes de mayor valor.',
      '*Menu Android:* %menu muestra una lista interactiva en un solo mensaje cuando el dispositivo se detecta como Android; en iPhone o si no se conoce se conserva el menu normal.',
      '*IA experimental:* %ia2 responde con AIRich mediante el fork Yudzxml; %ia mantiene su formato habitual.',
      '*Estados de audio:* responde a un audio con %emusica para publicarlo como estado tipo nota de voz, hasta 60 segundos, para los integrantes del grupo. No es una publicacion del catalogo musical de WhatsApp.',
    ].join('\n'),
  },
  {
    date: '07/12/2026',
    text: [
      '🎴 *Mudae:* %rw ahora espera 3 segundos entre tiradas. Cuando el grupo tiene 50%, 75%, 90% o 95% de personajes reclamados, el peso de los personajes libres se duplica, triplica, cuadruplica o quintuplica.',
      '🎧 *Stickers con audio:* lbrat y sus variantes ajustan el audio para mejorar la reproducción en iPhone.',
      '▶️ *YouTube:* playc y playv actualizan yt-dlp al iniciar una descarga y prueban el cliente Android si el perfil usual no ofrece formatos; también reintentan sin cookies rechazadas.',
      '📱 *Etiquetas por dispositivo:* %tagios, %tagoid y %tagiod usan el dispositivo detectado automáticamente; quienes aún no tienen mensajes detectables se presumen iPhone.',
      '⌨️ *Alias:* %uact abre estas novedades; %bm consulta tu saldo de Mudae. %banm, %bankm y %bancom siguen funcionando.',
      '📣 *Canales:* %upcanal publica texto, audio, imagen, video/GIF, sticker o documento en el canal configurado con %edit canal + NombreCanal; requiere owner y que el bot sea admin.',
      '🐉 *Shenlong y esferas:* con las 7 esferas se puede pedir admirar un personaje (+1767), riqueza o bendición. Las esferas se liberan al día y medio; %ainfo muestra su estado.',
      '🐾 *Mascotas:* %lastimarp, %sanarp, %mascotap y %alimentarp permiten cuidar y proteger mascotas. La duración cambió a 3 días por alimento; consultá la actualización más reciente.',
      '💌 *Sugerencias y reportes:* %suggest / %sugerir y %report / %reportar tienen espera de 5 minutos. El owner puede resolver desde el aviso privado; las sugerencias aceptadas se anuncian en el grupo.',
      '🎁 *Recompensas y economía:* la caja misteriosa, la bendición del desapego, las compras de RW y los espacios de wishlist agregan premios y opciones al kiosko.',
      '🗳️ *Votos y tiradas:* %votarpj habilita una RW y suma valor al personaje; los rankings muestran la actividad, los reclamos y el saldo del grupo.',
      '🖼️ *Catálogo:* se pueden sugerir personajes y álbumes, completar imágenes, consultar personajes libres por páginas y administrar intercambios y ventas.',
    ].join('\n'),
  },
]

const handler = async (m, { conn }) => {
  const body = updates.map((update) => `📅 *${update.date}*\n${update.text}`).join('\n\n')
  return conn.reply(m.chat, `🆕 *ÚLTIMAS ACTUALIZACIONES*\n\n${body}`, m)
}

handler.help = ['uactualizacion', 'uact']
handler.tags = ['main']
handler.command = ['uactualizacion', 'uact']

export default handler
