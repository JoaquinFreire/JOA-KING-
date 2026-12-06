import { spawn } from 'node:child_process'
import { chmod, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const archive = path.resolve(process.env.LOQUENDO_ARCHIVE || path.join(projectRoot, 'pruebas', 'voices', 'loquendo', 'loquendo.tar.gz'))
const destination = path.join(projectRoot, 'data')
const binary = path.join(destination, 'loquendo', 'bin', 'loquendo-tts')
const voiceData = path.join(destination, 'loquendo', 'LTTS7', 'data')

async function run(command, args, options = {}) {
  await new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: 'inherit', windowsHide: true, ...options })
    child.once('error', reject)
    child.once('close', code => code === 0 ? resolve() : reject(new Error(`${command} termino con codigo ${code}`)))
  })
}

try {
  let installed = false
  if (process.env.LOQUENDO_FORCE_INSTALL !== '1') {
    try { installed = (await stat(binary)).isFile() && (await stat(voiceData)).isDirectory() } catch {}
  }
  if (installed) {
    console.log(`Loquendo ya esta instalado: ${binary}`)
  } else {
    await stat(archive)
    const listing = await new Promise((resolve, reject) => {
      const child = spawn('tar', ['-tzf', archive], { windowsHide: true })
      let output = ''
      child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
      child.once('error', reject)
      child.once('close', code => code === 0 ? resolve(output) : reject(new Error(`tar no pudo leer el archivo (codigo ${code})`)))
    })
    const entries = listing.split(/\r?\n/).filter(Boolean)
    if (!entries.length || entries.some(entry => entry.startsWith('/') || entry.split(/[\\/]/).includes('..') || !entry.startsWith('loquendo/'))) {
      throw new Error('El archivo contiene rutas inesperadas; se esperaba que todas empiecen con loquendo/.')
    }
    await mkdir(destination, { recursive: true })
    await run('tar', ['-xzf', archive, '-C', destination])

    if (!(await stat(binary)).isFile() || !(await stat(voiceData)).isDirectory()) {
      throw new Error('La extraccion termino, pero faltan el ejecutable o los datos de voz.')
    }
    if (process.platform !== 'win32') await chmod(binary, 0o755)
    console.log(`Loquendo instalado. Binario: ${binary}`)
    console.log(`Datos de voz: ${voiceData}`)
  }
} catch (error) {
  console.error(`No se pudo instalar Loquendo: ${error.message}`)
  process.exitCode = 1
}
