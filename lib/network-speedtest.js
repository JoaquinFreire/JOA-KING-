import { randomBytes } from 'node:crypto'

const megabitsPerSecond = (bytes, elapsedMs) => {
  if (!elapsedMs) return '0.00'
  return (bytes * 8 / (elapsedMs / 1000) / 1_000_000).toFixed(2)
}

const measureLatency = async () => {
  const samples = []
  for (let index = 0; index < 5; index++) {
    const url = new URL('https://speed.cloudflare.com/__down')
    url.searchParams.set('bytes', '0')
    url.searchParams.set('check', `${Date.now()}-${index}`)
    const started = performance.now()
    const response = await fetch(url, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    if (!response.ok) throw new Error(`El servicio de velocidad respondió HTTP ${response.status}.`)
    await response.arrayBuffer()
    samples.push(performance.now() - started)
  }
  samples.sort((left, right) => left - right)
  return samples[Math.floor(samples.length / 2)]
}

const measureDownload = async () => {
  const bytes = 25 * 1024 * 1024
  const url = new URL('https://speed.cloudflare.com/__down')
  url.searchParams.set('bytes', String(bytes))
  url.searchParams.set('check', String(Date.now()))
  const started = performance.now()
  const response = await fetch(url, { signal: AbortSignal.timeout(90000), cache: 'no-store' })
  if (!response.ok) throw new Error(`La prueba de descarga respondió HTTP ${response.status}.`)
  const result = await response.arrayBuffer()
  return { bytes: result.byteLength, elapsedMs: performance.now() - started }
}

const measureUpload = async () => {
  const payload = randomBytes(10 * 1024 * 1024)
  const started = performance.now()
  const response = await fetch('https://speed.cloudflare.com/__up', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: payload,
    signal: AbortSignal.timeout(90000),
  })
  if (!response.ok) throw new Error(`La prueba de subida respondió HTTP ${response.status}.`)
  await response.arrayBuffer()
  return { bytes: payload.byteLength, elapsedMs: performance.now() - started }
}

export const runNetworkSpeedtest = async () => {
  const latencyMs = await measureLatency()
  const download = await measureDownload()
  const upload = await measureUpload()
  return { latencyMs, download, upload }
}

export const formatSpeedtestResult = (result) => [
  '*PRUEBA DE VELOCIDAD*',
  '',
  `Ping: ${Number(result.latencyMs || 0).toFixed(2)} ms`,
  `Descarga: ${megabitsPerSecond(result.download?.bytes || 0, result.download?.elapsedMs || 0)} Mbps`,
  `Subida: ${megabitsPerSecond(result.upload?.bytes || 0, result.upload?.elapsedMs || 0)} Mbps`,
  'Medición proporcionada por Cloudflare.',
].filter(Boolean).join('\n')
