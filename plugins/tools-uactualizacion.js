const updates = [
  {
    date: '01/12/2026',
    text: [
      '%upcanal publica texto, audio, imagen, video/GIF, sticker o documento en el canal configurado con %edit canal + NombreCanal; requiere owner y que el bot sea admin.',
      'Shenlong agrega riqueza (1500 monedas entre destinatarios) y bendicion (17 de valor a cada personaje del destinatario); %bankm y %bancom consultan saldo.',
      'Las 7 esferas permiten pedir %shenlong admirar <nombre exacto> (+1767), %shenlong riqueza y %shenlong bendicion. %lastimarp ahora quita 450; %alimentarp cuesta 200 y protege a la mascota 5 dias acumulables.',
      '%sugok anuncia en el grupo el texto de la sugerencia aceptada.',
    ].join('\n'),
  },
  {
    date: '30/11/2026',
    text: [
      '🎴 *Mudae:* los 100 personajes de mayor valor reciben emojis por rango en RW, VP y listas. Se sumaron %lastimarp (−600, mínimo 0), %sanarp (+300) y mascotas por 1000 monedas con %mascotap.',
      '⏳ *Inactividad:* tras 1 día sin actividad se libera un personaje al azar y se avisa en el grupo; la revisión se repite cada 12 h hasta que la persona vuelva a usar el juego.',
      '📨 *Aportes:* %suggest / %sugerir y %report / %reportar tienen espera de 5 min por jugador. El owner principal puede responder %sugok, %sugno, %reportok o %reportno al aviso privado: aprobar da +15 monedas y rechazar resta hasta 2. %bangood permite al owner restringir el comando good a un admin.',
      '🐉 *Esferas:* al reunirse las 7, se liberan tras 1 día y medio; ainfo muestra el estado. Geomundi da 500 de aura y Geocapi 400; Shenlong vuelve a mostrar la imagen del dragón.',
      '✨ *Recompensas:* RW destaca los personajes libres que alguien desea y el reclamo informa la recompensa del hechizo cuando la entrega.',
      '🏆 *Rankings:* topmujeres y tophombres muestran 10 por defecto y aceptan una cantidad opcional.',
      '📦 *Caja misteriosa:* puede dar +100/+200 o quitar 20/150 de aura, dar 25 o quitar 15 monedas, dar 2 RW temporarias, quitar 1 RW y regalar un beso sorpresa. *Bendición del desapego* suma 15 monedas por cada personaje liberado durante 12 h.',
      '🛒 *Kiosko:* RW permanente a 475 monedas y una RW simple por 35; comprar espacios de wishlist cuesta 50 monedas más por nivel.',
      '📨 *Owner:* ya puede resolver sugerencias y reportes respondiendo al aviso privado del bot; el reclamo informa la recompensa del hechizo en el mismo mensaje.',
    ].join('\n'),
  },
  {
    date: '26/11/2026',
    text: [
      '🎴 *Mudae:* el Imán de álbum ahora quintuplica la probabilidad relativa del álbum elegido.',
      '🎞️ *Stickers:* audiosticker dura 5 minutos; SA2 envía sticker sonoro premium y SA3 lo envía sin premium.',
      '◻️ *Recorte:* agrega + cuadro y, si querés, + arriba, + centro o + abajo en los comandos compatibles.',
      '🧲 *Comandos:* se agregó %omoverpj para que el owner principal transfiera cualquier personaje del grupo.',
      '🗂️ *Menú:* ahora hay una sección propia para stickers.',
    ].join('\n'),
  },
]

const handler = async (m, { conn }) => {
  const latest = updates.slice(0, 3)
  const body = latest.map((update) => `📅 *${update.date}*\n${update.text}`).join('\n\n')
  return conn.reply(m.chat, `🆕 *ÚLTIMAS ACTUALIZACIONES*\n\n${body}`, m)
}

handler.help = ['uactualizacion']
handler.tags = ['main']
handler.command = ['uactualizacion']

export default handler
