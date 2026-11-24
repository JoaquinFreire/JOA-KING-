import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import protobuf from 'protobufjs/minimal.js'
import { generateWAMessageFromContent, prepareWAMessageMedia, proto } from '@whiskeysockets/baileys'

const { Reader } = protobuf
const patchMark = Symbol.for('sharecode.sticker-audio.proto26')
const parentPatchMark = Symbol.for('sharecode.sticker-audio.parent-proto26')

function patchStickerAudioProto() {
  const Message = proto.Message
  const StickerMessage = Message.StickerMessage

  if (!Message[parentPatchMark]) {
    const encodeMessage = Message.encode
    Message.encode = function (message, writer) {
      const output = encodeMessage.call(this, message, writer)
      if (message?.stickerMessage?.audioMessage) {
        const sticker = StickerMessage.encode(message.stickerMessage).finish()
        output.uint32(210).bytes(sticker)
      }
      return output
    }
    Object.defineProperty(Message, parentPatchMark, { value: true })
  }

  if (StickerMessage[patchMark]) return
  StickerMessage.prototype.audioMessage = null
  Object.defineProperty(StickerMessage.prototype, '_audio', {
    configurable: true,
    get() { return this.audioMessage == null ? undefined : 'audioMessage' },
    set(value) { if (value !== 'audioMessage') delete this.audioMessage },
  })

  const fromObject = StickerMessage.fromObject
  StickerMessage.fromObject = function (value) {
    const sticker = fromObject.call(this, value)
    if (value?.audioMessage && !sticker.audioMessage) {
      sticker.audioMessage = Message.AudioMessage.fromObject(value.audioMessage)
    }
    return sticker
  }

  const decode = StickerMessage.decode
  StickerMessage.decode = function (data, length, endTag) {
    const bytes = data instanceof Reader
      ? data.buf.subarray(data.pos, length == null ? data.len : data.pos + length)
      : length == null ? data : data.subarray(0, length)
    const reader = Reader.create(bytes)
    let audioMessage
    while (reader.pos < reader.len) {
      const tag = reader.uint32()
      if ((tag >>> 3) === 26 && (tag & 7) === 2) {
        audioMessage = Message.AudioMessage.decode(reader, reader.uint32())
      } else reader.skipType(tag & 7)
    }
    const sticker = decode.call(this, data, length, endTag)
    if (audioMessage) sticker.audioMessage = audioMessage
    return sticker
  }

  const encodeSticker = StickerMessage.encode
  StickerMessage.encode = function (message, writer) {
    const output = encodeSticker.call(this, message, writer)
    if (message?.audioMessage) {
      Message.AudioMessage.encode(message.audioMessage, output.uint32(210).fork()).ldelim()
    }
    return output
  }

  const toObject = StickerMessage.toObject
  StickerMessage.toObject = function (message, options) {
    const object = toObject.call(this, message, options)
    if (message?.audioMessage) {
      object.audioMessage = Message.AudioMessage.toObject(message.audioMessage, options)
      if (options?.oneofs) object._audio = 'audioMessage'
    }
    return object
  }

  Object.defineProperty(StickerMessage, patchMark, { value: true })
}

function run(command, args, capture = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { windowsHide: true })
    const output = []
    const errors = []
    if (capture) child.stdout.on('data', chunk => output.push(chunk))
    child.stderr.on('data', chunk => errors.push(chunk))
    child.on('error', reject)
    child.on('close', code => {
      if (code !== 0) return reject(new Error(Buffer.concat(errors).toString().trim() || `${command} salió con código ${code}`))
      resolve(Buffer.concat(output).toString().trim())
    })
  })
}

const ffmpeg = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
const ffprobe = process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe'

