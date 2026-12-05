import assert from 'node:assert/strict'
import { fetchInstagramProfile } from '../lib/instagram-profile.js'
import { formatSpeedtestResult } from '../lib/network-speedtest.js'
import { resolveWhisperModel } from '../lib/node-transcription.js'

const requestLog = []
const profile = await fetchInstagramProfile('joa.king', {
  session: {
    authorization_data: { ds_user_id: '12345', sessionid: 'session-value' },
    cookies: { rur: 'region' },
    user_agent: 'test-agent',
  },
  fetchImpl: async (url, options) => {
    requestLog.push({ url: String(url), options })
    return Response.json({
      data: {
        user: {
          username: 'joa.king',
          full_name: 'Joa King',
          pk: '12345',
          edge_followed_by: { count: 10 },
          edge_follow: { count: 20 },
          edge_owner_to_timeline_media: { count: 30 },
          is_private: true,
          is_verified: false,
          biography: 'Hola',
          hd_profile_pic_url_info: { url: 'https://example.com/avatar.jpg' },
        },
      },
    })
  },
})
assert.equal(profile.username, 'joa.king')
assert.equal(profile.follower_count, 10)
assert.equal(profile.following_count, 20)
assert.equal(profile.media_count, 30)
assert.equal(profile.profile_pic_url, 'https://example.com/avatar.jpg')
assert.equal(profile.profile_pic_url_hd, 'https://example.com/avatar.jpg')
assert.equal(profile.url, 'https://www.instagram.com/joa.king/')
assert.match(requestLog[0].url, /username=joa\.king/)
assert.match(requestLog[0].options.headers.Cookie, /sessionid=session-value/)
assert.equal(requestLog[0].options.headers['User-Agent'], 'test-agent')

await assert.rejects(fetchInstagramProfile('example', {
  session: null,
  fetchImpl: async () => new Response('blocked', { status: 429 }),
}), /HTTP 429/)
await assert.rejects(fetchInstagramProfile('joako_freire', {
  session: null,
  fetchImpl: async () => new Response(
    '<html class="not-logged-in"><title>Page Not Found</title></html>',
    { status: 404, headers: { 'Content-Type': 'text/html' } },
  ),
}), /No se enviaron cookies de sesión.*session\.json/)
await assert.rejects(fetchInstagramProfile('example', {
  session: null,
  fetchImpl: async () => Response.json({ data: { user: null } }),
}), /no devolvió los datos/)

assert.equal(resolveWhisperModel('small'), 'onnx-community/whisper-small')
assert.equal(resolveWhisperModel('org/custom-model'), 'org/custom-model')
assert.throws(() => resolveWhisperModel('not-a-model'), /no reconocido/)

const speedSummary = formatSpeedtestResult({
  latencyMs: 20,
  download: { bytes: 25_000_000, elapsedMs: 1000 },
  upload: { bytes: 10_000_000, elapsedMs: 2000 },
})
assert.match(speedSummary, /Ping: 20\.00 ms/)
assert.match(speedSummary, /Descarga: 200\.00 Mbps/)
assert.match(speedSummary, /Subida: 40\.00 Mbps/)

console.log('Todos los tests de los ports Node de Python pasaron')
