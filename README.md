# JOA-KING

Bot de WhatsApp basado en Baileys.

## Requisitos

- Node.js 20 o superior
- Python 3.11 o superior para `ignofollow` e `igstalk`
- Transcripción local de notas de voz: `python -m pip install -r requirements-transcription.txt` (el modelo Whisper `small` se descarga al primer uso)
- Voz argentina en `%vozarg`: `python -m pip install -r requirements-voice.txt` (el modelo Piper se descarga al primer uso)
- Dependencias de Python para `igstalk`: `python -m pip install -r instagramarchivos/igdata/requirements.txt`
- Dependencias de Python y Chromium para `%screenw`: `python -m pip install -r requirements-screenw.txt` y `python -m playwright install chromium`
- Primera sesión local de Instagram: `python instagramarchivos/igdata/main.py` (la sesión se guarda localmente y no se sube a Git)
- Playwright y Chromium para Instagram
- FFmpeg para stickers y conversiones

## Instalacion

```bash
npm install
python -m pip install playwright
python -m playwright install chromium
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements-transcription.txt
.venv\Scripts\python.exe -m pip install -r requirements-voice.txt
python -m pip install -r requirements-screenw.txt
python -m playwright install chromium
```

`%screenw` usa `SCREENWSP_PYTHON` si está configurado; de lo contrario, usa el entorno virtual local de `pruebas/fakewsp` si existe, o Python del sistema (`python` en Windows y `python3` en otros sistemas). Instala las dependencias y Chromium en el intérprete que vaya a usar el bot.

El comando `%on autotranscribe` transcribe solo notas de voz PTT. La primera transcripción descarga el modelo Whisper `small`; después se reutiliza localmente para priorizar precisión en español.

## Inicio

```bash
npm start
```

El owner puede usar `%pull` para ejecutar `git pull` sin apagar el proceso. Los plugins se recargan al cambiar sus archivos. Para cerrar y volver a iniciar el proceso, usa `%restart`; equivale a salir de `npm start` y arrancarlo de nuevo.

El prefijo predeterminado es `%`:

```text
%menu
%ping
%ignofollow usuario
```

Al iniciar sin una sesión guardada, `npm start` pregunta qué método usar: `1` para QR o `2` para código de vinculación. Si eliges código, ingresa el número completo con código de país. En consolas sin entrada interactiva, se usa QR por defecto; puedes elegir explícitamente con:

```bash
npm run qr
npm run code
```

Cada computadora debe tener su propia carpeta de sesión (`Sessions/Principal`). Al reiniciar, si las credenciales guardadas ya contienen la identidad de WhatsApp, el bot reutiliza la sesión sin volver a preguntar el método de vinculación. Los mensajes anteriores al momento en que la conexión queda abierta se descartan y Baileys no sincroniza el historial de conversaciones. No copies ni compartas esa carpeta entre computadoras y no ejecutes dos instancias a la vez usando la misma sesión: eso puede invalidar la conexión. Para usar la cuenta en más de una computadora, vincula cada una por separado desde **WhatsApp > Dispositivos vinculados** y quita del teléfono cualquier dispositivo antiguo que ya no uses. Los códigos QR y de vinculación vencen; si el teléfono rechaza uno, genera uno nuevo e inténtalo desde la computadora que quieres dejar conectada.

Para vincular un subbot con código, usa `%code +549XXXXXXXXXX` e incluye el número internacional completo de la cuenta. Se permiten hasta 5 subbots nuevos por defecto. `%subbots` muestra cuántos están conectados, las sesiones guardadas y el límite actual; el owner principal puede cambiar el límite con `%editsubbot 10` (usa `0` para impedir nuevas sesiones). Reducir el límite no desconecta los subbots existentes. Para ver los grupos de uno, usa `%subbot <número, identificador o posición> grupos`, por ejemplo `%subbot 549XXXXXXXXXX grupos` o `%subbot 1 grupos` (la posición corresponde a la lista de `%subbots`). `%bots` muestra las conexiones activas y quién administra cada subbot. El owner puede desconectar uno con `%disconnectbot @subbot` o indicando su número; quien inició un subbot también puede ejecutar `%disconnectbot` desde ese subbot para cerrar su propia sesión. Para ver las utilidades del menú, también puedes usar `%menu tools` además de `%menu utilities`.

