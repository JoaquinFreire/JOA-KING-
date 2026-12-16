import { sendMenuMessage } from '../lib/menu-image.js'

const handler = async (m, { conn }) => sendMenuMessage(conn, m.chat, `╭━━━〔 🎭 *EL IMPOSTOR* 〕━━━╮

*🕯️ ARMAR LA SALA*
✦ *%impostor crear [categoría|random]* — crea una sala en este grupo. Sin argumento, el bot elige y anuncia una categoría; con *random*, el impostor recibe tres opciones. El creador también juega.
✦ *%impostor entrar* — sumarte antes de que empiece.
✦ *%impostor salir* — salir de la sala mientras espera.
✦ *%impostor estado* — ver el código, estado y jugadores.
✦ Se permite una sola sala por grupo. Con *3 o más jugadores*, el creador, un admin o el owner puede iniciarla.

*⚔️ DURANTE LA PARTIDA*
✦ *%impostor iniciar* — reparte los roles en privado y publica el orden aleatorio.
✦ *%impostor rol 2334* — en privado envía la explicación, que se borra a los 10 segundos.
✦ *%impostor rol 2334 once* — recibe la carta como imagen de una sola vista.
✦ *%impostor decir <pista>* — dar una palabra, frase o emoji cuando te toque.
✦ *%impostor votar @persona* — elegir a quién expulsar; cada jugador vota una vez y pueden hacerlo en cualquier orden.
✦ Si hay empate, se abre otra ronda con un orden nuevo. Si expulsan a un civil, sigue la partida. Si descubren al impostor, ganan los civiles.
✦ El impostor gana cuando quedan solo él y otra persona: recibe *+10.000 de aura*.

*🛠️ CONTROL DE LA SALA*
✦ *%impostor skip* — descarta la palabra, reinicia la partida y conserva a los jugadores; vuelvan a usar *iniciar* y consultar su rol.
✦ *%impostor cambiar categoria [categoria]* - cambia el mazo antes de iniciar; sin categoria, el bot elige una al azar.
✦ *%impostor quitar @persona* — sacar a alguien que dejó de jugar. Si era su turno, la ronda continúa con el siguiente.
✦ *%impostor agregar @persona* — sumar a alguien cuando la sala espera una partida nueva.
✦ *%impostor finalizar* — cerrar definitivamente la sala. El creador, admins u owner pueden administrarla; cualquier admin puede finalizarla.
✦ Al terminar una partida, la sala queda abierta con sus jugadores y una palabra nueva. Inicien otra o usen *finalizar*.

*📚 CATÁLOGO COMPARTIDO · ADMINS Y OWNER*
✦ *%add impostor <palabra o frase> + <categoría>* — agregar una entrada a una categoría existente.
✦ *%add impostorc <nombre>* — crear una categoría nueva; luego puedes llenarla con el comando anterior.
✦ *%list impostorc* — ver las categorías y la cantidad de entradas en cada una.
✦ *%del impostor <palabra o frase>* — borrar esa entrada del catálogo.
✦ Hay categorías de animales, objetos, profesiones, comidas, vehículos, lugares, situaciones, personajes, personas conocidas, naturaleza, cosas graciosas y más.

╰━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━╯`, { quoted: m })

handler.help = ['menuimpostor']
handler.tags = ['impostor']
handler.command = ['menuimpostor']
export default handler
