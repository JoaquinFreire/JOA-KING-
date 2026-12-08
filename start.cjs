const http = require('http')
const { execFileSync } = require('child_process')
require('dotenv').config({ quiet: true })
try {
  require('./scripts/patch-baileys-viewonce.cjs')
} catch (error) {
  console.error('[BAILEYS-VIEWONCE] No se pudo aplicar el parche:', error?.message || error)
}
if (process.argv.includes('reset')) process.env.RESET_WHATSAPP_SESSION = 'true'
const port = process.env.PORT || process.env.SERVER_PORT || 3000
let buildRevision = process.env.SOURCE_VERSION || process.env.GIT_COMMIT || ''
if (!buildRevision) {
  try {
    buildRevision = execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch (error) {
    console.warn('[BOOT] No se pudo identificar la revisión de Git:', error?.message || error)
  }
}
console.log(`[ JOA-KING ] Build ${buildRevision || 'desconocido'} · sin acceso a stdin`)

global.__joaBootstrapServer = http.createServer((request, response) => {
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify({ name: 'JOA-KING', status: 'starting' }))
})

global.__joaBootstrapServer.listen(port, '0.0.0.0', () => {
  console.log(`[ ✿ ] Servidor web activo en el puerto ${port}`)
})

import('./index.js').catch((error) => {
  console.error('No se pudo iniciar JOA-KING:', error)
  process.exitCode = 1
})