## Roles internos y permisos por grupo

Los roles internos se activan por defecto en cada grupo, se guardan por grupo y no cambian el rango de WhatsApp. Son permanentes hasta que un admin real del grupo o un owner los quite con `%unpromo @usuario` o `%unpromo +549...`. Solo los owners del bot pueden apagar o prender el sistema con `%off roles` y `%on roles`. Al apagarlo, las asignaciones y reglas quedan guardadas pero no se aplican; el bot vuelve a exigir sus permisos normales. Al prenderlo, recupera las reglas guardadas.

Jerarquía acumulativa actual (los goods son por grupo):

- **🟢 Friend (Ayudante):** `%fakemsg` y `%fakemsg2`; se obtiene al llegar a 5 goods.
- **🔵 Master (Moderador):** Friend, advertencias (`%warn`, `%delwarn`, `%listadv`) y borrar mensajes (`%del`); se obtiene con 15 goods.
- **🟣 Senior (Supervisor):** Master, expulsiones (`%kick`), moderación masiva (`%kicknum`, `%inactivos`, `%kickinactivos`) y `%hidetag`; se obtiene con 30 goods.
- **🟡 Tipazo (Coordinador):** Senior, ajustes del grupo y del bot, mensajes de bienvenida/despedida, comandos personalizados, selección de bot principal y `%ejecutar` para enviar mini-apps HTML. También puede asignar y quitar roles inferiores al suyo; se obtiene con 50 goods.

Solo los admins reales del grupo y los owners pueden usar `%good`, `%goods` y `%ungood`; esos comandos no se pueden asignar a roles. `%goods @usuario` muestra la lista numerada y `%ungood @usuario número` quita el reconocimiento indicado. Los rangos automáticos bajan cuando se quitan goods y el total se calcula por grupo.

Un admin real o un owner puede asignar cualquier rol. `%promo +549...` asigna Ayudante; se puede indicar otro nivel, por ejemplo `%promo moderador +549...`. `%list roles` lista todos los roles, sus permisos y sus integrantes; `%list roles moderador` muestra uno. Estas consultas de roles están reservadas a admins reales y owners.

Los owners pueden restringir comandos por grupo con `%add rol <rol> + <comando>`, por ejemplo `%add rol supervisor + %linea`. Ese comando queda habilitado para ese rol y los superiores. `%del rol + <comando>` lo libera para todos los miembros. La asignación aplica al plugin completo, incluidos sus alias, para que no se pueda eludir usando otro nombre. Los ascensos y descensos reales (`%promote`, `%demote`) no se pueden asignar a roles. Los demás comandos exclusivos de owner tampoco se pueden asignar; `%ejecutar` es la excepción explícita para Coordinador.

Para asignar comandos que comparten nombre, especifica la acción completa: `%add rol Friend + add` habilita agregar integrantes y `%add rol Friend + add piropo` o `%add rol Friend + add chiste` seleccionan esos catálogos. Usa `%edit welcome`, `%del tv` y formas similares para identificar cada subcomando. `%list roles Friend` muestra el acceso exacto y los integrantes del rango. Las operaciones exclusivas del owner, como editar o borrar catálogos protegidos, no se pueden asignar.

Por defecto, las consultas `%admins`, `%infogrupo`, `%gp`, `%online` y `%linea`, además de `%list cmd`, siguen abiertas a todos. `%ejecutar` requiere Coordinador. Los admins reales y owners pueden seguir consultando roles aunque el comando `list` se haya restringido para miembros.

## Mudae