async function convertVideo(input, stickerPath, audioPath, includeSourceAudio = true) {
  const hasAudio = Boolean(await run(ffprobe, [
    '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', input,
  ], true))
  const stickerJob = run(ffmpeg, [
    '-v', 'error', '-y', '-i', input, '-t', '10', '-an',
    '-vf', 'setpts=PTS-STARTPTS,fps=8,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1',
    '-c:v', 'libwebp', '-loop', '0', '-q:v', '30', '-compression_level', '3', stickerPath,
  ])
  const audioJob = hasAudio && includeSourceAudio ? run(ffmpeg, [
    '-v', 'error', '-y', '-i', input, '-map', '0:a:0', '-vn', '-t', '4.8', '-ac', '1', '-ar', '48000',
    '-af', 'aresample=48000:async=1:first_pts=0', '-application', 'voip',
    '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-f', 'ogg', audioPath,
  ]) : Promise.resolve()
  await Promise.all([stickerJob, audioJob])
  return hasAudio && includeSourceAudio
}

const markedAudio = new Map()
const markedAudioTtl = 10 * 60 * 1000
const audioKey = (chat, sender) => `${chat}:${sender}`

async function encodeSelectedAudio(buffer) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sticker-audio-mark-'))
  try {
    const input = path.join(directory, 'audio.input')
    const output = path.join(directory, 'audio.ogg')
    await writeFile(input, buffer)
    const hasAudio = Boolean(await run(ffprobe, [
      '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=index', '-of', 'csv=p=0', input,
    ], true))
    if (!hasAudio) throw new Error('El archivo citado no contiene audio.')
    await run(ffmpeg, [
      '-v', 'error', '-y', '-i', input, '-map', '0:a:0', '-vn', '-t', '4.8', '-ac', '1', '-ar', '48000',
      '-af', 'aresample=48000:async=1:first_pts=0', '-application', 'voip',
      '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-f', 'ogg', output,
    ])
    return await readFile(output)
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

async function getAudioSeconds(buffer) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'sticker-audio-duration-'))
  try {
    const input = path.join(directory, 'audio.ogg')
    await writeFile(input, buffer)
    const duration = Number(await run(ffprobe, [
      '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', input,
    ], true))
    return Number.isFinite(duration) ? Math.round(duration) : undefined
  } finally {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
  }
}

async function sendStickerAudio(conn, chat, sticker, audio, quoted, isAnimated = true) {
  patchStickerAudioProto()
  const mediaOptions = {
    upload: conn.waUploadToServer,
    logger: conn.logger || console,
    options: conn.config?.options,
  }
  const stickerMedia = { sticker, isAnimated }
  const media = audio
    ? await Promise.all([
        prepareWAMessageMedia(stickerMedia, mediaOptions),
        prepareWAMessageMedia({ audio, mimetype: 'audio/ogg; codecs=opus', ptt: true }, mediaOptions),
      ])
    : [await prepareWAMessageMedia(stickerMedia, mediaOptions)]
  if (audio) {
    const seconds = await getAudioSeconds(audio).catch(() => undefined)
    if (Number.isFinite(seconds)) media[1].audioMessage.seconds = seconds
    const audioMessage = proto.Message.AudioMessage.fromObject(media[1].audioMessage)
    if (Number.isFinite(audioMessage.seconds)) audioMessage.seconds = Math.round(audioMessage.seconds)
    media[0].stickerMessage.audioMessage = audioMessage
  }
  const outgoing = generateWAMessageFromContent(chat, media[0], {
    quoted,
    userJid: conn.user?.id,
    timestamp: new Date(),
  })
  await conn.relayMessage(chat, outgoing.message, { messageId: outgoing.key.id })
}

async function convertStillSticker(input, output) {
  await run(ffmpeg, ['-v','error','-y','-i',input,'-frames:v','1','-vf','scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000,setsar=1','-vcodec','libwebp','-q:v','55',output])
}

function isAnimatedWebP(buffer) {
  if (buffer.length < 16 || buffer.toString('ascii',0,4)!=='RIFF' || buffer.toString('ascii',8,12)!=='WEBP') return false
  for (let offset=12; offset+8<=buffer.length;) {
    const tag=buffer.toString('ascii',offset,offset+4), size=buffer.readUInt32LE(offset+4)
    if (tag==='ANIM' || tag==='ANMF') return true
    offset += 8 + size + (size & 1)
  }
  return false
}

