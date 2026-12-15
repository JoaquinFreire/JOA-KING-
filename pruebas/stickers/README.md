# JOA-KING Sticker Studio
Motor local CommonJS para Node >=20. No requiere API ni navegador. Dependencias: sharp y FFmpeg con libwebp_anim disponible en PATH (o FFMPEG_PATH). Instalar sharp en el package.json principal, copiar esta carpeta a lib/sticker-studio. No instalar un node_modules separado. Verificar `ffmpeg -encoders` y `require('sharp')` en el hosting. Ejecutar `node test.cjs` desde esta carpeta para comprobar.

## Instrucciones para la IA integradora
1. Inspeccionar primero los handlers existentes de brat y sus variantes, el prefijo, el registro de comandos y la forma de enviar stickers de Baileys. No reemplazar ni modificar los comandos existentes. Registrar todos los nombres exportados por `commands` y detectar conflictos antes de activarlos.
2. Importar `const {render, commands} = require('./lib/sticker-studio/index.cjs')` ajustando la ruta. En ESM usar import default del módulo CommonJS.
3. Para comandos de texto, pasar la frase completa sin prefijo ni comando. Los nueve comandos animados son automáticos; `--anim` es opcional en los demás (solo algunos diseños tienen movimiento propio, los otros conservan su aspecto).
4. Para comandos fotográficos, resolver primero la foto adjunta o respondida, luego la foto de perfil del usuario mencionado, respetando privacidad y permisos. No pasar URLs al motor: descargar mediante el mecanismo de Baileys del bot y pasar Buffers. Para pareja hacen falta dos fotos. El argumento de texto opcional es el nombre o pie de foto, no debe incluir la mención. Si no hay foto disponible, informar al usuario.
5. Ejemplo de integración (adaptar variables al handler existente):
```js
const {buffer,mimetype} = await render({command, text, photos, animated});
await sock.sendMessage(chatId, mimetype === 'image/png'
  ? {image:buffer, mimetype}
  : {sticker:buffer, mimetype}, {quoted:message});
```
6. Reutilizar el mecanismo existente de autor/pack EXIF si existe. El motor no añade EXIF. No usar shell con texto del usuario. Limitar tamaño de medios antes de descargarlos y poner una cola de 1 animación simultánea por proceso, cooldown por usuario y límite de solicitudes. Capturar errores y evitar exponer rutas o tokens.
7. Los stickers WebP no contienen audio. Reutilizar el sistema actual de JOA-KING para enviar audio separado o video con audio; no asumir cómo funcionan abrat/lbrat sin leer su implementación. Este paquete no incluye audio ni TTS. 
8. Probar primero en privado: `%ttp Hola`, `%attp Hola`, `%scumple @usuario`, `%icumple @usuario`, `%spareja @uno @dos`. Los resultados locales prueban generación, no entrega en WhatsApp.

## Comandos
Texto: ttp, sneon, sglitch, scomic, ssello, smatrix, snoticia, soro, scorazon, sfuego, sbubble.
Animados: attp, sshake, spulse, stype, sspin, swave, sglitchv, sbounce, skaraoke.
Foto (prefijo s para WebP, i para PNG): cumple, buscado, payaso, rey, empleado, fifa, pareja, revista, carcel, licencia, diploma, angel, diablo, santo, presidente, premio, gigachad, avatar, polaroid, funeral.
Todos usan el prefijo % del bot. El motor recibe el nombre con o sin %.

## Límites de esta versión
Plantillas SVG originales inspiradas en las previsualizaciones, no réplicas exactas de imágenes externas. Los 20 diseños de foto comparten una composición base con diferentes colores, rótulos y algunos adornos específicos; no todos tienen marcos únicos. Recorte centrado/inteligente por Sharp, sin detección facial, por lo que la nariz, corona y gorro pueden quedar desalineados. Imágenes de 512x512 y stickers de foto estáticos. No hay transformación facial real en gigachad/avatar. Las credenciales y fichas son ficticias. No se incluyen los 30 comandos adicionales de la lista de lluvia de ideas. Animaciones de texto de 2 segundos a 12 fps; la de karaoke es un barrido visual, sin sincronización con audio. Se intenta limitar el WebP animado a 500 KiB, pero no se garantiza aceptación por WhatsApp; el WebP estático usa calidad 80, sin límite de bytes explícito. La fuente depende de las instaladas en el servidor (preferentemente DejaVu Sans); puede variar el resultado. No se ha probado en Cafirexos ni contra el repositorio real de JOA-KING. Revisar licencias de cualquier fuente o asset externo que se incorpore luego.