El catálogo puede mantener personajes pendientes de imagen. Importa un JSON sin imágenes con `npm run mudae:import-missing -- mudae\1importaciones.json`; puedes pasar cualquier archivo compatible, por ejemplo `npm run mudae:import-missing -- mudae\importacion2.json`, y usar `--dry-run` al final para revisar el resultado sin modificar el catálogo. El importador conserva el álbum indicado en `serie`, crea los álbumes faltantes, omite nombres ya presentes en el mismo álbum y, si un nombre existe en otro álbum, lo agrega con el nombre del álbum (sus iniciales cuando tiene varias palabras). Los nombres entre paréntesis se ignoran al detectar duplicados. Al completar la importación, `%pjsimg [página]` lista hasta 50 pendientes y `%pjsimg + <álbum> [página]` filtra por álbum. Un administrador responde a una imagen con `%addimg <nombre>` para subirla a Cloudinary y guardarla localmente; entonces se incorpora al catálogo normal y puede aparecer en RW. Cada 25 imágenes agregadas por la misma persona concede un reclamo extra; los aportes permiten acumular hasta dos reclamos extra y, después de agregar una imagen, hay que esperar 1,5 minutos para volver a usar `%addimg` o `%imgpj`. Aportar 12 personajes aceptados también concede un reclamo extra, con un máximo de dos reclamos extra acumulados. `%ainfo <álbum> [página]` muestra hasta 50 entradas por página y deja al final las que siguen sin imagen. `%infomudae` informa cuántas tienen imagen y cuántas faltan.

El owner puede buscar una serie con `%buscarpjs <serie>` y responder al resultado con `%nuevoalbum [nombre]` para cargar los nombres encontrados como personajes pendientes de imagen en un álbum nuevo. Si se omite el nombre, se usa el título de la serie; se aceptan hasta 100 personajes por búsqueda. El bot informa el total agregado y los duplicados omitidos.

`%ainfo <álbum>` lista todos los personajes de ese álbum con sus valores y no distingue tildes (por ejemplo, `%ainfo dragon ball` encuentra `Dragón Ball`). Para la ficha de un anime usa `%animedata <nombre>`; ya no comparte el alias `%ainfo`. Las búsquedas de personajes por nombre, como `%verpj` y `%votarpj`, también ignoran tildes.

Para tirar `%rw`, primero vota por un personaje con `%votarpj <nombre>` (por ejemplo, `%votarpj Goku`). Cada voto habilita tiradas durante 24 horas y se puede votar una vez cada 24 horas. `%cd` muestra las tiradas restantes de tu cupo de 10, incluso si todavía necesitas votar; al agotarlo, se restablece después de 30 minutos. Solo el owner del bot puede borrar personajes con `%delpj <álbum> + <nombre>`; el borrado también elimina la imagen de Cloudinary e invalida su caché.

En un grupo, `%personajes` (o `%pjs`) muestra tu colección; `%personajes @usuario` y `%pjs @usuario` consultan la de otra persona. `%ainfo <álbum>` muestra los personajes del álbum: los que nadie reclamó aparecen con la inicial y `###` hasta que alguien los desbloquee; los reclamados se muestran con su nombre y valor. `%albumespj` lista los álbumes y la cantidad de personajes que tiene cada uno. `%regalarpj <nombre> @usuario` transfiere uno de tus personajes a la persona mencionada. `%suertepj <nombre>` cambia un personaje tuyo por otro libre al azar del grupo y muestra la imagen del nuevo personaje; solo puede usarse una vez cada 12 horas y no altera el valor del nuevo personaje. Para intercambiar directamente con otra persona, usa `%cambiarpj <tu personaje> + <personaje de la otra persona>`; la propuesta se anuncia en el grupo, solo el dueño destinatario puede aceptarla con `%aceptarcambio` y vence en 30 segundos. Solo puede haber una propuesta pendiente por grupo y ambos personajes deben tener dueño.

`%toppj` ordena a los jugadores por el valor total de los personajes que reclamaron. `%gpjs` muestra los 50 personajes más valiosos del grupo, incluidos los disponibles y los reclamados, e indica su estado; oculta el nombre de los GIF especiales que aún no se reclamaron. `%verlibres [página]` muestra los personajes sin dueño en páginas de 50; los GIF especiales no reclamados aparecen ocultos y se puede avanzar con `%verlibres 2`, `%verlibres 3`, etc.

La dificultad de `%rw` depende del valor del personaje: los de mayor valor reciben menos peso en la selección (el primero del ranking pesa 0,5; los puestos 2–10, 0,6; los puestos 11–30, 0,8; y el resto, 1). Es un peso relativo, no un porcentaje fijo. Los valores suben con los votos: +125 si está libre y +50 si ya fue reclamado. Los GIF especiales tienen en conjunto un 0,5% de probabilidad cuando hay alguno fuera de otra tirada activa; también puede salir un GIF ya reclamado. La selección normal puede volver a mostrar personajes ya reclamados; sus pesos se calculan sobre el ranking completo del grupo.

