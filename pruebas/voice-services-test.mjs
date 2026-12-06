import assert from 'node:assert/strict'
import test from 'node:test'
import { acquireVoiceRequest, VOICE_COOLDOWN_MS } from '../lib/voice-services.js'

test('voice requests are limited per user for one minute', () => {
  const user = `voice-test-${Date.now()}`
  const otherUser = `${user}-other`

  assert.deepEqual(acquireVoiceRequest(user, 1000), { allowed: true, remainingMs: 0 })
  assert.deepEqual(acquireVoiceRequest(user, 2000), {
    allowed: false,
    remainingMs: VOICE_COOLDOWN_MS - 1000,
  })
  assert.deepEqual(acquireVoiceRequest(otherUser, 2000), { allowed: true, remainingMs: 0 })
  assert.deepEqual(acquireVoiceRequest(user, 1000 + VOICE_COOLDOWN_MS), {
    allowed: true,
    remainingMs: 0,
  })
})
