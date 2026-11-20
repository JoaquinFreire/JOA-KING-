import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

export const buildCallerBundle = async () => {
  const [callerSource, workerSource, voipSource] = await Promise.all([
    readFile(path.join(root, 'plugins/owner-caller.js'), 'utf8'),
    readFile(path.join(root, 'lib/voip-caller-worker.js'), 'utf8'),
    readFile(path.join(root, 'plugins/owner-voip.js'), 'utf8')
  ])

  const voipStart = voipSource.indexOf('export const ensureVoip = async (conn) => {')
  const voipEnd = voipSource.indexOf('\nconst handler = async (m, { conn, text, usedPrefix }) => {', voipStart)
  if (voipStart < 0 || voipEnd < 0) throw new Error('No se pudo preparar el código auxiliar de VoIP.')

  const voipHelpers = voipSource.slice(voipStart, voipEnd).trim().replace('export const ensureVoip', 'const ensureVoip')
  const imports = "import { mkdirSync, writeFileSync } from 'node:fs'"
  const embeddedWorker = `const workerSource = ${JSON.stringify(workerSource)}\nconst workerPath = path.resolve('tmp', 'caller-worker-share.js')\nmkdirSync(path.dirname(workerPath), { recursive: true })\nwriteFileSync(workerPath, workerSource, 'utf8')`

  let bundle = callerSource
    .replace("import { fileURLToPath } from 'node:url'\n", '')
    .replace("import { ensureVoip } from './owner-voip.js'", voipHelpers)
    .replace("const workerPath = fileURLToPath(new URL('../lib/voip-caller-worker.js', import.meta.url))", embeddedWorker)

  if (!bundle.includes('const ensureVoip = async (conn) => {') || !bundle.includes("const workerPath = path.resolve('tmp', 'caller-worker-share.js')")) {
    throw new Error('No se pudo construir el archivo completo de Caller.')
  }

  bundle = bundle.replace("import { fork } from 'node:child_process'", `import { fork } from 'node:child_process'\n${imports.trimEnd()}`)
  return Buffer.from(`// Requiere Node.js 20+, ffmpeg en PATH y los paquetes baileys-caller, @whiskeysockets/baileys, @japofc/baileys, yt-search y youtube-dl-exec.\n${bundle}`, 'utf8')
}
