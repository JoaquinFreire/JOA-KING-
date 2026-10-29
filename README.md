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

El prefijo predeterminado es `%`:

```text
%menu
%ping
%ignofollow usuario
```

Para vincular una cuenta nuevamente:

```bash
npm run qr
```

Para vincular con código, usa `%code +549XXXXXXXXXX` e incluye el número internacional completo de la cuenta. `%bots` muestra las conexiones activas y quién administra cada subbot. El owner puede desconectar uno con `%disconnectbot @subbot`; quien inició un subbot también puede ejecutar `%disconnectbot` desde ese subbot para cerrar su propia sesión. Para ver las utilidades del menú, también puedes usar `%menu tools` además de `%menu utilities`.

## Mudae

`%ainfo <álbum>` lista todos los personajes de ese álbum con sus valores y no distingue tildes (por ejemplo, `%ainfo dragon ball` encuentra `Dragón Ball`). Para la ficha de un anime usa `%animedata <nombre>`; ya no comparte el alias `%ainfo`. Las búsquedas de personajes por nombre, como `%verpj` y `%votarpj`, también ignoran tildes.

Para tirar `%rw`, primero vota por un personaje con `%votarpj <nombre>` (por ejemplo, `%votarpj Goku`). Cada voto habilita tiradas durante 24 horas y se puede votar una vez cada 24 horas. `%cd` muestra las tiradas restantes de tu cupo de 10, incluso si todavía necesitas votar; al agotarlo, se restablece después de 30 minutos. Solo el owner del bot puede borrar personajes con `%delpj <álbum> + <nombre>`; el borrado también elimina la imagen de Cloudinary e invalida su caché.

En un grupo, `%personajes` (o `%pjs`) muestra tu colección; `%personajes @usuario` y `%pjs @usuario` consultan la de otra persona. `%ainfo <álbum>` muestra los personajes del álbum: los que nadie reclamó aparecen con la inicial y `###` hasta que alguien los desbloquee; los reclamados se muestran con su nombre y valor. `%albumespj` lista los álbumes y la cantidad de personajes que tiene cada uno. `%regalarpj <nombre> @usuario` transfiere uno de tus personajes a la persona mencionada. `%suertepj <nombre>` cambia un personaje tuyo por otro libre al azar del grupo y muestra la imagen del nuevo personaje; solo puede usarse una vez cada 12 horas y no altera el valor del nuevo personaje. Para intercambiar directamente con otra persona, usa `%cambiarpj <tu personaje> + <personaje de la otra persona>`; la propuesta se anuncia en el grupo, solo el dueño destinatario puede aceptarla con `%aceptarcambio` y vence en 30 segundos. Solo puede haber una propuesta pendiente por grupo y ambos personajes deben tener dueño.

`%toppj` ordena a los jugadores por el valor total de los personajes que reclamaron. `%gpjs` muestra los 20 personajes más valiosos del grupo, incluidos los disponibles y los reclamados, e indica su estado; oculta el nombre de los GIF especiales que aún no se reclamaron.

Solo el owner del bot puede usar `%addpj <álbum> + <nombre>`. Responde a una imagen para agregar un personaje normal o a un GIF de WhatsApp para agregar un personaje especial: comienza con valor `$6.767` y el conjunto de GIFs tiene como máximo un 1% de probabilidad total por tirada, independientemente de cuántos personajes normales queden libres. Al aparecer un GIF, el bot anuncia la revelación y muestra el video cinco segundos después. `%verpj <nombre>` oculta el GIF hasta que el personaje sea reclamado; el owner puede verlo antes con `%overpj <nombre>`.

`%fakemsg2 <texto>` edita el mensaje al que respondes en un grupo y está disponible para administradores del grupo y el owner. `%owner` envía la tarjeta de contacto del owner con el número y su Instagram.

El menú principal acepta secciones, por ejemplo `%menu descargar`, `%menu fun` y `%menu mudae`; también puedes usar `%menumudae` para ver el menú de Mudae directamente. En los comandos de diversión, `%pregunta <pregunta>` (o `%preguntar`) responde con una predicción aleatoria. `%parejadeldia` elige una pareja entre quienes registraron `%misexo hombre` y `%misexo mujer`; el resultado se mantiene en cada grupo hasta la medianoche de Argentina. `%formarpnormal`, `%formarpgay` (o `%formargay`) y `%formarplesbi` (o `%formarlesbi`) forman parejas usando el sexo registrado con `%misexo`; opcionalmente aceptan una cantidad. Si pides más parejas de las posibles, forman todas las que permita la cantidad de personas disponibles.

Para agregar imágenes, configura Cloudinary en un archivo `.env` local. Puedes partir de `.env.example` con `Copy-Item .env.example .env` en PowerShell, completar los tres valores de Cloudinary y no subir `.env` a GitHub. Si recibes `Invalid Signature`, revisa que el cloud name, la API key y el API secret sean del mismo cloud y que el secret siga vigente.

Para importar personajes desde un JSON con campos `nombre` e `imagen`, ejecuta `npm run mudae:import -- mudae/dragonball.json "Dragon Ball"` en una consola interactiva. El importador muestra el nombre y la URL de cada imagen y pregunta `[y/n]`; con `y` te permite cambiar el nombre (Enter conserva el original), luego sube la imagen a tu Cloudinary y guarda el personaje en `data/mudae/catalog.json`; con `n` lo omite. No agrega nombres que ya existan en ningún álbum, ignorando mayúsculas y tildes. Guarda el catálogo después de cada alta y omite personajes incompletos; el álbum puede indicarse como segundo argumento. Asegúrate de tener Cloudinary configurado antes de aceptar personajes.

