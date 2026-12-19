import { adultCommands, commandIndex } from '../lib/anime-actions.js'
import { sendReaction } from '../lib/anime-reactions.js'

const phrases = {
    lewd: ['se pone en modo caliente y no lo disimula 😏', 'le calienta la cabeza a @ sin anestesia 😏'],
  hentai: ['mira hentai con los auriculares al palo 🔞', 'le manda hentai a @ a las 2 AM 🔞'],
  neko: ['se pone en cuatro y maúlla 🐱', 'le mueve las orejitas de gato en la cara a @ 🐱'],
  trap: ['te jode la cabeza con la ambigüedad 🎭', 'le hace dudar de todo a @ 🎭'],
  blowjob: ['se relame y se pone de rodillas 😳', 'le hace un pete a @ mirándolo a los ojos 😳'],
  kuni: ['abre bien las piernas 😳', 'le come la concha a @ sin ningún apuro 😳'],
  feet: ['levanta los pies y los muestra 🦶', 'le pone los pies en la cara a @ 🦶'],
  solo: ['se manda una a solas 🔞', 'se toca mirando fijo a @ 🔞'],
  yuri: ['se pone romántica y húmeda 💗', 'se come a @ sin sacarle la bombacha 💗'],
  hneko: ['se lame la mano como gata en celo 🐾', 'le muerde la oreja a @ y ronronea 🐾'],
  kemonomimi: ['se pone las orejitas y nada más 🐰', 'se deja las orejitas puestas para @ 🐰'],
  ecchi: ['se pone en modo sugestivo 😊', 'le insinúa todo a @ con la mirada 😊'],
  spank: ['se da nalgadas para probar 🍑', 'le deja el orto rojo a chirlos a @ 🍑'],
  undress: ['se saca la ropa lento, muy lento 👗', 'le va desabrochando la ropa a @ 👗'],
  sixnine: ['se pone cabeza abajo 🤸', 'se arma un 69 con @ y pierde la noción del tiempo 🤸'],
  anal: ['se prepara y respira hondo 🍩', 'se la mete a @ por el orto, sin asco 🍩'],
  fuck: ['se toca pensando en alguien 🥵', 'se garcha a @ hasta que le tiemblan las piernas 🥵'],
  suckboobs: ['se baja la remera y se ofrece 🍼', 'le chupa las tetas a @ como si no hubiera mañana 🍼'],
  cummouth: ['abre la boca y espera 😮', 'termina en la boca de @ y traga todo 😮'],
  cumshot: ['cierra los ojos y se prepara 💦', 'le acaba toda la cara a @ 💦'],
  cum: ['queda llena y no se queja 💦', 'le llena todo a @ y se caga de risa 💦'],
  lickpussy: ['se abre de piernas y espera lengua 👅', 'le pasa la lengua por toda la concha a @ 👅'],
  lickdick: ['se agacha sin decir nada 👅', 'le lame la pija de punta a punta a @ 👅'],
  lickass: ['se pone en cuatro y se aguanta 🍑', 'le come el orto a @ con ganas 🍑'],
  handjob: ['estira la mano y aprieta ✊', 'le hace la paja a @ mirándolo a la cara ✊'],
  grope: ['se deja manosear tranquilo 🫲', 'le agarra todo a @ de una 🫲'],
  grabboobs: ['se agarra las tetas y las aprieta 🍈', 'le aprieta las tetas a @ hasta hacerlo gemir 🍈'],
  boobjob: ['se pone crema y junta las tetas 🍈', 'le hace una cubana a @ bien despacio 🍈'],
  fap: ['se baja el pantalón y arranca 🍆', 'se hace la paja pensando en @ 🍆'],
  footjob: ['se saca las medias y estira los pies 🦶', 'le hace un footjob a @ hasta que largue todo 🦶'],
  fingering: ['se moja los dedos 🤞', 'le mete los dedos a @ hasta que grite 🤞'],
  creampie: ['se abre y aguanta hasta el final 🥧', 'termina adentro de @ y no se sale 🥧'],
  facesitting: ['se sienta y se acomoda 🪑', 'se sienta en la cara de @ y no se levanta 🪑'],
  futanari: ['saca algo extra y sonríe 🍆', 'le muestra a @ lo que tiene y lo deja mudo 🍆'],
  pegging: ['agarra el arnés y el lubricante 🪢', 'se la pone a @ desde atrás 🪢'],
  bondage: ['se deja atar sin chistar 🪢', 'ata a @ a la cama y le hace lo que quiere 🪢'],
  deepthroat: ['respira hondo y abre la garganta 😤', 'se la traga entera a @ hasta lagrimear 😤'],
  thighjob: ['junta los muslos y aprieta 🦵', 'le hace una rusa de piernas a @ 🦵'],
  yaoi: ['se pone en pose de sumiso 🔥', 'se come a @ sin mirar atrás 🔥'],
  bukkake: ['cierra los ojos y abre la boca 😵', 'se la acaban entre varios y @ mira 😵'],
  orgy: ['se prepara para el quilombo 🎉', 'arma una orgía y arrastra a @ 🎉'],
  squirting: ['se aguanta hasta que explota 🌊', 'hace que @ termine a chorros 🌊'],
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
