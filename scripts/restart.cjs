const { spawn } = require('child_process')

const parentPid = Number(process.argv[2])
const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

const parentIsRunning = () => {
  if (!Number.isInteger(parentPid) || parentPid <= 0) return false
  try {
    process.kill(parentPid, 0)
    return true
  } catch (error) {
    return error?.code === 'EPERM'
  }
}

;(async () => {
  while (parentIsRunning()) await delay(500)
  const child = spawn(process.execPath, ['start.cjs'], {
    cwd: process.cwd(),
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  })
  child.unref()
})().catch((error) => {
  console.error('[RESTART] No se pudo volver a iniciar el bot:', error)
  process.exitCode = 1
})
