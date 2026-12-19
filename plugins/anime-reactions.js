import { animeCommands, commandIndex } from '../lib/anime-actions.js'
import { sendReaction } from '../lib/anime-reactions.js'

const phrases = {
   angry: ['se re calentó y no hay vuelta 凸(ಠ益ಠ)凸', 'se re calentó con @ 凸(ಠ益ಠ)凸'],
  bath: ['se está dando un baño de espuma ٩(ˊᗜˋ )و', 'metió a @ en la bañera ٩(ˊᗜˋ )و'],
  bite: ['se mordió el brazo para probarse ≽^•⩊•^≼', 'le clavó los dientes a @ ≽^•⩊•^≼'],
  bleh: ['le sacó la lengua a la nada (｡╹ω╹｡)', 'le sacó la lengua a @ bien de ortiva (｡╹ω╹｡)'],
  blush: ['se puso rojo como tomate ( ˶o˶˶o˶)', 'se sonrojó entero por culpa de @ ( ˶o˶˶o˶)'],
  bored: ['mira el techo a ver si pasa algo ( ¬_¬)', 'se aburrió de las charlas de @ ( ¬_¬)'],
  clap: ['aplaude solo como foca (୨୧•͈ᴗ•͈)', 'le aplaude el show a @ (୨୧•͈ᴗ•͈)'],
  coffee: ['se clava un café bien cargado ٩(●ᴗ●)۶', 'se toma un café con @ y hablan boludeces ٩(●ᴗ●)۶'],
  cry: ['llora en posición fetal (╥_╥)', 'llora por culpa de @ (╥_╥)'],
  cuddle: ['se acurrucó con la almohada ꒰ঌ(˶ˆᗜˆ˵)໒꒱', 'se acurrucó contra @ ꒰ঌ(˶ˆᗜˆ˵)໒꒱'],
  dance: ['se manda un paso prohibido (ﾉ^ヮ^)ﾉ*:・ﾟ✧', 'arrastra a @ a bailar (ﾉ^ヮ^)ﾉ*:・ﾟ✧'],
  drunk: ['ya no se acuerda ni su nombre (⸝⸝๑﹏๑⸝⸝)', 'se curde a la par de @ (⸝⸝๑﹏๑⸝⸝)'],
  eat: ['se morfa un sanguchito (っ˘ڡ˘ς)', 'le convida la comida a @ (っ˘ڡ˘ς)'],
  facepalm: ['se agarra la cara del papelón (ভ_ ভ) ރ', 'se agarra la cara por lo que dijo @ (ভ_ ভ) ރ'],
  happy: ['está feliz porque sí ٩(˶ˆᗜˆ˵)و', 'está feliz por @ ٩(˶ˆᗜˆ˵)و'],
  hug: ['se abraza solo, nadie lo abraza (づ˶•༝•˶)づ♡', 'le tiró un abrazo de oso a @ (づ˶•༝•˶)づ♡'],
  kill: ['se mató ( ⚆ _ ⚆ )', 'mató a @ y escondió el cuerpo ( ⚆ _ ⚆ )'],
  kiss: ['se besó frente al espejo ( ˘ ³˘)♥', 'le plantó un beso a @ ( ˘ ³˘)♥'],
  laugh: ['se ríe de su propio chiste (≧▽≦)', 'se caga de risa de @ (≧▽≦)'],
  lick: ['se lamió el codo, no sabe cómo （＾ω＾）', 'le pasó la lengua por la cara a @ （＾ω＾）'],
  slap: ['se abofeteó a sí mismo ᕙ(⇀‸↼‵‵)ᕗ', 'le metió una bofetada a @ ᕙ(⇀‸↼‵‵)ᕗ'],
  sleep: ['se durmió en plena charla (∪｡∪)｡｡｡zzz', 'se quedó dormido abrazado a @ (∪｡∪)｡｡｡zzz'],
  smoke: ['se prende un pucho (￣ー￣)_旦~', 'fuma con @ mirando el atardecer (￣ー￣)_旦~'],
  spit: ['se escupió la remera ٩(๑˘^˘๑)۶', 'le escupió la cara a @ ٩(๑˘^˘๑)۶'],
  step: ['se pisó el pie solo, un genio ಥ_ಥ', 'le pisó el pie a @ y no pidió perdón ಥ_ಥ'],
  think: ['piensa… y no le sale nada (⸝⸝╸-╺⸝⸝)', 'no deja de pensar en @ (⸝⸝╸-╺⸝⸝)'],
  love: ['se ama, y con razón (≧◡≦) ♡', 'está re enamorado de @ (≧◡≦) ♡'],
  pat: ['se da palmaditas de ánimo ଘ(੭ˊᵕˋ)੭', 'le hace cariñitos en la cabeza a @ ଘ(੭ˊᵕˋ)੭'],
  poke: ['se toca la nariz para ver si existe (, , ◕.◕, , )', 'le clavó el dedo en la costilla a @ (, , ◕.◕, , )'],
  pout: ['hace pucheros hasta que le den bola (๑•́ ₃ •̀๑)', 'le hace pucheros a @ para que ceda (๑•́ ₃ •̀๑)'],
  punch: ['se pegó solo para probar (ദി˙ᗜ˙)', 'le encajó un viaje en el brazo a @ (ദ്ദി˙ᗜ˙)'],
  preg: ['quedó embarazado sin saber cómo (¬ω¬)', 'le encajó 9 meses de espera a @ (¬ω¬)'],
  run: ['salió a correr… hasta la heladera ┗(＾0＾)┓', 'salió disparado al ver llegar a @ ┗(＾0＾)┓'],
  sad: ['mira la lluvia por la ventana (｡•́︿•̀｡)', 'extraña a @ y se pone triste (｡•́︿•̀｡)'],
  scared: ['se asusta con su propia sombra (꒪ཀ꒪)', 'se esconde atrás del sillón por @ (꒪ཀ꒪)'],
  seduce: ['tira onda al aire ( ͡° ͜ʖ ͡°)', 'le tiró toda la onda a @ ( ͡° ͜ʖ ͡°)'],
  shy: ['no sabe dónde meterse (⸝⸝⸝-﹏-⸝⸝⸝)', 'se muere de vergüenza frente a @ (⸝⸝⸝-﹏-⸝⸝⸝)'],
  walk: ['pasea sin rumbo ┌( ಠ‿ಠ)┘', 'salió a caminar con @ ┌( ಠ‿ಠ)┘'],
  dramatic: ['arma un drama de telenovela (┬┬﹏┬┬)', 'le hace una escena dramática a @ (┬┬﹏┬┬)'],
  kisscheek: ['se besó la mejilla a sí mismo (˶ ˘ ³˘)', 'le dio un besito en la mejilla a @ (˶ ˘ ³˘)'],
  wink: ['se guiña el ojo en el espejo (⸝⸝> ᴗ•⸝⸝)', 'le guiñó el ojo a @ (⸝⸝> ᴗ•⸝⸝)'],
  cringe: ['siente cringe de sí mismo (ᇂ_ᇂ|||)', 'le da cringe todo lo que hace @ (ᇂ_ᇂ|||)'],
  smug: ['presume sin ningún motivo ପ(๑•ᴗ•๑)ଓ', 'le presume en la cara a @ ପ(๑•ᴗ•๑)ଓ'],
  smile: ['sonríe como un bobo ( ˶ˆᗜˆ˵ )', 'le sonrió de oreja a oreja a @ ( ˶ˆᗜˆ˵ )'],
  highfive: ['choca los cinco con el espejo (•̀o•́)ง', 'chocó los cinco con @ (•̀o•́)ง٩(ˊᗜˋ)'],
  handhold: ['se toma la mano a sí mismo (∩•̀ω•́)⊃', 'le agarró la mano a @ y no la suelta (∩•̀ω•́)⊃'],
  bully: ['se hace bullying solo, que alguien lo abrace ༼ ಠДಠ ༽', 'le está haciendo bullying a @ ༼ ಠДಠ ༽'],
  wave: ['saluda al espejo (๑˃̵ᴗ˂̵)و', 'le está saludando a @ (๑˃̵ᴗ˂̵)و'],
  tickle: ['se hace cosquillas y se ríe solo 🤭', 'le hace cosquillas a @ hasta que llore 🤭'],
  salute: ['saluda al techo 🫡', 'le hace la venia a @ 🫡'],
  bonk: ['se da un bonk en la cabeza 🔨', 'le clavó un bonk a @ 🔨'],
  yeet: ['se yeetea al vacío 🚀', 'agarró a @ y lo yeeteó 🚀'],
  stare: ['se queda mirando la pared 👀', 'le clava la mirada a @ 👀'],
  nom: ['se morfa un alfajor 😋', 'le convida un mordisco a @ 😋'],
  feed: ['se clava un guiso 🍽️', 'le da de comer en la boca a @ 🍽️'],
  thumbsup: ['da pulgar arriba sin contexto 👍', 'le da pulgar arriba a @ 👍'],
  shrug: ['se encoge de hombros, total 🤷', 'no le da ni bola a @ 🤷'],
  kick: ['se patea solo por deporte 🦵', 'le pegó una patada en el orto a @ 🦵'],
  comfort: ['se abraza las rodillas hasta calmarse 🫂', 'consuela a @ con un abrazo largo 🫂'],
  peek: ['se asoma por la puerta 🫣', 'espía a @ de reojo 🫣'],
  curious: ['se quedó con la duda y no duerme 🧐', 'no para de preguntarle cosas a @ 🧐'],
  thinkhard: ['le está dando mil vueltas al asunto 🤔', 'le da vueltas a lo que dijo @ 🤔'],
  trip: ['se tropezó con el aire 🤕', 'se tropezó y arrastró a @ 🤕'],
  sniff: ['olfatea el aire como perro perdiguero 👃', 'le está oliendo el perfume a @ 👃'],
  snuggle: ['se mete bajo la frazada 🧸', 'se acurruca bajo la frazada con @ 🧸'],
  blowkiss: ['manda un beso al aire 💋', 'le mandó un beso volado a @ 💋'],
  cold: ['tirita y se pone tres camperas 🥶', 'busca calorcito al lado de @ 🥶'],
  sing: ['canta mal y fuerte 🎤', 'le dedica una canción a @ 🎤'],
  scream: ['grita para descargar 📢', 'grita junto a @ hasta quedarse sin voz 📢'],
  nope: ['dice que no con la cabeza 🙅', 'le dijo que no en la cara a @ 🙅'],
  push: ['empuja la puerta y se golpea 🚪', 'empuja a @ fuera del camino 🚪'],
  jump: ['salta como nene en cumpleaños 🦘', 'salta abrazado a @ 🦘'],
  heat: ['se derrite de calor 🥵', 'le comparte el ventilador a @ 🥵'],
  gaming: ['agarra la consola y no suelta 🎮', 'se mata a piques con @ 🎮'],
  draw: ['dibuja palotes en una servilleta ✏️', 'le hizo un retrato feo a @ ✏️'],
  call: ['llama y no atiende nadie 📞', 'llama a @ a las 3 de la mañana 📞'],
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
