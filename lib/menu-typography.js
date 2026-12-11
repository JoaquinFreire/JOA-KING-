const SMALL_CAPS = Object.freeze({
  a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ',
  j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ꞯ', r: 'ʀ',
  s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', x: 'x', y: 'ʏ', z: 'ᴢ',
})

const smallCapsWord = (word) => [...word].map((character) => {
  const [base, ...marks] = character.normalize('NFD')
  const smallCap = SMALL_CAPS[base.toLowerCase()]
  return smallCap ? `${smallCap}${marks.join('')}` : character
}).join('')

export const toSmallCaps = (text) => {
  const protectedParts = String(text || '').split(/(`[^`]*`|[#%!.][\p{L}\p{N}_-]+)/gu)
  return protectedParts.map((part) =>
    part.startsWith('`') || /^[#%!.][\p{L}\p{N}_-]+$/u.test(part)
      ? part
      : part.replace(/[\p{L}]+/gu, smallCapsWord)
  ).join('')
}

export const formatCommandCode = (text) => String(text || '').split(/(`[^`]*`)/g).map((part) => {
  if (part.startsWith('`')) return part
  return part.replace(/\*([#%!.][^*\n]+)\*|(?<![\w`])([#%!.][\p{L}][\p{L}\p{N}_-]*)/gu, (_match, emphasized, command) =>
    `\`${emphasized || command}\``
  )
}).join('')

export const formatMenuCopy = (text) => formatCommandCode(text)
  .split('\n')
  .map((line) => /^\s*>\s/.test(line) ? toSmallCaps(line) : line)
  .join('\n')

export const formatMudaeMenu = (text) => String(text || '').split('\n').map((line) => {
  if (!/^\s*[•-]\s/.test(line)) return line
  const commandStart = line.search(/[#%!.][\p{L}]/u)
  const separator = / · |: /.exec(line)
  if (commandStart >= 0 && separator && separator.index > commandStart) {
    const signature = line.slice(commandStart, separator.index).trimEnd()
    return `${line.slice(0, commandStart)}\`${signature}\`${toSmallCaps(line.slice(separator.index))}`
  }
  return toSmallCaps(formatCommandCode(line))
}).join('\n')
