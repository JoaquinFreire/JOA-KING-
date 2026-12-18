import { animeCommands, commandIndex } from '../lib/anime-actions.js'
import { sendReaction } from '../lib/anime-reactions.js'

const phrases = {
  angry: ['está enojado/a! 凸ಠ益ಠ)凸', 'está enojado/a con @! 凸ಠ益ಠ)凸'],
  bath: ['se está bañando! ٩(ˊᗜˋ )و', 'está bañando a @! ٩(ˊᗜˋ )و'],
  bite: ['se mordió a sí mismo/a! ≽^•⩊•^≼', 'mordió a @! ≽^•⩊•^≼'],
  bleh: ['saca la lengua! (｡╹ω╹｡)', 'le sacó la lengua a @! (｡╹ω╹｡)'],
  blush: ['se sonrojó! ( ˶o˶˶o˶)', 'se sonrojó por @! ( ˶o˶˶o˶)'],
  bored: ['está aburrido/a! ( ¬_¬)', 'está aburrido/a de @! ( ¬_¬)'],
  clap: ['está aplaudiendo! (୨୧•͈ᴗ•͈)', 'está aplaudiendo por @! (୨୧•͈ᴗ•͈)'],
  coffee: ['está tomando café! ٩(●ᴗ●)۶', 'está tomando café con @! ٩(●ᴗ●)۶'],
  cry: ['está llorando! (╥_╥)', 'está llorando por @! (╥_╥)'],
  cuddle: ['se acurrucó con sí mismo/a! ꒰ঌ(˶ˆᗜˆ˵)໒꒱', 'se acurrucó con @! ꒰ঌ(˶ˆᗜˆ˵)໒꒱'],
  dance: ['está bailando! (ﾉ^ヮ^)ﾉ*:・ﾟ✧', 'está bailando con @! (ﾉ^ヮ^)ﾉ*:・ﾟ✧'],
  drunk: ['está borracho! (⸝⸝๑﹏๑⸝⸝)', 'está borracho con @! (⸝⸝๑﹏๑⸝⸝)'],
  eat: ['está comiendo! (っ˘ڡ˘ς)', 'está comiendo con @! (っ˘ڡ˘ς)'],
  facepalm: ['se da una palmada en la cara! (ভ_ ভ) ރ', 'se frustra y se da una palmada en la cara por @! (ভ_ ভ) ރ'],
  happy: ['está feliz! ٩(˶ˆᗜˆ˵)و', 'está feliz por @! ٩(˶ˆᗜˆ˵)و'],
  hug: ['se abrazó a sí mismo/a! (づ˶•༝•˶)づ♡', 'abrazó a @! (づ˶•༝•˶)づ♡'],
  kill: ['se mató a sí mismo/a! ( ⚆ _ ⚆ )', 'mató a @! ( ⚆ _ ⚆ )'],
  kiss: ['se besó a sí mismo/a! ( ˘ ³˘)♥', 'besó a @! ( ˘ ³˘)♥'],
  laugh: ['se ríe! (≧▽≦)', 'se está riendo de @! (≧▽≦)'],
  lick: ['se lamió a sí mismo/a!（＾ω＾）', 'lamió a @!（＾ω＾）'],
  slap: ['se golpeó a sí mismo/a! ᕙ(⇀‸↼‵‵)ᕗ', 'le dio una bofetada a @! ᕙ(⇀‸↼‵‵)ᕗ'],
  sleep: ['está durmiendo profundamente! (∪｡∪)｡｡｡zzz', 'duerme junto a @! (∪｡∪)｡｡｡zzz'],
  smoke: ['está fumando! (￣ー￣)_旦~', 'está fumando con @! (￣ー￣)_旦~'],
  spit: ['se escupió a sí mismo/a! ٩(๑˘^˘๑)۶', 'escupió a @! ٩(๑˘^˘๑)۶'],
  step: ['se pisó a sí mismo/a! ಥ_ಥ', 'pisó a @! sin piedad'],
  think: ['está pensando! (⸝⸝╸-╺⸝⸝)', 'está pensando en @! (⸝⸝╸-╺⸝⸝)'],
  love: ['está enamorado/a de sí mismo/a! (≧◡≦) ♡', 'está enamorado/a de @! (≧◡≦) ♡'],
  pat: ['se da palmaditas de autoapoyo! ଘ(੭ˊᵕˋ)੭', 'acaricia suavemente a @! ଘ(੭ˊᵕˋ)੭'],
  poke: ['se da un toque curioso! (, , ◕.◕, , )', 'da un golpecito a @! (, , ◕.◕, , )'],
  pout: ['hace pucheros! (๑•́ ₃ •̀๑)', 'está haciendo pucheros por @! (๑•́ ₃ •̀๑)'],
  punch: ['se golpeó a sí mismo/a! (ദി˙ᗜ˙)', 'golpea a @! con todas sus fuerzas (ദ്ദി˙ᗜ˙)'],
  preg: ['se embarazó solito/a... misterioso! (¬ω¬)', 'le regaló 9 meses de espera a @! (¬ω¬)'],
  run: ['está haciendo cardio... o eso dice! ┗(＾0＾)┓', 'sale disparado/a al ver a @ acercarse! ┗(＾0＾)┓'],
  sad: ['contempla la lluvia con expresión triste! (｡•́︿•̀｡)', 'mira por la ventana y piensa en @! (｡•́︿•̀｡)'],
  scared: ['se asusta! (꒪ཀ꒪)', 'está aterrorizado/a de @! (꒪ཀ꒪)'],
  seduce: ['susurra versos de amor al aire! ( ͡° ͜ʖ ͡°)', 'lanza una mirada que derrite a @! ( ͡° ͜ʖ ͡°)'],
  shy: ['no sabe cómo actuar... se pone rojo/a! (⸝⸝⸝-﹏-⸝⸝⸝)', 'baja la mirada tímidamente frente a @! (⸝⸝⸝-﹏-⸝⸝⸝)'],
  walk: ['pasea! ┌( ಠ‿ಠ)┘', 'está caminando con @! ┌( ಠ‿ಠ)┘'],
  dramatic: ['está montando un show digno de un Oscar! (┬┬﹏┬┬)', 'está actuando dramáticamente por @! (┬┬﹏┬┬)'],
  kisscheek: ['se besó la mejilla con cariño! (˶ ˘ ³˘)', 'besó la mejilla de @ con ternura! (˶ ˘ ³˘)'],
  wink: ['se guiñó el ojo a sí mismo/a en el espejo! (⸝⸝> ᴗ•⸝⸝)', 'le guiñó el ojo a @! (⸝⸝> ᴗ•⸝⸝)'],
  cringe: ['siente cringe! (ᇂ_ᇂ|||)', 'siente cringe por @! (ᇂ_ᇂ|||)'],
  smug: ['está presumiendo mucho últimamente! ପ(๑•ᴗ•๑)ଓ', 'está presumiendo a @! ପ(๑•ᴗ•๑)ଓ'],
  smile: ['está sonriendo! ( ˶ˆᗜˆ˵ )', 'le sonrió a @! ( ˶ˆᗜˆ˵ )'],
  highfive: ['se chocó los cinco frente al espejo! (•̀o•́)ง', 'chocó los 5 con @! (•̀o•́)ง٩(ˊᗜˋ)'],
  handhold: ['se dio la mano consigo mismo/a! (∩•̀ω•́)⊃', 'le agarró la mano a @! (∩•̀ω•́)⊃'],
  bully: ['se hace bullying solo… alguien abrácelo! ༼ ಠДಠ ༽', 'le está haciendo bullying a @! ༼ ಠДಠ ༽'],
  wave: ['se saludó a sí mismo/a en el espejo! (๑˃̵ᴗ˂̵)و', 'está saludando a @! (๑˃̵ᴗ˂̵)و'],
  tickle: ['se hace cosquillas a sí mismo/a 🤭', 'le hace cosquillas a @ 🤭'],
  salute: ['saluda 🫡', 'saluda a @ 🫡'],
  bonk: ['se golpea la cabeza a sí mismo/a 🔨', 'le da un bonk a @ 🔨'],
  yeet: ['se lanza al vacío 🚀', 'yeetea a @ 🚀'],
  stare: ['se queda mirando al vacío 👀', 'mira fijamente a @ 👀'],
  nom: ['se come algo rico 😋', 'le da de comer a @ 😋'],
  feed: ['se alimenta 🍽️', 'alimenta a @ 🍽️'],
  thumbsup: ['da pulgar arriba 👍', 'da pulgar arriba por @ 👍'],
  shrug: ['se encoge de hombros 🤷‍♂️', 'se encoge de hombros frente a @ 🤷‍♂️'],
  kick: ['se patea a sí mismo/a 🦵', 'le da una patada a @ 🦵'],
  comfort: ['busca consuelo', 'consuela a @'],
  peek: ['se asoma', 'espía a @'],
  curious: ['siente curiosidad', 'siente curiosidad por @'],
  thinkhard: ['se queda pensando', 'piensa mucho en @'],
  trip: ['se tropieza', 'se tropieza con @'],
  sniff: ['olfatea el aire', 'olfatea a @'],
  snuggle: ['se acurruca', 'se acurruca junto a @'],
  blowkiss: ['manda un beso al aire', 'le manda un beso a @'],
  cold: ['tiene frío', 'busca abrigo junto a @'],
  sing: ['canta', 'le canta a @'],
  scream: ['grita', 'grita junto a @'],
  nope: ['dice que no', 'le dice que no a @'],
  push: ['empuja con fuerza', 'empuja a @'],
  jump: ['salta', 'salta con @'],
  heat: ['tiene calor', 'comparte el ventilador con @'],
  gaming: ['está jugando', 'juega con @'],
  draw: ['hace un dibujo', 'dibuja a @'],
  call: ['hace una llamada', 'llama a @'],
}

const actions = commandIndex(animeCommands)
const handler = async (m, { conn, command }) => {
  const action = actions[command]
  return sendReaction(conn, m, action, false, phrases[action])
}

handler.command = Object.keys(actions)
handler.help = Object.values(animeCommands).map(names => names.join(' · ') + ' [@persona]')
handler.tags = ['anime']
handler.group = true

export default handler