Los hechizos participan en la selección normal de `%rw` con un peso inicial de 1,5 cada uno (antes 1,3). La probabilidad conjunta exacta cambia según los personajes disponibles en cada grupo. `%probabilidad hechizo` muestra una estimación; el owner puede usar `%probabilidad hechizo + subir|bajar` para ajustar todos por igual, o `%probabilidad hechizo <nombre> + subir|bajar` para ajustar uno. Cada ajuste cambia el peso en 0,2 y se guarda por grupo.

Solo el owner del bot puede usar `%addpj <álbum> + <nombre>`. Responde a una imagen para agregar un personaje normal o a un GIF de WhatsApp para agregar un personaje especial: comienza con valor `$6.767` y el conjunto de GIFs tiene como máximo un 0,5% de probabilidad total por tirada, independientemente de cuántos personajes normales queden libres. Aportar 12 personajes aceptados concede un reclamo extra, hasta dos extras acumulados. Al aparecer un GIF, el bot anuncia la revelación y muestra el video cinco segundos después. `%verpj <nombre>` oculta el GIF hasta que el personaje sea reclamado; el owner puede verlo antes con `%overpj <nombre>`.

`%fakemsg2 <texto>` edita el mensaje al que respondes en un grupo y está disponible para administradores del grupo y el owner. `%owner` envía la tarjeta de contacto del owner con el número y su Instagram.

El menú principal acepta secciones, por ejemplo `%menu descargar`, `%menu fun` y `%menu mudae`; también puedes usar `%menumudae` para ver el menú de Mudae directamente. En los comandos de diversión, `%pregunta <pregunta>` (o `%preguntar`) responde con una predicción aleatoria. `%misexo hombre|mujer` registra el sexo del usuario y `%list nosex` muestra quiénes del grupo todavía no lo registraron. `%parejadeldia` elige una pareja entre quienes registraron `%misexo hombre` y `%misexo mujer`; el resultado se mantiene en cada grupo hasta la medianoche de Argentina. `%formarpnormal`, `%formarpgay` (o `%formargay`) y `%formarplesbi` forman parejas usando el sexo registrado con `%misexo`; opcionalmente aceptan una cantidad. Si pides más parejas de las posibles, forman todas las que permita la cantidad de personas disponibles.

Para agregar imágenes, configura Cloudinary en un archivo `.env` local. Puedes partir de `.env.example` con `Copy-Item .env.example .env` en PowerShell, completar los tres valores de Cloudinary y no subir `.env` a GitHub. Si recibes `Invalid Signature`, revisa que el cloud name, la API key y el API secret sean del mismo cloud y que el secret siga vigente.

Para importar personajes desde un JSON con campos `nombre` e `imagen`, ejecuta `npm run mudae:import -- mudae/dragonball.json "Dragon Ball"` en una consola interactiva. Antes de importar, prepara las dos primeras imágenes válidas quitando aproximadamente el 0,5% de cada borde y las guarda como WebP en `data/mudae/import-preview/`; abre esas rutas y confirma si te gusta el recorte. Si confirmas, pregunta cuáles agregar, permite cambiar nombres duplicados y solicita una vez el número/JID para `addedBy` (también se puede indicar con `MUDAE_IMPORT_ADDED_BY`). Cada imagen aprobada se guarda como WebP tanto en Cloudinary como en `data/mudae/images/`, y el catálogo registra `cloudinaryPublicId`, `localMediaPath`, `mediaType`, `isGift`, `createdAt`, `addedAt` y `addedBy`. Guarda el catálogo después de cada alta y omite personajes incompletos; el álbum puede indicarse como segundo argumento. Por ejemplo, para Freddy ejecuta `npm run mudae:import -- mudae/fnaf.json "Five Nights At Freddy's"`. Asegúrate de tener Cloudinary configurado antes de aceptar personajes.