const handler = async (m, { conn, command, usedPrefix }) => {
  const key = audioKey(m.chat, m.sender)
  if (command === 'audiosticker') {
    if (/(?:^|\s)(borrar|limpiar|clear)$/i.test(String(m.text || '').trim())) {
      const previous=markedAudio.get(key)
      if (previous) clearTimeout(previous.timer)
      markedAudio.delete(key)
      return conn.reply(m.chat, previous ? 'Audio marcado borrado.' : 'No tenias ningun audio marcado.', m)
    }
    const quoted=m.quoted
    if (!quoted || !['audioMessage','videoMessage'].includes(quoted.mtype)) return conn.reply(m.chat, 'Responde a un audio o video con '+usedPrefix+'audiosticker; luego usa '+usedPrefix+'s2 audio sobre un video, imagen o sticker. La marca dura 10 minutos y se usa una vez.', m)
    const source=await quoted.download()
    if (!Buffer.isBuffer(source)||!source.length) throw new Error('No se pudo descargar el audio citado.')
    const audio=await encodeSelectedAudio(source)
    const previous=markedAudio.get(key)
    if (previous) clearTimeout(previous.timer)
    const entry={audio,timer:null}
    entry.timer=setTimeout(()=>markedAudio.delete(key),markedAudioTtl);entry.timer.unref?.();markedAudio.set(key,entry)
    return conn.reply(m.chat, 'Audio marcado por 10 minutos. Usa '+usedPrefix+'s2 audio sobre un video, imagen o sticker; se borra al enviarlo.', m)
  }

  const quoted=m.quoted
  const useMarkedAudio=/\baudio\b/i.test(String(m.text || '')+' '+String(m.args?.join(' ') || ''))
  const validTypes=useMarkedAudio?['videoMessage','imageMessage','stickerMessage']:['videoMessage']
  if (!quoted || !validTypes.includes(quoted.mtype)) return conn.reply(m.chat, useMarkedAudio?'Responde a un video, imagen o sticker con '+usedPrefix+command+' audio; primero marca el audio con '+usedPrefix+'audiosticker.':'Responde a un video con '+usedPrefix+command+' para usar el audio de ese video. Agrega audio para usar una pista marcada.',m)
  const selected=useMarkedAudio?markedAudio.get(key):null
  if (useMarkedAudio&&!selected) return conn.reply(m.chat,'No hay audio marcado vigente. Usa '+usedPrefix+'audiosticker y luego '+usedPrefix+command+' audio.',m)
  const source=await quoted.download()
  if (!Buffer.isBuffer(source)||!source.length) throw new Error('No se pudo descargar el contenido citado.')
  const directory=await mkdtemp(path.join(os.tmpdir(),'sticker-audio-'))
  try {
    const input=path.join(directory,'source.input'), stickerPath=path.join(directory,'sticker.webp'), audioPath=path.join(directory,'audio.ogg')
    let sticker, audio=null, isAnimated=false
    if (quoted.mtype==='videoMessage') {
      await writeFile(input,source)
      const sourceHasAudio=await convertVideo(input,stickerPath,audioPath,!selected)
      isAnimated=true
      if (selected) { await writeFile(audioPath,selected.audio); audio=selected.audio }
      else if (sourceHasAudio) audio=await readFile(audioPath)
      sticker=await readFile(stickerPath)
    } else if (quoted.mtype==='stickerMessage') {
      sticker=source;isAnimated=isAnimatedWebP(source);audio=selected.audio
    } else {
      await writeFile(input,source)
      await convertStillSticker(input,stickerPath)
      sticker=await readFile(stickerPath);audio=selected.audio
    }
    if (sticker.length>500*1024) throw new Error('El sticker supera los 500 KB.')
    if (audio) await sendStickerAudio(conn,m.chat,sticker,audio,m,isAnimated)
    else await conn.sendMessage(m.chat,{sticker,isAnimated:true},{quoted:m})
    if (selected) { clearTimeout(selected.timer);markedAudio.delete(key) }
  } finally { await rm(directory,{recursive:true,force:true}).catch(()=>{}) }
}

handler.help = ['audiosticker (responde a audio/video)', 's2 (responde a video/GIF)', 's2 audio (usa audio marcado en video/imagen/sticker)']
handler.tags = ['sticker']
handler.command = ['audiosticker', 's2', 'sticker2']
export default handler
