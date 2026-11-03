const EMOJI_ALPHABET = '😀 😃 😄 😁 😆 😅 😂 🙂 🙃 😉 😊 😇 🥰 😍 🤩 😘 😗 😚 😙 🥲 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🫡 🤐 🤨 😐 😑 😶 🫥 😏 😒 🙄 😬 🤥 😌 😔 😪 🤤 😴 😷 🤒 🤕 🤢 🤮 🤧 🥵 🥶 🥴 😵 🤯 🤠 🥳 🥸 😎 🤓 🧐'.split(/\s+/).map((emoji) => emoji.replace(/\uFE0F/g, ''))
const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const EMOJI_TO_BASE64 = new Map(EMOJI_ALPHABET.map((emoji, index) => [emoji.replace(/\uFE0F/g, ''), BASE64_ALPHABET[index]]))
const BASE64_TO_EMOJI = new Map([...BASE64_ALPHABET].map((character, index) => [character, EMOJI_ALPHABET[index]]))
const PREFIX = '🔐'

const handler = async (m, { command, text, usedPrefix, conn }) => {
  const input = String(text || '').trim()
  if (!input) {
    const usage = command === 'emojiencode'
      ? `${usedPrefix}emojiencode <texto>`
      : `${usedPrefix}emojidecode <emojis>`
    return conn.reply(m.chat, `Uso: ${usage}`, m)
  }

  if (command === 'emojiencode') {
    const base64 = Buffer.from(input, 'utf8').toString('base64').replace(/=+$/, '')
    const encoded = [...base64].map((character) => BASE64_TO_EMOJI.get(character)).join('')
    return conn.reply(m.chat, `${PREFIX}${encoded}`, m)
  }

  const compact = input.replace(/^🔐/, '').replace(/\s+/g, '').replace(/\uFE0F/g, '')
  const base64 = [...compact].map((emoji) => EMOJI_TO_BASE64.get(emoji))
  if (!base64.length || base64.some((character) => !character) || base64.length % 4 === 1) {
    return conn.reply(m.chat, 'No reconocí esos emojis. Copiá el código completo que empieza con 🔐.', m)
  }
  const padded = base64.join('') + '='.repeat((4 - base64.length % 4) % 4)
  try {
    return conn.reply(m.chat, Buffer.from(padded, 'base64').toString('utf8'), m)
  } catch {
    return conn.reply(m.chat, 'No pude decodificar ese mensaje.', m)
  }
}

handler.help = ['emojiencode <texto>', 'emojidecode <emojis>']
handler.tags = ['tools']
handler.command = ['emojiencode', 'emojidecode']

export default handler
