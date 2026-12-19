JOA-KING MULTISEARCH - WINDOWS

Este proyecto utiliza pyimagedl (GitHub: https://github.com/CharlesPikachu/imagedl).
No necesita SerpApi ni ninguna API key.

REQUISITOS
- Windows 10/11
- Python 3.10 o superior (recomendado 3.11/3.12)
- Conexión a Internet

INSTALACIÓN
1. Extrae todo el ZIP en una carpeta.
2. Instala Python desde https://www.python.org/downloads/
   Durante la instalación marca "Add Python to PATH".
3. Haz doble clic en INICIAR.bat.
4. La primera ejecución crea un entorno virtual e instala dependencias.
5. Cuando aparezca el mensaje de Uvicorn, abre:
   http://127.0.0.1:8000

USO
- Escribe una consulta como "Leo Messi River Plate".
- Selecciona los motores.
- Pulsa Buscar.
- Descarga una imagen o abre su página de origen.

GOOGLE
El cliente de Google utiliza DrissionPage y puede necesitar Chrome/Chromium.
- Búsquedas con +18 / adulto: se añade automáticamente el parámetro `safe=off` a Google para desactivar el filtro SafeSearch, por lo que los resultados no se filtran ni se ven "feos" independientemente de incluir +18 o no.
- Si Google falla, desmarca Google y prueba Bing, DuckDuckGo, Yahoo o Yandex.
- El primer inicio puede descargar componentes de navegador.

ANTIBLOQUEO / PROXY DE GOOGLE
Para evitar bloqueos y CAPTCHA de Google se rota de IP por búsqueda usando proxies manuales.
Solo se aplica a Google (no afecta a Bing, DuckDuckGo, Yahoo ni Yandex).

Define la variable de entorno PROXY_LIST con una lista separada por comas antes de iniciar el servidor:

   Windows PowerShell (sesión actual):
     $env:PROXY_LIST="http://proxy1:3128,http://usuario:contraseña@proxy2:8080"

   Windows CMD (sesión actual):
     set PROXY_LIST=http://proxy1:3128,http://usuario:contraseña@proxy2:8080

   Para dejarlo permanente, agrega PROXY_LIST a las variables de entorno del sistema y reinicia.
Cada búsqueda usará el siguiente proxy de la lista, cambiando la IP de salida.
Si no defines PROXY_LIST, se buscará directamente sin proxy (recomendado si no tienes proxies propios).

FUENTES ADULTAS
La sección de fuentes adultas está separada y desactivada por defecto.
Solo para adultos y contenido legal. Nunca busques ni descargues material sexual de menores, personas sin consentimiento o material íntimo filtrado.
No se incluye evasión de CAPTCHA ni de controles de acceso.

LIMITACIONES
- Es scraping: Google/Bing/Yandex pueden cambiar el HTML, limitar solicitudes o mostrar CAPTCHA.
- No existe garantía de que todos los motores respondan siempre.
- Los enlaces de imágenes pueden caducar o bloquear descargas externas.
- Respeta derechos de autor, términos de cada sitio y licencias.
- El servidor escucha solo en 127.0.0.1, no lo expongas públicamente sin añadir autenticación y protección adicional.