El catálogo (`data/mudae/catalog.json`) y los reclamos de cada grupo son locales y no se suben a Git. Para usar el mismo catálogo en otra computadora, copia este archivo manualmente y conserva una copia de seguridad antes de reemplazarlo. De forma predeterminada, los reclamos se guardan en `data/mudae/instances/<nombre-del-equipo>`; también puedes configurar rutas explícitas diferentes en cada PC:

```dotenv
# PC principal
MUDAE_DATA_DIR=data/mudae/instances/principal
MUDAE_CATALOG_FILE=data/mudae/catalog.json
```

```dotenv
# Segunda PC: usa otra carpeta, no la de "principal"
MUDAE_DATA_DIR=data/mudae/instances/secundario
MUDAE_CATALOG_FILE=data/mudae/catalog.json
```

`data/mudae/instances/` y los archivos antiguos `data/mudae/group-*.json` están excluidos de Git. Al iniciar sin una ruta explícita, el bot migra automáticamente los estados antiguos del directorio compartido a la carpeta local de esa PC. Para pasar por primera vez a una versión que deja de rastrear los archivos antiguos, detén el bot y respalda esos estados antes de hacer `git pull`:

```powershell
$local = ".\data\mudae\instances\$env:COMPUTERNAME"
New-Item -ItemType Directory -Force $local
Copy-Item .\data\mudae\group-*.json $local\
git restore --worktree -- .\data\mudae\group-*.json
```

La copia se conserva localmente y no se mezcla con los reclamos de otra PC. `catalog.json` y `additional-owners.json` también se conservan localmente y Git no los reemplaza ni sincroniza.

Para llevar altas o bajas del catálogo a otra PC, detén el bot y transfiere manualmente el `catalog.json` actualizado; evita editarlo en ambas PCs a la vez. Las bajas quedan registradas para evitar que estados antiguos vuelvan a agregar personajes eliminados.

La lista de álbumes se pagina con `%albumespj [página]`, por ejemplo `%albumespj 2`. `%pjs [página]` también pagina la colección, pero mantiene cada álbum completo en una sola parte para que no aparezca repetido entre páginas. `%ainfo <álbum>` muestra junto a cada personaje el nombre de quien lo reclamó, como texto sin mención. El owner puede cambiar una imagen respondiendo a una imagen nueva con `%editimgpj <álbum> + <nombre>`; la actualización se sincroniza para todos los grupos y elimina de Cloudinary la imagen anterior.

## Instagram

El comando `%ignofollow usuario` compara las cuentas seguidas y seguidoras usando la sesion local de Instagram. La sesion se guarda en `instagramarchivos/instagram_storage.json` y no debe publicarse ni compartirse.

El comando requiere que `@variable_web` siga al usuario consultado. Los resultados se envian en grupos de 30, con el enlace de cada perfil y una pausa entre mensajes.

## Despliegue

```bash
npm install
npm start
```

Para mantenerlo activo con PM2:

```bash
npm install -g pm2
pm2 start index.js --name joa-king
pm2 save
```

El repositorio de GitHub se configura posteriormente en `package.json`, `settings.js` y los metadatos del proyecto.

### Imagenes locales de Mudae

Mudae sirve las imagenes desde `data/mudae/images/` de forma predeterminada. Las imagenes se convierten a WebP; los GIF/video se guardan como MP4. Las altas nuevas y los cambios de imagen siguen subiendose a Cloudinary y tambien escriben su copia local. Para volver a servir Cloudinary, cambia `MUDAE_IMAGE_SOURCE=cloudinary` en `.env` y reinicia el bot.

#### Publicar desde esta computadora

El catálogo `data/mudae/catalog.json`, `data/additional-owners.json`, las imágenes locales y los estados de grupo son archivos locales excluidos de Git. Publica el código sin esos datos. Cloudinary conserva los medios; `data/mudae/instances/` contiene los reclamos locales y no debe borrarse ni compartirse.

#### Preparar la otra computadora