El catálogo (`data/mudae/catalog.json`) se comparte mediante Git y se sincroniza entre los grupos; el bot vuelve a revisar el archivo cuando se usa un comando de personajes, así que los cambios recibidos con `git pull` aparecen sin reiniciar. Los reclamos y demás estado de cada grupo son locales y no se suben a Git. De forma predeterminada se guardan en `data/mudae/instances/<nombre-del-equipo>`; también puedes configurar rutas explícitas diferentes en cada PC:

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

La copia se conserva localmente y no se mezcla con los reclamos de otra PC. Si la PC ya tenía cambios locales en `catalog.json`, consérvalos mediante un commit antes de actualizar; el catálogo es compartido y Git necesita integrar los cambios de ambas PCs. No restaures ni descartes el catálogo si contiene altas o bajas que quieres conservar.

Para compartir altas y bajas del catálogo, primero trae los cambios de GitHub, detén el bot, realiza la operación en una PC y sube el `catalog.json` actualizado; luego haz pull y reinicia el bot en la otra. Evita editar el catálogo en ambas PCs a la vez: Git puede reportar un conflicto. Las bajas quedan registradas para evitar que estados antiguos vuelvan a agregar personajes eliminados.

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

Actualiza el catalogo si hace falta y sube el codigo junto con `data/mudae/catalog.json` a GitHub. La carpeta `data/mudae/images/` esta excluida de Git: no hace falta subir los 2.620 archivos locales. Cloudinary guarda los medios y la otra computadora los descargara por su cuenta. `data/mudae/instances/` tambien queda excluida; no la borres ni la subas porque contiene los reclamos locales de cada grupo.

#### Preparar la otra computadora

1. Primero publica desde la PC principal el codigo y el `data/mudae/catalog.json` actualizado. Las carpetas `data/mudae/images/` y `data/mudae/instances/` se ignoran en Git.
2. En la otra PC, detene el bot y ejecuta `git pull`. Conserva el `.env` y toda la carpeta `data/mudae/instances/`: ahi estan los reclamos completos de esa computadora y el pull no debe reemplazarlos.
3. Si Git dice que no puede actualizar porque existe `data/mudae/catalog.json`, respalda y quita solo ese catalogo local viejo, y repeti el pull. En PowerShell:

   ```powershell
   Copy-Item .\data\mudae\catalog.json "$env:TEMP\catalog-mudae-anterior.json"
   Remove-Item .\data\mudae\catalog.json
   git pull
   ```

   El catalogo publicado desde la PC principal queda como catalogo compartido. Conserva la copia temporal por si tenia personajes que quieras incorporar a mano. No borres ni restaures `data/mudae/instances/`.
4. Verifica que el `.env` de la otra PC tenga `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `MUDAE_IMAGE_SOURCE=local` y `MUDAE_CATALOG_FILE=data/mudae/catalog.json`. Los secretos de Cloudinary deben pertenecer a la misma cuenta; `.env` no se descarga con Git.
5. Instala `cloudflared` en esa PC, porque `%on webbot` lo inicia automaticamente. El bot lo busca en `PATH` o en `%LOCALAPPDATA%\Programs\cloudflared\cloudflared.exe`. Si lo guardaste en otra ruta, agrega `CLOUDFLARED_PATH` a `.env` con la ruta completa.
6. Ejecuta `npm install` y despues `npm run mudae:sync-cloudinary` para descargar todas las imagenes y videos de la carpeta `mudae/` de Cloudinary. Este paso se puede repetir para actualizar la copia local.
7. Inicia con `npm start`. Para administrarlo localmente, abre el enlace `[MUDAE ADMIN] Panel local` de la consola. Para compartirlo temporalmente, manda `%on webbot` al bot por privado; devuelve un enlace que puede usar cualquiera que lo tenga. `%off webbot` lo apaga.

El catalogo necesita el `cloudinaryPublicId` de cada imagen para relacionarla con su copia local. Los reclamos permanecen en los archivos de grupo que ya existen en cada computadora; sincronizar el catalogo o las imagenes no los reemplaza ni los transfiere entre PCs.

#### Panel web de administracion

Al iniciar el bot, busca en la consola la linea `[MUDAE ADMIN] Panel local`. Abre ese enlace en un navegador de la misma computadora; el enlace incluye una clave temporal que cambia al reiniciar. Si quieres una clave fija, configura `MUDAE_ADMIN_TOKEN` en `.env`. El panel solo acepta conexiones desde `localhost`.

Desde el panel puedes buscar por nombre o album, filtrar, ordenar por nombre/album/fecha/valor, paginar, seleccionar varios personajes y moverlos juntos a otro album. Los albumes del menu aparecen alfabeticamente; al editar puedes buscar uno existente o escribir uno nuevo, que se crea al guardar. Tambien puedes crear albumes, agregar personajes con una imagen y editar nombre, album, valor o imagen. Las imagenes nuevas o reemplazadas tambien se suben a Cloudinary. Los cambios se guardan en `data/mudae/catalog.json`; los reclamos de los grupos se conservan por ID cuando el bot sincroniza su estado. El panel no ofrece eliminar personajes para evitar borrar accidentalmente fichas que tengan reclamos.

Para compartirlo temporalmente con un enlace, instala `cloudflared` y escribe en el chat privado del owner: `%on webbot`. El bot inicia un Quick Tunnel aislado que publica solo el panel Mudae y devuelve el enlace. Cualquiera que tenga el enlace completo puede administrar el catalogo. Escribe `%off webbot` para cerrar el acceso. El bot y el proceso del tunel deben permanecer activos; cada inicio genera un enlace nuevo. Esta modalidad no filtra por email: Cloudflare tiene un problema abierto con la autenticacion `--allowed-mail` de Quick Tunnels, por eso el comando no usa esa opcion. No agregues emails al comando; la autorizacion es por posesion del enlace.
