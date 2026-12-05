import { spawn, spawnSync } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import puppeteer from 'puppeteer-core'

const ROOT_DIR = new URL('../', import.meta.url)
const WIDTH = 480
const HEIGHT = 960
const SCALE = 1.5
const MAX_VIDEO_SECONDS = 9
const VIDEO_FPS = 8
const MAX_VIDEO_BYTES = 100 * 1024 * 1024
let browserPromise
let idleTimer
let ffmpegExecutable

const escapeHtml = (value) => String(value ?? '')
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;')

const formatText = (value) => {
  const text = String(value || '')
  const parts = []
  let cursor = 0
  for (const match of text.matchAll(/\uE000(.*?)\uE001/g)) {
    parts.push(escapeHtml(text.slice(cursor, match.index)))
    parts.push(`<span class="mention">@${escapeHtml(match[1])}</span>`)
    cursor = match.index + match[0].length
  }
  parts.push(escapeHtml(text.slice(cursor)))
  return parts.join('').replace(
    /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|```[\s\S]+?```|`[^`\n]+`)/g,
    token => {
      const marker = token.startsWith('```') ? '```' : token[0]
      const tag = marker === '*' ? 'strong' : marker === '_' ? 'em' : marker === '~' ? 'del' : 'code'
      const size = marker.length
      return `<${tag}>${token.slice(size, -size)}</${tag}>`
    },
  ).replace(/\n/g, '<br>')
}

const avatar = (name, image, className = '') => image
  ? `<img class="avatar ${className}" src="${escapeHtml(image)}" alt="">`
  : `<span class="avatar avatar-fallback ${className}">${escapeHtml(String(name || 'U').trim().slice(0, 1).toUpperCase())}</span>`

const renderReply = (reply) => {
  if (!reply) return ''
  const preview = reply.kind === 'image' ? '▧ ' : ''
  const image = reply.image
    ? `<img class="quote-thumb" src="${escapeHtml(reply.image)}" alt="">`
    : ''
  return `<div class="quote"><div class="quote-copy"><b>${escapeHtml(reply.name || 'Usuario')}</b><span>${preview}${formatText(reply.text || 'Mensaje')}</span></div>${image}</div>`
}

const renderMessage = (message, index, payload) => {
  const isSelf = Boolean(message.is_self)
  const participant = payload.participants?.find(item => item.id === message.sender)
  const senderName = message.name || participant?.name || 'Usuario'
  const timestamp = Number(message.timestamp)
  const time = message.time || (timestamp
    ? new Date(timestamp * 1000).toLocaleTimeString('es-ES', {
      timeZone: 'America/Argentina/Buenos_Aires',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
    : '')
  const media = message.sticker
    ? `<img class="sticker" src="${escapeHtml(message.sticker)}" alt="Sticker">`
    : message.image
      ? `<img class="photo" src="${escapeHtml(message.image)}" alt="Imagen compartida">`
      : ''
  const text = message.text
    ? `<div class="message-text">${formatText(message.text)}</div>`
    : ''
  const stamp = `${escapeHtml(time)}${isSelf ? '<span class="ticks">✓✓</span>' : ''}`
  const bubble = `<div class="bubble ${isSelf ? 'self' : 'other'}">${renderReply(message.reply)}${media}${text}<span class="stamp">${stamp}</span></div>`
  const content = isSelf
    ? bubble
    : `${avatar(senderName, participant?.avatar || payload.avatars?.[message.sender])}${bubble}`
  const style = payload.mode === 'video' ? ` style="--delay:${Math.min(index * 0.34, 5)}s"` : ''
  return `<div class="message ${isSelf ? 'outgoing' : 'incoming'}"${style}>${content}</div>`
}

const getWallpaper = async (theme) => {
  const file = new URL(`img/${theme === 'dark' ? 'imgdark.jpg' : 'imgnodark.jpg'}`, ROOT_DIR)
  try {
    const bytes = await readFile(file)
    return `data:image/jpeg;base64,${bytes.toString('base64')}`
  } catch {
    return ''
  }
}

export async function buildScreenwHtml(payload) {
  const dark = payload.theme === 'dark'
  const messages = (payload.messages || []).slice(-14)
  const wallpaper = await getWallpaper(payload.theme)
  const title = escapeHtml(payload.title || 'Grupo')
  const groupAvatar = avatar(title, payload.group_avatar, 'group-avatar')
  const participants = Number(payload.participant_count) || payload.participants?.length || 0
  const generatedAt = new Date(payload.generated_at || Date.now())
  const clock = Number.isNaN(generatedAt.getTime())
    ? '12:34'
    : generatedAt.toLocaleTimeString('es-ES', { timeZone: 'America/Argentina/Buenos_Aires', hour: '2-digit', minute: '2-digit', hour12: false })
  const rows = messages.map((message, index) => renderMessage(message, index, payload)).join('')
  const background = wallpaper
    ? `background-image:linear-gradient(${dark ? 'rgba(11,20,26,.36)' : 'rgba(255,255,255,.3)'},${dark ? 'rgba(11,20,26,.36)' : 'rgba(255,255,255,.3)'}),url("${wallpaper}")`
    : ''

  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>
*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden;font-family:"Segoe UI",Roboto,Arial,sans-serif}
body{background:${dark ? '#0b141a' : '#efeae2'};color:${dark ? '#e9edef' : '#111b21'}}
.screen{width:${WIDTH}px;height:${HEIGHT}px;display:flex;flex-direction:column;overflow:hidden;background:${dark ? '#0b141a' : '#efeae2'}}
.status{height:31px;flex:none;padding:6px 21px 0;display:flex;justify-content:space-between;font-size:15px;font-weight:600;background:${dark ? '#202c33' : '#f7f7f7'}}
.header{height:66px;flex:none;background:${dark ? '#202c33' : '#f7f7f7'};display:flex;align-items:center;padding:0 15px;gap:12px}
.back{font-size:27px;color:${dark ? '#e9edef' : '#54656f'}}.avatar{width:39px;height:39px;border-radius:50%;object-fit:cover;flex:none}
.avatar-fallback{display:inline-flex;align-items:center;justify-content:center;background:#d9e5e1;color:#176b5b;font-weight:600}
.group-avatar{width:43px;height:43px}.group-title{font-size:18px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub-title{font-size:12px;color:${dark ? '#8696a0' : '#667781'};margin-top:3px}.actions{margin-left:auto;font-size:22px;color:${dark ? '#aebac1' : '#54656f'}}
.chat{flex:1;min-height:0;padding:16px 13px 10px;display:flex;flex-direction:column;justify-content:flex-end;gap:8px;overflow:hidden;${background};background-position:center;background-size:cover}
.message{display:flex;align-items:flex-end;gap:6px;max-width:92%;flex:none;animation:arrive .34s both;animation-delay:var(--delay,0s)}
.incoming{align-self:flex-start}.outgoing{align-self:flex-end}.incoming>.avatar{width:28px;height:28px}
.bubble{position:relative;max-width:100%;min-width:78px;padding:8px 9px 5px;border-radius:8px;font-size:16px;line-height:1.28;overflow-wrap:anywhere;box-shadow:0 1px 1px rgba(0,0,0,.1)}
.bubble.other{background:${dark ? '#202c33' : '#fff'}}.bubble.self{background:${dark ? '#005c4b' : '#d9fdd3'}}
.message-text{white-space:normal}.stamp{float:right;display:inline-flex;gap:3px;align-items:center;margin:5px 0 -1px 9px;font-size:10px;line-height:1;color:${dark ? '#8696a0' : '#667781'}}
.ticks{color:#53bdeb;letter-spacing:-3px;padding-right:2px}.mention{color:${dark ? '#00a884' : '#008f72'};font-weight:500}
.quote{display:flex;align-items:center;gap:7px;min-height:39px;padding:4px 6px;margin:-2px -3px 6px;border-left:3px solid #06a884;border-radius:3px;background:${dark ? 'rgba(0,0,0,.19)' : 'rgba(0,0,0,.045)'}}
.quote-copy{display:flex;flex-direction:column;min-width:0;overflow:hidden;font-size:12px}.quote-copy b{color:#06a884;font-size:12px}.quote-copy span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.quote-thumb{width:38px;height:38px;object-fit:cover;border-radius:3px;flex:none}.photo{display:block;max-width:300px;max-height:300px;object-fit:cover;border-radius:5px}
.sticker{display:block;width:112px;height:112px;object-fit:contain}.bubble:has(.sticker){min-width:0;background:transparent!important;box-shadow:none;padding:0}
.bubble:has(.sticker) .stamp{display:table;margin:2px 0 0 auto;padding:4px 6px;border-radius:6px;background:${dark ? '#005c4b' : '#d9fdd3'}}
.composer{height:65px;flex:none;background:${dark ? '#0b141a' : '#f0f2f5'};display:flex;align-items:center;gap:10px;padding:8px 13px}
.entry{height:43px;flex:1;border-radius:24px;background:${dark ? '#202c33' : '#fff'};display:flex;align-items:center;padding:0 14px;color:${dark ? '#8696a0' : '#8696a0'};font-size:15px}
.send{width:43px;height:43px;border-radius:50%;background:#00a884;color:white;display:grid;place-items:center;font-size:19px}
@keyframes arrive{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}
${payload.mode === 'video' ? '' : '.message{animation:none;opacity:1;transform:none}'}
</style></head>
<body><main class="screen" data-theme="${dark ? 'dark' : 'light'}"><div class="status"><span>${escapeHtml(clock)}</span><span>◉ ◉ ▰</span></div>
<header class="header"><span class="back">‹</span>${groupAvatar}<div style="min-width:0"><div class="group-title">${title}</div><div class="sub-title">${participants} participantes</div></div><div class="actions">⌕　⋮</div></header>
<section class="chat">${rows}</section><footer class="composer"><div class="entry">☺　Mensaje</div><div class="send">➤</div></footer></main></body></html>`
}

