import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import path from 'node:path'

const getCloudflaredCommand = async () => {
  const configured = String(process.env.CLOUDFLARED_PATH || '').trim()
  const candidates = [
    configured,
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'cloudflared', 'cloudflared.exe') : '',
    'cloudflared',
  ].filter(Boolean)
  for (const candidate of candidates) {
    if (candidate === 'cloudflared') return candidate
    try {
      await fs.access(candidate)
      return candidate
    } catch {}
  }
  throw new Error('No encuentro cloudflared. Configura CLOUDFLARED_PATH en .env o instala cloudflared en %LOCALAPPDATA%\\Programs\\cloudflared\\cloudflared.exe.')
}

const startTunnel = async () => {
  if (global.__mudaeWebbotTunnel?.child && !global.__mudaeWebbotTunnel.child.killed) return global.__mudaeWebbotTunnel.url
  if (global.__mudaeWebbotStarting) return global.__mudaeWebbotStarting
  global.__mudaeWebbotStarting = (async () => {
    if (!global.mudaeAdminReady) throw new Error('El servidor local del panel todavía no está listo. Espera unos segundos e intenta otra vez.')
    const executable = await getCloudflaredCommand()
    const port = Number(global.mudaeAdminPort) || 3001
    const child = spawn(executable, ['tunnel', '--url', `http://127.0.0.1:${port}`], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const state = { child, url: '', lastOutput: '' }
    global.__mudaeWebbotTunnel = state
    if (!global.__mudaeWebbotExitCleanup) {
      global.__mudaeWebbotExitCleanup = true
      process.once('exit', () => {
        try { global.__mudaeWebbotTunnel?.child?.kill() } catch {}
      })
    }

    const urlPromise = new Promise((resolve, reject) => {
      let settled = false
      const finish = (error, url) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        error ? reject(error) : resolve(url)
      }
      const inspectOutput = (chunk) => {
        const output = String(chunk)
        state.lastOutput = `${state.lastOutput}${output}`.slice(-3000)
        const url = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(output)?.[0]
        if (url) {
          state.url = url.replace(/[.,;]+$/, '')
          finish(null, state.url)
        }
      }
      const timer = setTimeout(() => finish(new Error('Cloudflare no devolvió un enlace en 30 segundos. Revisa la consola del bot y que cloudflared esté actualizado.')), 30000)
      child.stdout?.on('data', inspectOutput)
      child.stderr?.on('data', inspectOutput)
      child.once('error', (error) => finish(new Error(`No pude iniciar cloudflared: ${error.message}`)))
      child.once('exit', (code) => {
        if (global.__mudaeWebbotTunnel === state) global.__mudaeWebbotTunnel = null
        finish(new Error(`cloudflared se cerró antes de crear el enlace (código ${code ?? 'desconocido'}). ${state.lastOutput.trim().slice(-700)}`))
      })
    })
    try {
      return await urlPromise
    } catch (error) {
      try { child.kill() } catch {}
      if (global.__mudaeWebbotTunnel === state) global.__mudaeWebbotTunnel = null
      throw error
    }
  })()
  try {
    return await global.__mudaeWebbotStarting
  } finally {
    global.__mudaeWebbotStarting = null
  }
}

const stopTunnel = async () => {
  if (global.__mudaeWebbotStarting) await global.__mudaeWebbotStarting.catch(() => {})
  const state = global.__mudaeWebbotTunnel
  if (!state?.child) return false
  global.__mudaeWebbotTunnel = null
  if (state.child.exitCode !== null || state.child.signalCode) return true
  state.child.kill('SIGTERM')
  await Promise.race([
    new Promise((resolve) => state.child.once('exit', resolve)),
    new Promise((resolve) => setTimeout(resolve, 3000)),
  ])
  if (state.child.exitCode === null && !state.child.signalCode) state.child.kill('SIGKILL')
  return true
}

const handler = async (m, { conn, command, text, isOwner, isROwner, usedPrefix }) => {
  if (!/^webbot(?:\s|$)/i.test(String(text || '').trim())) return
  if (!isOwner && !isROwner) return conn.reply(m.chat, 'Solo el owner puede encender o apagar el panel web.', m)
  if (m.isGroup) return conn.reply(m.chat, 'Usa este comando en privado para no publicar el enlace en el grupo.', m)

  const extra = String(text || '').trim().replace(/^webbot\s*/i, '').trim()
  if (extra) return conn.reply(m.chat, `En este modo el acceso se comparte por enlace, no por email. Usa *${usedPrefix}${command} webbot* sin correos.`, m)

  if (command === 'on') {
    try {
      const url = await startTunnel()
      const token = encodeURIComponent(String(global.mudaeAdminToken || ''))
      if (!token) throw new Error('No encontré la clave de sesión del panel; reinicia el bot e intenta otra vez.')
      const panelUrl = `${url}/mudae-admin#${token}`
      return conn.reply(m.chat, `🌐 *Panel Mudae encendido*\n\n${panelUrl}\n\nCualquiera que tenga el enlace completo puede administrarlo. Mantén abierto el bot; usa *${usedPrefix}off webbot* para cerrar el acceso.`, m)
    } catch (error) {
      return conn.reply(m.chat, `No pude encender el panel web.\n> ${error.message}`, m)
    }
  }

  if (command === 'off') {
    const stopped = await stopTunnel()
    return conn.reply(m.chat, stopped ? '🔒 Panel web apagado; el enlace dejó de funcionar.' : 'El panel web ya estaba apagado.', m)
  }
}

handler.help = ['on webbot', 'off webbot']
handler.tags = ['owner']
handler.command = ['on', 'off']
handler.owner = true

export default handler
