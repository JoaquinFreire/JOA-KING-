import { adultCommands, commandIndex } from '../lib/anime-actions.js'
import { sendReaction } from '../lib/anime-reactions.js'

const phrases = {
  lewd: ['se pone travieso/a 😏', 'le pone un poco de picardia a @ 😏'],
  hentai: ['mira algo picante 🔞', 'comparte hentai con @ 🔞'],
  neko: ['hace travesuras de gatito 🐱', 'le muestra sus orejitas de neko a @ 🐱'],
  trap: ['juega a las apariencias 🎭', 'engaña a @ 🎭'],
  blowjob: ['se pone caliente 😳', 'le ofrece placer oral a @ 😳'],
  kuni: ['se pone caliente 😳', 'le da placer oral a @ 😳'],
  feet: ['muestra sus pies 🦶', 'le enseña los pies a @ 🦶'],
  solo: ['se toca a sí mismo/a 🔞', 'se exhibe frente a @ 🔞'],
  yuri: ['se siente romántico 💗', 'comparte un momento lésbico con @ 💗'],
  hneko: ['es un gatito travieso 🐾', 'le muestra su lado gatito a @ 🐾'],
  kemonomimi: ['usa orejas de animal 🐰', 'le muestra sus orejas de animal a @ 🐰'],
  ecchi: ['se pone travieso/a 😊', 'le pone un poco de picardia a @ 😊'],
}

const actions = commandIndex(adultCommands)
const handler = (m, { conn, command, text }) => {
  const action = actions[command]
  const caption = phrases[action] || [`eligió ${action} 🔞`, `comparte ${action} con @ 🔞`]
  const type = ['hentai', 'yuri'].includes(action) ? String(text || '').replace(/@\d+/g, '').trim() : undefined
  return sendReaction(conn, m, action, true, caption, type)
}

handler.command = Object.keys(actions)
handler.help = Object.values(adultCommands).map(names => names.join(' · ') + ' [@persona]')
handler.tags = ['nsfw']
handler.nsfw = true

export default handler
