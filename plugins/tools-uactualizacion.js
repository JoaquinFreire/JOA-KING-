const updates = [
  {
    date: '26/11/2026',
    text: [
      '🎴 *Mudae:* el Imán de álbum ahora quintuplica la probabilidad relativa del álbum elegido.',
      '🎞️ *Stickers:* audiosticker dura 5 minutos; SA2 envía sticker sonoro premium y SA3 lo envía sin premium.',
      '◻️ *Recorte:* agrega `+ cuadro` y, si querés, `+ arriba`, `+ centro` o `+ abajo` en los comandos compatibles.',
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