async function findChromeExecutable() {
  const candidates = [
    process.env.GOOGLE_CHROME_PATH,
    process.env.CHROME_PATH,
    process.env.PROGRAMFILES && join(process.env.PROGRAMFILES, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Google', 'Chrome', 'Application', 'chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/microsoft-edge',
    '/opt/google/chrome/chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      await access(candidate)
      return candidate
    } catch {}
  }
  throw new Error('No encontré Google Chrome ni Microsoft Edge. Configura GOOGLE_CHROME_PATH con la ruta del navegador.')
}

function findFfmpegExecutable() {
  if (ffmpegExecutable) return ffmpegExecutable
  const candidates = [
    process.env.SCREENWSP_FFMPEG,
    ...String(process.env.PATH || '').split(process.platform === 'win32' ? ';' : ':')
      .filter(Boolean)
      .map(directory => join(directory, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')),
    'ffmpeg',
  ].filter(Boolean)
  for (const candidate of [...new Set(candidates)]) {
    const result = spawnSync(candidate, ['-version'], { encoding: 'utf8', windowsHide: true, timeout: 5000 })
    if (!result.error && result.status === 0) {
      ffmpegExecutable = candidate
      return ffmpegExecutable
    }
  }
  throw new Error('No encontré ffmpeg. Configura SCREENWSP_FFMPEG con la ruta del ejecutable.')
}

async function getBrowser() {
  clearTimeout(idleTimer)
  browserPromise ||= puppeteer.launch({
    headless: true,
    executablePath: await findChromeExecutable(),
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  }).catch(error => {
    browserPromise = null
    throw error
  })
  return browserPromise
}

const encodeScreenwVideo = async (page, duration) => {
  const child = spawn(findFfmpegExecutable(), [
    '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(VIDEO_FPS), '-vcodec', 'png', '-i', 'pipe:0',
    '-an', '-threads', '1', '-vcodec', 'libx264', '-preset', 'ultrafast', '-crf', '30',
    '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1',
  ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
  const output = []
  let outputBytes = 0
  let stderr = ''
  let processError
  let inputError
  let outputError
  child.stdout.on('data', (chunk) => {
    outputBytes += chunk.length
    if (outputBytes > MAX_VIDEO_BYTES) {
      outputError = new Error('El video generado supera el tamaño máximo permitido.')
      child.kill()
      return
    }
    output.push(chunk)
  })
  child.stderr.on('data', (chunk) => {
    stderr = `${stderr}${chunk.toString('utf8')}`.slice(-4000)
  })
  child.stdin.on('error', (error) => {
    inputError ||= error
  })
  child.once('error', (error) => {
    processError = error
  })
  const closed = new Promise((resolve) => {
    child.once('close', (code, signal) => resolve({ code, signal }))
  })

  const stopWithError = async (error) => {
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await closed
    throw error
  }

  try {
    await page.evaluate(async () => {
      for (const message of document.querySelectorAll('.message')) {
        message.style.animation = 'none'
        void message.offsetWidth
        message.style.animation = ''
      }
      await new Promise(requestAnimationFrame)
      for (const animation of document.getAnimations()) {
        animation.pause()
        animation.currentTime = 0
      }
    })
    const frameCount = Math.max(1, Math.ceil(duration * VIDEO_FPS))
    for (let frame = 0; frame < frameCount; frame += 1) {
      if (processError) throw processError
      if (inputError) throw inputError
      if (outputError) throw outputError
      await page.evaluate((time) => {
        for (const animation of document.getAnimations()) animation.currentTime = time
      }, frame * 1000 / VIDEO_FPS)
      const screenshot = await page.screenshot({ type: 'png' })
      await new Promise((resolve, reject) => {
        child.stdin.write(screenshot, (error) => error ? reject(error) : resolve())
      })
    }
    child.stdin.end()
    const result = await closed
    if (processError) throw processError
    if (outputError) throw outputError
    if (inputError && inputError.code !== 'EPIPE') throw inputError
    if (result.code !== 0 || !outputBytes) {
      throw new Error(stderr.trim() || `FFmpeg terminó sin generar video (código ${result.code}, señal ${result.signal || 'ninguna'}).`)
    }
    return Buffer.concat(output, outputBytes)
  } catch (error) {
    await stopWithError(error)
  }
}

function scheduleBrowserShutdown(browser) {
  clearTimeout(idleTimer)
  idleTimer = setTimeout(async () => {
    if (browserPromise !== browser) return
    browserPromise = null
    await browser.close().catch(() => {})
  }, 120_000)
  idleTimer.unref?.()
}

export async function closeScreenwBrowser() {
  clearTimeout(idleTimer)
  const pending = browserPromise
  browserPromise = null
  if (pending) await (await pending).close().catch(() => {})
}

export async function renderScreenw(payload) {
  const browser = await getBrowser()
  const page = await browser.newPage()
  try {
    await page.setViewport({
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: payload.mode === 'video' ? 1 : SCALE,
    })
    await page.setContent(await buildScreenwHtml(payload), { waitUntil: 'load' })
    await page.evaluate(() => document.fonts.ready)
    if (payload.mode !== 'video') {
      return Buffer.from(await page.screenshot({ type: 'png' }))
    }

    const duration = Math.min(MAX_VIDEO_SECONDS, Math.max(2, 1.5 + (payload.messages?.length || 1) * 0.34))
    return await encodeScreenwVideo(page, duration)
  } finally {
    await page.close().catch(() => {})
    scheduleBrowserShutdown(browser)
  }
}

export async function renderGroupSnapshot({ title, messages, participantCount, now = new Date() }) {
  return renderScreenw({
    title,
    messages,
    participants: [],
    participant_count: participantCount,
    generated_at: now.toISOString(),
    theme: 'light',
    mode: 'img',
  })
}