1. Antes del primer `git pull` que incluya la eliminación de seguimiento de los JSON, detén el bot y haz una copia fuera del repositorio de `data/additional-owners.json` y `data/mudae/catalog.json`. Después del pull, restaura esos archivos locales en sus rutas. Conserva también el `.env` y toda la carpeta `data/mudae/instances/`.
2. Si necesitas el mismo catálogo en ambas PCs, copia manualmente `data/mudae/catalog.json` desde la PC principal y reemplaza el de destino solo después de hacer una copia de seguridad. Las carpetas `data/mudae/images/` y `data/mudae/instances/` permanecen locales.
3. Verifica que el `.env` de la otra PC tenga `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `MUDAE_IMAGE_SOURCE=local` y `MUDAE_CATALOG_FILE=data/mudae/catalog.json`. Los secretos de Cloudinary deben pertenecer a la misma cuenta; `.env` no se descarga con Git.
4. Instala `cloudflared` en esa PC, porque `%on webbot` lo inicia automaticamente. El bot lo busca en `PATH` o en `%LOCALAPPDATA%\Programs\cloudflared\cloudflared.exe`. Si lo guardaste en otra ruta, agrega `CLOUDFLARED_PATH` a `.env` con la ruta completa.
5. Ejecuta `npm install` y despues `npm run mudae:sync-cloudinary` para descargar todas las imagenes y videos de la carpeta `mudae/` de Cloudinary. Este paso se puede repetir para actualizar la copia local.
6. Inicia con `npm start`. Para administrarlo localmente, abre el enlace `[MUDAE ADMIN] Panel local` de la consola. Para compartirlo temporalmente, manda `%on webbot` al bot por privado; devuelve un enlace que puede usar cualquiera que lo tenga. `%off webbot` lo apaga.

El catalogo necesita el `cloudinaryPublicId` de cada imagen para relacionarla con su copia local. Los reclamos permanecen en los archivos de grupo que ya existen en cada computadora; sincronizar el catalogo o las imagenes no los reemplaza ni los transfiere entre PCs.

#### Panel web de administracion

En el panel, el campo de álbum permite buscar y seleccionar álbumes existentes; crear personajes, editarlos o moverlos no crea álbumes nuevos. Usa **Administrar álbumes** para crear uno o cambiarle el nombre. Al renombrarlo se actualizan las fichas del catálogo conservando sus IDs y reclamos. Desde WhatsApp, `%addalbum <nombre>` agrega el álbum directamente si lo usa un owner; para los demás integrantes envía una sugerencia que los owners revisan con `%sugalb` y resuelven con `%aprobaralb` o `%denegaralb`. Para personajes se usan `%sugpj`, `%aprobarpj` y `%denegarpj` (`%aceptarpj` sigue como alias).

Al iniciar el bot, busca en la consola la linea `[MUDAE ADMIN] Panel local`. Abre ese enlace en un navegador de la misma computadora; el enlace incluye una clave temporal que cambia al reiniciar. Si quieres una clave fija, configura `MUDAE_ADMIN_TOKEN` en `.env`. El panel solo acepta conexiones desde `localhost`.

Desde el panel puedes buscar por nombre o album, filtrar, ordenar por nombre/album/fecha/valor, paginar, seleccionar varios personajes y moverlos juntos a otro album. Los albumes del menu aparecen alfabeticamente; al crear o editar solo puedes buscar y seleccionar un álbum existente; no se crean álbumes al guardar personajes. Tambien puedes crear albumes, agregar personajes con una imagen y editar nombre, album, valor o imagen. Las imagenes nuevas o reemplazadas tambien se suben a Cloudinary. Los cambios se guardan en `data/mudae/catalog.json`; los reclamos de los grupos se conservan por ID cuando el bot sincroniza su estado. El panel no ofrece eliminar personajes para evitar borrar accidentalmente fichas que tengan reclamos.

Para compartirlo temporalmente con un enlace, instala `cloudflared` y escribe en el chat privado del owner: `%on webbot`. El bot inicia un Quick Tunnel aislado que publica solo el panel Mudae y devuelve el enlace. Cualquiera que tenga el enlace completo puede administrar el catalogo. Escribe `%off webbot` para cerrar el acceso. El bot y el proceso del tunel deben permanecer activos; cada inicio genera un enlace nuevo. Esta modalidad no filtra por email: Cloudflare tiene un problema abierto con la autenticacion `--allowed-mail` de Quick Tunnels, por eso el comando no usa esa opcion. No agregues emails al comando; la autorizacion es por posesion del enlace.
