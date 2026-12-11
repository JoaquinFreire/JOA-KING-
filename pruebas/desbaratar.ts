import { downloadContentFromMessage, downloadMediaMessage, getContentType, proto } from 'baileys';
import { Command, CommandContext } from '../../types';
import { Deco } from '../../utils/deco';
import { getSoundStickerAudioFromStore } from '../../utils/soundStickerCache';
import { WebpAnalysis, analyzeWebp } from '../../utils/sticker';
import { PROTO_CONTEXT_TYPES, collectUnknownGroups, decodeRawProtobufTree, formatVarintValue, isProtoMessageInstance, protoTags } from '../../utils/vivoProto';
import type { UnknownGroup } from '../../utils/vivoProto';
import { WRAPPER_MESSAGE_KEYS, collectMediaNodes, deepFindMedia, deepFindMediaCandidates, describeError, executeVivoSave, extractContextInfoDeep, extractHttpStatus, resolveNextWrapperChild, unwrapMessageDeep, withTimeout } from '../../utils/vivoSave';
import type { DeepMediaType, MediaCandidate } from '../../utils/vivoSave';

export { KNOWN_AUDIO_TAGS, KNOWN_ROOT_TAGS, KNOWN_STICKER_TAGS, decodeRawProtobufTree, tagsOf } from '../../utils/vivoProto';
export type { ProtoTagMap } from '../../utils/vivoProto';
export { WRAPPER_MESSAGE_KEYS, deepFindMedia, deepFindMediaCandidates, extractContextInfoDeep, runVivoSaveLadder, unwrapMessageDeep } from '../../utils/vivoSave';
export type { DeepMediaType, MediaCandidate, VerifiedSavedMedia, VivoSaveResult, VivoSaveStep } from '../../utils/vivoSave';

export { WebpAnalysis, analyzeWebp };

/**
 * Serializa de manera segura cualquier estructura de Baileys / Protobuf a JSON formateado:
 * - Convierte Buffers / Uint8Arrays compactando hashes/keys pequeños a Base64 y resumiendo thumbnails largos
 * - Convierte BigInt y objetos Long de protobuf a números/strings legibles
 * - Previene errores de recursión o referencias circulares
 */
export function serializeRawBaileys(obj: any): string {
  const seen = new WeakSet();

  function clean(val: any, depth = 0): any {
    if (depth > 14) return '[MaxDepth]';
    if (val === null || val === undefined) return val;

    if (typeof val === 'bigint') return val.toString();
    if (typeof val === 'number' || typeof val === 'string' || typeof val === 'boolean') return val;

    if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
      const buf = Buffer.from(val);
      if (buf.length <= 48) {
        return `<Buffer ${buf.length}b: ${buf.toString('base64')}>`;
      }
      return `<Buffer ${buf.length} bytes>`;
    }

    if (typeof val === 'object') {
      if (seen.has(val)) return '[Circular]';
      seen.add(val);

      if (typeof val.toNumber === 'function') {
        try {
          return val.toNumber();
        } catch (convErr: any) {
          return `${String(val)} [toNumber error: ${convErr?.message || convErr}]`;
        }
      }
      if (typeof val.low === 'number' && typeof val.high === 'number') {
        return String(val);
      }

      if (Array.isArray(val)) {
        return val.map((item) => clean(item, depth + 1));
      }

      const res: Record<string, any> = {};
      for (const [k, v] of Object.entries(val)) {
        res[k] = clean(v, depth + 1);
      }
      return res;
    }

    return String(val);
  }

  const cleaned = clean(obj);
  return JSON.stringify(cleaned, null, 2);
}

/**
 * Busca de forma recursiva si un mensaje contiene un verdadero Sound Sticker
 * (Tag 134 soundStickerMessage o StickerMessage con AudioMessage adjunto).
 */
export function findSoundStickerInfo(obj: any, depth = 0): {
  sticker: any;
  audio: any;
  path: string;
} | null {
  if (!obj || typeof obj !== 'object' || depth > 10) return null;

  // 1. soundStickerMessage / lottieStickerMessage directo
  for (const wrapperKey of ['soundStickerMessage', 'lottieStickerMessage'] as const) {
    const wrapped = obj[wrapperKey]?.message;
    if (wrapped?.stickerMessage) {
      const stk = wrapped.stickerMessage;
      const aud = stk.audioMessage || wrapped.audioMessage;
      if (aud) {
        return { sticker: stk, audio: aud, path: `${wrapperKey}.message.stickerMessage` };
      }
    }
  }

  // 2. stickerMessage con audioMessage integrado
  if (obj.stickerMessage?.audioMessage) {
    return { sticker: obj.stickerMessage, audio: obj.stickerMessage.audioMessage, path: 'stickerMessage.audioMessage' };
  }

  // 3. Objeto quoted
  if (obj.quotedMessage) {
    const qSub = findSoundStickerInfo(obj.quotedMessage, depth + 1);
    if (qSub) return qSub;
  }

  // 4. Búsqueda por propiedades
  for (const [k, v] of Object.entries(obj)) {
    if (v && typeof v === 'object' && !Buffer.isBuffer(v) && !(v instanceof Uint8Array)) {
      const sub = findSoundStickerInfo(v, depth + 1);
      if (sub) return sub;
    }
  }

  return null;
}

// ─── DESCARGA CON TRAZA DE INTENTOS ──────────────────────────────────────────
export interface DownloadAttempt {
  strategy: string;
  ok: boolean;
  bytes: number | null;
  httpStatus: number | null;
  cause: string;
  url: string | null;
  durationMs: number;
}

export interface DownloadMediaResult {
  buffer: Buffer | null;
  attempts: DownloadAttempt[];
  errors: string[];
}

function mediaUrlOf(payload: any): string | null {
  if (!payload || typeof payload !== 'object') return null;
  if (typeof payload.url === 'string' && payload.url.length > 0) return payload.url;
  if (typeof payload.directPath === 'string' && payload.directPath.startsWith('/')) {
    return `https://mmg.whatsapp.net${payload.directPath}`;
  }
  return null;
}

/**
 * Punto 3: intenta ambas vías de descarga y acumula la causa/HTTP de CADA intento.
 * Devuelve el buffer (o null) junto con la traza completa, sin catch mudos.
 */
export async function downloadMediaPayload(
  payload: any,
  type: string,
  sock: any,
  msgKey?: any
): Promise<DownloadMediaResult> {
  const attempts: DownloadAttempt[] = [];
  const errors: string[] = [];

  if (!payload || typeof payload !== 'object') {
    const cause = 'payload inválido o ausente';
    attempts.push({
      strategy: 'validación',
      ok: false,
      bytes: null,
      httpStatus: null,
      cause,
      url: null,
      durationMs: 0,
    });
    errors.push(`validación: ${cause}`);
    return { buffer: null, attempts, errors };
  }

  const workingPayload = { ...payload };
  if (!workingPayload.url && typeof workingPayload.directPath === 'string' && workingPayload.directPath.startsWith('/')) {
    workingPayload.url = `https://mmg.whatsapp.net${workingPayload.directPath}`;
  }

  const mediaType = (type === 'sticker' || type === 'image' || type === 'video' || type === 'audio' || type === 'document')
    ? type
    : 'sticker';
  const url = mediaUrlOf(workingPayload);

  // Intento 1: stream nativo de Baileys (descarga + descifrado AES)
  let startedAt = Date.now();
  try {
    const buffer = await withTimeout((async () => {
      const stream = await downloadContentFromMessage(workingPayload, mediaType as any);
      let downloaded = Buffer.from([]);
      for await (const chunk of stream) {
        downloaded = Buffer.concat([downloaded, chunk]);
      }
      return downloaded;
    })(), 30000, 'downloadContentFromMessage');
    const ok = buffer.length > 0;
    const cause = ok ? 'ok' : `stream vacío (fileLength declarado: ${workingPayload.fileLength ?? 'n/d'})`;
    attempts.push({
      strategy: 'downloadContentFromMessage (stream AES)',
      ok,
      bytes: buffer.length,
      httpStatus: ok ? 200 : null,
      cause,
      url,
      durationMs: Date.now() - startedAt,
    });
    if (ok) return { buffer, attempts, errors };
    errors.push(`downloadContentFromMessage: ${cause}`);
  } catch (err: any) {
    const httpStatus = extractHttpStatus(err);
    const cause = describeError(err);
    attempts.push({
      strategy: 'downloadContentFromMessage (stream AES)',
      ok: false,
      bytes: null,
      httpStatus,
      cause,
      url,
      durationMs: Date.now() - startedAt,
    });
    errors.push(`downloadContentFromMessage: ${cause}`);
  }

  // Intento 2: downloadMediaMessage de Baileys (incluye reuploadRequest solo si hay key válido)
  startedAt = Date.now();
  try {
    const fakeMsg: any = { message: {} };
    if (msgKey && typeof msgKey === 'object' && msgKey.id && msgKey.remoteJid) {
      fakeMsg.key = msgKey;
    }
    if (mediaType === 'sticker') fakeMsg.message.stickerMessage = workingPayload;
    else if (mediaType === 'image') fakeMsg.message.imageMessage = workingPayload;
    else if (mediaType === 'video') fakeMsg.message.videoMessage = workingPayload;
    else if (mediaType === 'audio') fakeMsg.message.audioMessage = workingPayload;
    else fakeMsg.message.documentMessage = workingPayload;

    const dlCtx = fakeMsg.key && sock?.updateMediaMessage
      ? { reuploadRequest: sock.updateMediaMessage, logger: sock?.logger as any }
      : undefined;

    const rawBuffer = await withTimeout(downloadMediaMessage(fakeMsg, 'buffer', {}, dlCtx), 30000, 'downloadMediaMessage');
    const buffer = Buffer.isBuffer(rawBuffer)
      ? rawBuffer
      : (rawBuffer ? Buffer.from(rawBuffer as any) : Buffer.from([]));
    const ok = buffer.length > 0;
    const cause = ok ? 'ok' : `buffer vacío (fileLength declarado: ${workingPayload.fileLength ?? 'n/d'})`;
    attempts.push({
      strategy: 'downloadMediaMessage (buffer Baileys)',
      ok,
      bytes: buffer.length,
      httpStatus: ok ? 200 : null,
      cause,
      url,
      durationMs: Date.now() - startedAt,
    });
    if (ok) return { buffer, attempts, errors };
    errors.push(`downloadMediaMessage: ${cause}`);
  } catch (err: any) {
    const httpStatus = extractHttpStatus(err);
    const cause = describeError(err);
    attempts.push({
      strategy: 'downloadMediaMessage (buffer Baileys)',
      ok: false,
      bytes: null,
      httpStatus,
      cause,
      url,
      durationMs: Date.now() - startedAt,
    });
    errors.push(`downloadMediaMessage: ${cause}`);
  }

  return { buffer: null, attempts, errors };
}

/** Alias explícito para compatibilidad interna. */
export const downloadMediaPayloadDetailed = downloadMediaPayload;

/**
 * Extrae texto de cualquier estructura de mensaje
 */
export function extractTextDeep(obj: any, depth = 0): string | null {
  if (!obj || depth > 8) return null;
  if (typeof obj === 'string') return obj.trim() || null;
  if (typeof obj !== 'object') return null;

  if (typeof obj.conversation === 'string' && obj.conversation.trim()) {
    return obj.conversation.trim();
  }
  if (typeof obj.extendedTextMessage?.text === 'string' && obj.extendedTextMessage.text.trim()) {
    return obj.extendedTextMessage.text.trim();
  }
  if (typeof obj.body?.text === 'string' && obj.body.text.trim()) {
    return obj.body.text.trim();
  }
  if (typeof obj.caption === 'string' && obj.caption.trim()) {
    return obj.caption.trim();
  }
  if (obj.protocolMessage?.editedMessage) {
    const editedText = extractTextDeep(obj.protocolMessage.editedMessage, depth + 1);
    if (editedText) return editedText;
  }
  if (typeof obj.selectedDisplayText === 'string' && obj.selectedDisplayText.trim()) {
    return obj.selectedDisplayText.trim();
  }
  if (typeof obj.selectedButtonId === 'string' && obj.selectedButtonId.trim()) {
    return obj.selectedButtonId.trim();
  }
  if (typeof obj.title === 'string' && obj.title.trim()) {
    return obj.title.trim();
  }

  for (const [k, v] of Object.entries(obj)) {
    if (k === 'contextInfo') continue;
    if (v && typeof v === 'object' && !Buffer.isBuffer(v)) {
      const res = extractTextDeep(v, depth + 1);
      if (res) return res;
    }
  }

  return null;
}

export interface DisassembledContent {
  type: 'media' | 'text' | 'contact' | 'location' | 'poll';
  mediaType?: 'sticker' | 'image' | 'video' | 'audio' | 'document';
  mediaPayload?: any;
  text?: string;
  contactPayload?: any;
  locationPayload?: any;
  pollPayload?: any;
}

/**
 * Desbarata cualquier mensaje citado y extrae el contenido que tenga dentro
 */
export function disassembleAnyMessage(target: any): DisassembledContent | null {
  if (!target || typeof target !== 'object') return null;

  const foundMedia = deepFindMedia(target);

  if (foundMedia) {
    return {
      type: 'media',
      mediaType: foundMedia.type,
      mediaPayload: foundMedia.payload,
    };
  }

  const unwrapped = unwrapMessageDeep(target);

  if (unwrapped.contactMessage?.vcard || target.contactMessage?.vcard) {
    return {
      type: 'contact',
      contactPayload: unwrapped.contactMessage || target.contactMessage,
    };
  }
  if (unwrapped.contactsArrayMessage?.contacts || target.contactsArrayMessage?.contacts) {
    return {
      type: 'contact',
      contactPayload: unwrapped.contactsArrayMessage || target.contactsArrayMessage,
    };
  }

  if (unwrapped.locationMessage || unwrapped.liveLocationMessage || target.locationMessage || target.liveLocationMessage) {
    return {
      type: 'location',
      locationPayload: unwrapped.locationMessage || unwrapped.liveLocationMessage || target.locationMessage || target.liveLocationMessage,
    };
  }

  const poll = unwrapped.pollCreationMessage || unwrapped.pollCreationMessageV2 || unwrapped.pollCreationMessageV3 ||
               target.pollCreationMessage || target.pollCreationMessageV2 || target.pollCreationMessageV3;
  if (poll) {
    return {
      type: 'poll',
      pollPayload: poll,
    };
  }

  const text = extractTextDeep(unwrapped) || extractTextDeep(target);
  if (text) {
    return {
      type: 'text',
      text,
    };
  }

  return null;
}

// ─── MODO DEEP: INFORME FORENSE EN UN ÚNICO .TXT ─────────────────────────────
interface WrapperStep {
  depth: number;
  path: string;
  keys: string[];
  wrapperKey: string | null;
  tagId: number | null;
  contentType: string;
  rawType: string;
  hasChild: boolean;
}

interface WrapperHit {
  path: string;
  key: string;
  hasMessage: boolean;
  tagId: number | null;
  tagContext: string | null;
}

const WRAPPER_LIKE_KEYS = new Set<string>([
  ...WRAPPER_MESSAGE_KEYS,
  'messageContextInfo',
  'protocolMessage',
  'quotedMessage',
  'futureProofMessage',
  'sendPaymentMessage',
  'requestPaymentMessage',
]);

function findTagIdForField(fieldName: string): { context: string; id: number } | null {
  for (const entry of PROTO_CONTEXT_TYPES) {
    const id = protoTags(entry.context).byName[fieldName];
    if (id !== undefined) return { context: entry.context, id };
  }
  return null;
}

function messageContentTypeOf(obj: any): string {
  if (!obj || typeof obj !== 'object') return '(n/d)';
  try {
    const contentType = getContentType(obj);
    if (contentType) return contentType;
  } catch (err: any) {
    console.warn(`[Vivo] getContentType falló: ${err?.message || err}`);
  }
  if (typeof obj.conversation === 'string') return 'conversation';
  const keys = Object.keys(obj).filter((key) => key !== '_unknown');
  const contentKey = keys.find((key) =>
    key !== 'messageContextInfo' &&
    key !== 'senderKeyDistributionMessage' &&
    (key.endsWith('Message') || key === 'conversation')
  );
  return contentKey || keys[0] || '(vacío)';
}

function collectWrapperChain(message: any): WrapperStep[] {
  const steps: WrapperStep[] = [];
  let current = message;
  let currentPath = 'message';

  for (let depth = 0; depth < 20 && current && typeof current === 'object'; depth++) {
    const keys = Object.keys(current).filter((key) => key !== '_unknown');
    const next = resolveNextWrapperChild(current);
    const wrapperKey = next?.wrapperKey || null;
    const tagId = wrapperKey ? (protoTags('root').byName[wrapperKey] ?? null) : null;
    const contentType = messageContentTypeOf(current);
    const rawPropType = typeof current.type !== 'undefined' ? String(current.type) : null;
    const mTypeLabel = rawPropType ? `${contentType} (.type=${rawPropType})` : contentType;

    steps.push({
      depth,
      path: currentPath,
      keys,
      wrapperKey,
      tagId,
      contentType,
      rawType: mTypeLabel,
      hasChild: Boolean(next),
    });

    if (!next) break;
    current = next.child;
    currentPath += `.${next.childSubpath}`;
  }

  return steps;
}

function findWrapperKeysDeep(
  obj: any,
  pathStr = 'message',
  out: WrapperHit[] = [],
  seen: WeakSet<object> = new WeakSet(),
  depth = 0
): WrapperHit[] {
  if (!obj || typeof obj !== 'object' || depth > 18) return out;
  if (seen.has(obj)) return out;
  seen.add(obj);

  if (Array.isArray(obj)) {
    obj.forEach((item, index) => findWrapperKeysDeep(item, `${pathStr}[${index}]`, out, seen, depth + 1));
    return out;
  }

  for (const [key, value] of Object.entries(obj)) {
    if (WRAPPER_LIKE_KEYS.has(key) && value && typeof value === 'object') {
      const tag = findTagIdForField(key);
      out.push({
        path: `${pathStr}.${key}`,
        key,
        hasMessage: Boolean((value as any).message || (value as any).editedMessage || (value as any).noteMessage),
        tagId: tag?.id ?? null,
        tagContext: tag?.context ?? null,
      });
    }
    if (value && typeof value === 'object' && !Buffer.isBuffer(value) && !(value instanceof Uint8Array)) {
      findWrapperKeysDeep(value, `${pathStr}.${key}`, out, seen, depth + 1);
    }
  }

  return out;
}

function hasFieldAnywhere(obj: any, fieldName: string, seen: WeakSet<object> = new WeakSet(), depth = 0): boolean {
  if (!obj || typeof obj !== 'object' || depth > 18) return false;
  if (seen.has(obj)) return false;
  seen.add(obj);

  const val = (obj as any)[fieldName];
  if (val !== undefined && val !== null) {
    if (typeof val === 'string' && val.length > 0) return true;
    if (Buffer.isBuffer(val) || val instanceof Uint8Array) {
      if (val.length > 0) return true;
    } else if (typeof val === 'object' && Object.keys(val).length > 0) {
      return true;
    }
  }

  for (const [k, child] of Object.entries(obj)) {
    if (k === '_unknown') continue;
    if (child && typeof child === 'object' && !Buffer.isBuffer(child) && !(child instanceof Uint8Array)) {
      if (hasFieldAnywhere(child, fieldName, seen, depth + 1)) return true;
    }
  }
  return false;
}

function formatPresence(field: string, value: any): string {
  if (value === undefined || value === null) return 'AUSENTE';

  if (typeof value === 'string') {
    if (value.length === 0) return 'AUSENTE';
    if (field === 'caption') {
      return `PRESENTE (${value.length} chars): ${JSON.stringify(value.slice(0, 300))}`;
    }
    if (field === 'url' || field === 'directPath' || field === 'thumbnailDirectPath' || field === 'staticUrl') {
      return `PRESENTE (${value.length} chars): ${value.slice(0, 160)}`;
    }
    if (field === 'mediaKey' || field.includes('Sha')) {
      return `PRESENTE (${value.length} chars): ${value}`;
    }
    return `PRESENTE (${value.length} chars): ${value.slice(0, 100)}`;
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    const buffer = Buffer.from(value);
    if (buffer.length === 0) return 'AUSENTE';
    if (field.includes('Sha') || field === 'mediaKey') {
      return `PRESENTE (${buffer.length}b base64 ${buffer.toString('base64').slice(0, 32)}...)`;
    }
    return `PRESENTE (${buffer.length} bytes)`;
  }

  if (Array.isArray(value)) return value.length > 0 ? `PRESENTE (${value.length} items)` : 'AUSENTE';
  if (typeof value === 'number' || typeof value === 'boolean') return `PRESENTE: ${String(value)}`;
  if (typeof value === 'object') {
    if (typeof value.low === 'number' && typeof value.high === 'number') {
      return `PRESENTE: ${formatVarintValue(value)}`;
    }
    const keys = Object.keys(value);
    return keys.length > 0 ? `PRESENTE (objeto: ${keys.join(', ')})` : 'AUSENTE';
  }
  return `PRESENTE: ${String(value).slice(0, 100)}`;
}

const MEDIA_MATRIX_FIELDS = [
  // Entregable principal exigido
  'url',
  'directPath',
  'mediaKey',
  'fileSha256',
  'fileEncSha256',
  'mimetype',
  'fileLength',
  'viewOnce',
  'caption',
  // Campos adicionales de diagnóstico (también PRESENTE/AUSENTE)
  'mediaKeyTimestamp',
  'mediaKeyDomain',
  'seconds',
  'ptt',
  'isAnimated',
  'isAvatar',
  'isAiSticker',
  'isLottie',
  'jpegThumbnail',
  'pngThumbnail',
  'firstFrameLength',
  'firstFrameSidecar',
  'waveform',
  'streamingSidecar',
  'thumbnailDirectPath',
  'thumbnailSha256',
  'thumbnailEncSha256',
];

async function probeMediaHttp(url: string | null, timeoutMs = 12000): Promise<{ status: number | null; cause: string; durationMs: number }> {
  if (!url) return { status: null, cause: 'sin url ni directPath descargable', durationMs: 0 };

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, { method: 'HEAD', signal: controller.signal });
    return {
      status: response.status,
      cause: `HEAD ${response.status} ${response.statusText || ''}`.trim(),
      durationMs: Date.now() - startedAt,
    };
  } catch (err: any) {
    return { status: extractHttpStatus(err), cause: describeError(err), durationMs: Date.now() - startedAt };
  } finally {
    clearTimeout(timer);
  }
}

export async function buildDeepReport(ctx: CommandContext, msg: any, ctxInfo: any): Promise<string> {
  const lines: string[] = [];
  const stanzaId = ctxInfo?.stanzaId || ctxInfo?.quotedMessage?.key?.id || null;
  const quoted = ctxInfo?.quotedMessage || null;

  const target = quoted || msg?.message || msg;
  const source = quoted ? 'contextInfo.quotedMessage (puede ser el placeholder de WhatsApp)' : 'mensaje propio / sin cita';

  const allNodes = collectMediaNodes(target);
  const quotedNodes = quoted && quoted !== target ? collectMediaNodes(quoted) : [];
  const candidates = deepFindMediaCandidates(target);
  const quotedCandidates = quoted && quoted !== target ? deepFindMediaCandidates(quoted) : [];
  const chosen = candidates[0] || null;
  const chosenPayload = chosen?.payload || allNodes[0]?.payload || null;
  const chosenType = chosen?.type || allNodes[0]?.type || 'document';
  const selectionReason = chosen
    ? (chosen.underQuoted
        ? 'primer candidato disponible; TODOS los candidatos están bajo contextInfo/quotedMessage'
        : 'primer candidato fuera de contextInfo/quotedMessage (los del citado quedan después)')
    : (allNodes.length > 0
        ? 'no hay candidatos con llaves ni metadatos completos; se usa el primer nodo media detectado'
        : 'sin candidatos ni nodos media');
  const wrapperChain = collectWrapperChain(target);
  const wrapperHits = findWrapperKeysDeep(target);
  const quotedWrapperChain = quoted && quoted !== target ? collectWrapperChain(quoted) : [];
  const quotedWrapperHits = quoted && quoted !== target ? findWrapperKeysDeep(quoted) : [];
  const targetWrapperKey = wrapperChain.find((step) => step.wrapperKey)?.wrapperKey || '(ninguna)';
  const quotedWrapperKey = quotedWrapperChain.find((step) => step.wrapperKey)?.wrapperKey || '(ninguna)';

  const hasAnyMediaKey =
    hasFieldAnywhere(target, 'mediaKey') ||
    (quoted && quoted !== target ? hasFieldAnywhere(quoted, 'mediaKey') : false) ||
    (msg ? hasFieldAnywhere(msg, 'mediaKey') : false);
  const hasAnyDirectPath =
    hasFieldAnywhere(target, 'directPath') ||
    (quoted && quoted !== target ? hasFieldAnywhere(quoted, 'directPath') : false) ||
    (msg ? hasFieldAnywhere(msg, 'directPath') : false);

  lines.push('════════════════════════════════════════════════════════════');
  lines.push(' VIVO DEEP • INSPECCIÓN FORENSE DE MENSAJE VER-UNA-VEZ');
  lines.push('════════════════════════════════════════════════════════════');
  lines.push(`Generado:        ${new Date().toISOString()}`);
  lines.push(`Bot:             ${ctx.botId}`);
  lines.push(`Chat:            ${ctx.chatJid}`);
  lines.push(`Remitente:       ${ctx.senderJid}`);
  lines.push(`Prefijo:         ${ctx.prefix || '(n/d)'}`);
  lines.push(`Stanza citado:   ${stanzaId || '(no detectado)'}`);
  lines.push(`Fuente objetivo: ${source}`);
  lines.push(`Wrapper key obj: ${targetWrapperKey}`);
  if (quoted && quoted !== target) lines.push(`Wrapper key cit: ${quotedWrapperKey}`);
  lines.push(`Key isViewOnce:  ${msg?.key?.isViewOnce ? 'SÍ' : 'NO'} | stubType: ${msg?.messageStubType ?? '(n/d)'}`);
  if (Array.isArray(msg?.messageStubParameters) && msg.messageStubParameters.length > 0) {
    lines.push(`Stub params:     ${JSON.stringify(msg.messageStubParameters)}`);
  }
  lines.push(`Global keys:     mediaKey=${hasAnyMediaKey ? 'SÍ' : 'NO'} | directPath=${hasAnyDirectPath ? 'SÍ' : 'NO'} (en todos los niveles)`);
  if (!hasAnyMediaKey && !hasAnyDirectPath) {
    lines.push('ALERTA KEYS:     No se encontró mediaKey ni directPath en ningún nivel; revisar volcado completo de _unknown en sección 6.');
  }

  lines.push(`QuotedMessage:   ${quoted ? `SÍ (keys: ${Object.keys(quoted).join(', ')})` : 'NO'}`);
  lines.push(`Objetivo keys:   ${target && typeof target === 'object' ? Object.keys(target).join(', ') : '(no es objeto)'}`);

  lines.push('');
  lines.push('── 1. TRAZA DE WRAPPERS ─────────────────────────────────────');
  const printWrapperChain = (chain: WrapperStep[], label: string) => {
    lines.push(`[${label}]`);
    if (chain.length === 0) {
      lines.push('  (sin cadena de wrappers)');
      return;
    }
    for (const step of chain) {
      lines.push(`  [paso ${step.depth}] ${step.path}`);
      lines.push(`    keys: ${step.keys.join(', ') || '(vacío)'}`);
      lines.push(`    tipo (m.type): ${step.rawType} | contenido: ${step.contentType}`);
      lines.push(`    nodo hijo: ${step.hasChild ? `SÍ → \`${step.wrapperKey}\`.message` : 'NO (nivel final)'}`);
      if (step.wrapperKey) {
        lines.push(`    wrapper exacto: \`${step.wrapperKey}\`${step.tagId !== null ? ` (Message tag ${step.tagId})` : ''}`);
      } else {
        lines.push('    wrapper exacto: (ninguno; el contenido final está en este nivel)');
      }
    }
  };
  printWrapperChain(wrapperChain, 'objetivo');
  if (quotedWrapperChain.length > 0) printWrapperChain(quotedWrapperChain, 'citado/placeholder');

  const printWrapperHits = (hits: WrapperHit[], label: string) => {
    if (hits.length === 0) return;
    lines.push(`  Claves tipo wrapper detectadas (${label}):`);
    for (const hit of hits) {
      lines.push(`  - \`${hit.key}\` en ${hit.path}${hit.tagId !== null ? ` (tag ${hit.tagId}${hit.tagContext ? ` / ${hit.tagContext}` : ''})` : ''} | .message=${hit.hasMessage ? 'SÍ' : 'NO'}`);
    }
  };
  printWrapperHits(wrapperHits, 'objetivo');
  printWrapperHits(quotedWrapperHits, 'citado/placeholder');

  lines.push('');
  lines.push('── 2. NODOS MEDIA DETECTADOS ────────────────────────────────');
  if (allNodes.length === 0) {
    lines.push('NO HAY NODO MEDIA en el objetivo. Se listan igualmente los wrappers de la sección 1.');
  } else {
    allNodes.forEach((node, index) => {
      lines.push(`[${index}] ${node.kind.toUpperCase()} path=${node.path} bajoQuoted=${node.underQuoted ? 'SÍ' : 'NO'}`);
      lines.push(`    mediaKey=${node.payload?.mediaKey ? 'PRESENTE' : 'AUSENTE'} directPath=${node.payload?.directPath ? 'PRESENTE' : 'AUSENTE'} url=${node.payload?.url ? 'PRESENTE' : 'AUSENTE'} mimetype=${node.payload?.mimetype || '(n/d)'}`);
    });
  }
  if (quotedNodes.length > 0) {
    lines.push('[nodos en citado/placeholder]');
    quotedNodes.forEach((node, index) => {
      lines.push(`[q${index}] ${node.kind.toUpperCase()} path=${node.path} bajoQuoted=${node.underQuoted ? 'SÍ' : 'NO'}`);
      lines.push(`    mediaKey=${node.payload?.mediaKey ? 'PRESENTE' : 'AUSENTE'} directPath=${node.payload?.directPath ? 'PRESENTE' : 'AUSENTE'} url=${node.payload?.url ? 'PRESENTE' : 'AUSENTE'} mimetype=${node.payload?.mimetype || '(n/d)'}`);
    });
  }

  lines.push('');
  lines.push('── 3. MATRIZ DEL NODO MEDIA FINAL (PRESENTE/AUSENTE) ────────');
  if (!chosenPayload) {
    lines.push('Sin nodo media final: no hay campos que matrixar.');
  } else {
    lines.push(`Elegido: tipo=${chosenType} path=${chosen?.path || allNodes[0]?.path || '(n/d)'} bajoQuoted=${chosen?.underQuoted ? 'SÍ' : 'NO'}`);
    lines.push(`Motivo de elección: ${selectionReason}`);
    for (const field of MEDIA_MATRIX_FIELDS) {
      lines.push(`  ${field.padEnd(20)} ${formatPresence(field, chosenPayload[field])}`);
    }
    const unkCount = Array.isArray(chosenPayload._unknown) ? chosenPayload._unknown.length : 0;
    lines.push(`  ${'_unknown'.padEnd(20)} ${unkCount > 0 ? `PRESENTE (${unkCount} tags)` : 'AUSENTE'}`);
  }

  lines.push('');
  lines.push('── 4. CANDIDATOS deepFindMedia (fuera de quoted primero) ────');
  const printCandidates = (list: MediaCandidate[], label: string) => {
    if (list.length === 0) {
      lines.push(`[${label}] (sin candidatos multimedia)`);
      return;
    }
    list.forEach((candidate, index) => {
      const isChosen = label === 'objetivo' && candidate === chosen;
      const prefix = isChosen ? '[0] ELEGIDO' : `[${index}]`;
      lines.push(`${prefix} origen=${label} tipo=${candidate.type} path=${candidate.path} bajoQuoted=${candidate.underQuoted ? 'SÍ' : 'NO'}`);
      lines.push(`       mediaKey=${candidate.payload?.mediaKey ? 'PRESENTE' : 'AUSENTE'} directPath=${candidate.payload?.directPath ? 'PRESENTE' : 'AUSENTE'} url=${candidate.payload?.url ? 'PRESENTE' : 'AUSENTE'} mimetype=${candidate.payload?.mimetype || '(n/d)'}`);
    });
  };
  printCandidates(candidates, 'objetivo');
  if (quotedCandidates.length > 0) printCandidates(quotedCandidates, 'citado');
  if (candidates.length === 0 && quotedCandidates.length === 0) {
    lines.push('(sin candidatos en objetivo ni en citado)');
  }

  lines.push('');
  lines.push('── 5. INTENTOS DE DESCARGA ──────────────────────────────────');
  if (!chosenPayload) {
    lines.push('No se intentó descarga: no hay nodo media.');
  } else if (!chosenPayload.mediaKey && !chosenPayload.directPath && !chosenPayload.url) {
    lines.push('No se intentó descarga: el nodo elegido NO tiene mediaKey, directPath ni url.');
    lines.push('Se vuelca _unknown completo en la sección 6 para inspección manual.');
  } else {
    const chosenMsgKey = stanzaId ? { remoteJid: ctx.chatJid, id: stanzaId, participant: ctxInfo?.participant } : msg?.key;
    const download = await downloadMediaPayload(chosenPayload, chosenType, ctx.sock, chosenMsgKey);
    download.attempts.forEach((attempt, index) => {
      lines.push(`[${index + 1}] ${attempt.strategy}`);
      lines.push(`    ok=${attempt.ok ? 'SÍ' : 'NO'} HTTP=${attempt.httpStatus ?? 'n/d'} bytes=${attempt.bytes ?? 'n/d'} duración=${attempt.durationMs}ms`);
      lines.push(`    causa=${attempt.cause}`);
      lines.push(`    url=${attempt.url || '(n/d)'}`);
    });
    lines.push(`Buffer final: ${download.buffer ? `${download.buffer.length} bytes` : 'null (ningún intento produjo bytes)'}`);
    if (download.errors.length > 0) {
      lines.push(`Errores acumulados: ${download.errors.join(' | ')}`);
    }

    const probe = await probeMediaHttp(mediaUrlOf(chosenPayload));
    lines.push(`[HTTP] HEAD diagnóstico: status=${probe.status ?? 'n/d'} duración=${probe.durationMs}ms causa=${probe.cause}`);
  }

  lines.push('');
  lines.push('── 6. _unknown (HEX TAG POR TAG) ────────────────────────────');
  const unknownSeen = new WeakSet<object>();
  const unknownGroups: UnknownGroup[] = [
    ...collectUnknownGroups(target, 'target.message', [], unknownSeen),
    ...(quoted && quoted !== target ? collectUnknownGroups(quoted, 'quotedMessage', [], unknownSeen) : []),
    ...(msg && msg !== target && msg?.message !== target ? collectUnknownGroups(msg, 'rawMessage', [], unknownSeen) : []),
  ];
  if (unknownGroups.length === 0) {
    lines.push('(sin campos _unknown en objetivo, citado ni envoltorio)');
  } else {
    unknownGroups.forEach((group, groupIndex) => {
      lines.push(`[grupo ${groupIndex}] path=${group.path} contexto=${group.context} tags=${group.tags.length}`);
      group.tags.forEach((tag) => {
        lines.push(`  tag=${tag.tag}${tag.name ? ` (${tag.name})` : ''} wireType=${tag.wireType} length=${tag.length ?? 'n/d'}`);
        if (tag.varintValue !== null) lines.push(`    varint=${tag.varintValue}`);
        lines.push(`    hex=${tag.hex}`);
        if (tag.ascii.trim().length > 0) lines.push(`    ascii="${tag.ascii}"`);
        if (tag.nestedProto.length > 0) {
          lines.push('    nestedProto:');
          lines.push(...tag.nestedProto);
        }
      });
    });
  }

  lines.push('');
  lines.push('── 7. VOLCADO COMPLETO DEL OBJETIVO ─────────────────────────');
  lines.push(serializeRawBaileys(target));

  if (quoted && quoted !== target) {
    lines.push('');
    lines.push('── 8. VOLCADO COMPLETO DEL QUOTED (PLACEHOLDER) ─────────────');
    lines.push(serializeRawBaileys(quoted));
  }

  if (ctxInfo && quoted !== target) {
    const ctxMeta = { ...ctxInfo, quotedMessage: quoted ? '[ver sección 8]' : undefined };
    lines.push('');
    lines.push('── 9. CONTEXTINFO DEL MENSAJE CITANTE ───────────────────────');
    lines.push(serializeRawBaileys(ctxMeta));
  }

  return lines.join('\n');
}

const vivoCommand: Command = {
  name: 'vivo',
  aliases: [
    'desbaratar',
    'raw',
    'proto',
    'dump',
    'msgcode',
    'dsm',
  ],
  category: 'tools',
  description: 'Inspecciona y decodifica la estructura interna y tags Protobuf de cualquier mensaje de WhatsApp.',

  execute: async (ctx: CommandContext) => {
    const { sock, chatJid: from, rawMessage: msg, args } = ctx;

    try {
      const ctxInfo = extractContextInfoDeep(msg);
      const mode = (args[0] || '').toLowerCase().trim();

      // Extraer datos citados o directos
      const quoted = ctxInfo?.quotedMessage;
      let targetData: any;

      if (mode === 'full' || mode === 'raw' || mode === 'todo') {
        targetData = msg;
      } else if (mode === 'q' || mode === 'quote' || mode === 'quoted') {
        targetData = quoted || msg?.message || msg;
      } else if (quoted) {
        targetData = quoted;
      } else if (msg?.message) {
        targetData = msg.message;
      } else {
        targetData = msg;
      }

      if (mode === 'save' || mode === 'bajar') {
        return await executeVivoSave(ctx);
      }

      // ── SUBCOMANDO: INFORME FORENSE COMPLETO EN UN ÚNICO .TXT (#vivo deep) ──
      if (mode === 'deep' || mode === 'fondo' || mode === 'forense') {
        const report = await buildDeepReport(ctx, msg, ctxInfo);
        const rawId = String(ctxInfo?.stanzaId || msg?.key?.id || Date.now()).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'msg';
        const fileName = `vivo_deep_${rawId}.txt`;

        await sock.sendMessage(
          from,
          {
            document: Buffer.from(report, 'utf8'),
            mimetype: 'text/plain',
            fileName,
            caption: `🔎 *VIVO DEEP*\n📎 ${fileName}\n📄 ${report.length.toLocaleString()} caracteres`,
          },
          { quoted: msg }
        );
        return;
      }

      // ── SUBCOMANDO: EXTRAER AUDIO DE SOUND STICKER (#vivo audio) ──
      if (mode === 'audio' || mode === 'sound' || mode === 'extract' || mode === 'extraer') {
        const stanzaId = ctxInfo?.stanzaId || ctxInfo?.quotedMessage?.key?.id || null;
        let soundInfo = findSoundStickerInfo(targetData) || findSoundStickerInfo(msg);
        let audioBuf: Buffer | null = null;
        let audioMime = 'audio/ogg; codecs=opus';

        if (!soundInfo?.audio && stanzaId) {
          const quotedStkSha = targetData?.stickerMessage?.fileSha256 || quoted?.stickerMessage?.fileSha256 || null;
          const storedAudio = await getSoundStickerAudioFromStore(String(stanzaId), quotedStkSha, sock);
          if (storedAudio?.audioBuffer?.length) {
            audioBuf = storedAudio.audioBuffer;
          }
        }

        if (!audioBuf) {
          if (!soundInfo || !soundInfo.audio) {
            return await ctx.reply(
              Deco.header('VIVO • EXTRAER AUDIO') + '\n' +
              Deco.usageError(
                'No se detectó ningún sticker con audio en el mensaje citado. Cita un Sound Sticker para extraer su audio.',
                ['vivo audio'],
                ctx.prefix
              )
            );
          }

          const audioPayload = { ...soundInfo.audio };
          if (!audioPayload.url && typeof audioPayload.directPath === 'string') {
            audioPayload.url = `https://mmg.whatsapp.net${audioPayload.directPath}`;
          }
          if (audioPayload.mimetype) audioMime = audioPayload.mimetype;

          const dlAudio = await downloadMediaPayload(audioPayload, 'audio', sock, stanzaId ? { remoteJid: from, id: stanzaId } : undefined);
          if (dlAudio.buffer && dlAudio.buffer.length > 0) {
            audioBuf = dlAudio.buffer;
          } else if (stanzaId) {
            const storedFallback = await getSoundStickerAudioFromStore(String(stanzaId), soundInfo.sticker?.fileSha256, sock);
            if (storedFallback?.audioBuffer?.length) audioBuf = storedFallback.audioBuffer;
          }
        }

        if (!audioBuf || audioBuf.length === 0) {
          return await ctx.reply(
            Deco.header('VIVO • EXTRAER AUDIO') + '\n' +
            Deco.errorLine('No se pudo descargar la pista de audio del sticker desde los servidores de WhatsApp.')
          );
        }

        // Enviar audio extraído como PTT sincronizado
        await sock.sendMessage(
          from,
          {
            audio: audioBuf,
            mimetype: audioMime,
            ptt: true,
          },
          { quoted: msg }
        );
        return;
      }

      // ── SUBCOMANDO: DECODIFICACIÓN PROTOBUF WIRE LEVEL (#vivo proto / #vivo wire / #vivo bytes) ──
      if (mode === 'proto' || mode === 'wire' || mode === 'bytes' || mode === 'bin') {
        let wireBuf: Buffer | null = null;
        let encodeNote = '';
        const candidate = targetData?.message || targetData;
        const unknownGroups = collectUnknownGroups(candidate, 'target');

        // Punto 1: si ya es proto.Message, codificar directo (sin fromObject = sin pérdida de campos)
        try {
          if (isProtoMessageInstance(candidate)) {
            const encoded = proto.Message.encode(candidate).finish();
            wireBuf = encoded ? Buffer.from(encoded) : Buffer.alloc(0);
            encodeNote = wireBuf.length > 0
              ? 'Codificación directa de proto.Message (sin fromObject, sin pérdida de campos).'
              : 'proto.Message.encode devolvió 0 bytes.';
          } else {
            const protoMsg = proto.Message.fromObject(candidate);
            const encoded = proto.Message.encode(protoMsg).finish();
            wireBuf = encoded ? Buffer.from(encoded) : Buffer.alloc(0);
            encodeNote = wireBuf.length > 0
              ? 'Aviso: el objetivo no era instancia de proto.Message; se usó proto.Message.fromObject(...). Los campos no mapeados por Baileys (incluido _unknown) se pierden en la re-codificación.'
              : 'proto.Message.fromObject(...) + encode devolvió 0 bytes.';
          }
        } catch (err: any) {
          encodeNote = `Error al codificar Protobuf: ${err?.message || err}`;
        }

        if ((!wireBuf || wireBuf.length === 0) && unknownGroups.length === 0) {
          return await ctx.reply(
            Deco.header('VIVO • PROTOBUF') + '\n' +
            Deco.errorLine('No se pudo convertir el mensaje en un buffer Protobuf binario para decodificar.') + '\n' +
            Deco.quote(encodeNote || 'Sin detalle de codificación.')
          );
        }

        const treeLines = wireBuf && wireBuf.length > 0 ? decodeRawProtobufTree(wireBuf, '', 'root') : [];
        if (unknownGroups.length > 0) {
          treeLines.push('');
          treeLines.push('── _unknown capturados durante el decode (no re-serializados por WAProto.encode) ──');
          for (const group of unknownGroups) {
            treeLines.push(`[${group.path} | contexto=${group.context}]`);
            for (const tag of group.tags) {
              treeLines.push(`├─ Tag ${tag.tag}${tag.name ? ` (${tag.name})` : ''} [wireType=${tag.wireType}, len=${tag.length ?? 'n/d'}]`);
              if (tag.varintValue !== null) treeLines.push(`│  varint: ${tag.varintValue}`);
              treeLines.push(`│  hex: 0x${tag.hex}`);
              if (tag.ascii.trim().length > 0) treeLines.push(`│  ascii: "${tag.ascii}"`);
              if (tag.nestedProto.length > 0) {
                treeLines.push('│  nestedProto:');
                treeLines.push(...tag.nestedProto);
              }
            }
          }
        }
        const treeText = treeLines.join('\n');

        let replyText = Deco.header('VIVO • DECODIFICADOR PROTOBUF') + '\n';
        replyText += Deco.item(`Longitud binaria: *${(wireBuf?.length || 0).toLocaleString()} bytes*`) + '\n';
        replyText += Deco.item(`Tags analizados: *${treeLines.length} líneas*`) + '\n';
        if (encodeNote) replyText += Deco.quote(encodeNote) + '\n';
        replyText += '\n';

        if (treeText.length <= 3200) {
          replyText += '```\n' + treeText + '\n```';
          return await sock.sendMessage(from, { text: replyText }, { quoted: msg });
        } else {
          replyText += '```\n' + treeText.slice(0, 2800) + '\n\n... [Truncado. Ver archivo adjunto]\n```';
          await sock.sendMessage(from, { text: replyText }, { quoted: msg });
          return await sock.sendMessage(
            from,
            {
              document: Buffer.from(treeText, 'utf8'),
              mimetype: 'text/plain',
              fileName: 'protobuf_wire_tree.txt',
            },
            { quoted: msg }
          );
        }
      }

      // ── MODO POR DEFECTO: ANÁLISIS INTELIGENTE + JSON ──
      const soundInfo = findSoundStickerInfo(targetData) || findSoundStickerInfo(msg);
      let specialHeader = '';

      if (soundInfo) {
        const stk = soundInfo.sticker;
        const aud = soundInfo.audio;
        const stkKb = stk?.fileLength ? (Number(stk.fileLength) / 1024).toFixed(2) : 'Desc.';
        const audKb = aud?.fileLength ? (Number(aud.fileLength) / 1024).toFixed(2) : 'Desc.';
        const durSec = aud?.seconds ? Number(aud.seconds).toFixed(1) : 'Desc.';

        specialHeader += Deco.header('VIVO • SOUND STICKER DETECTADO') + '\n';
        specialHeader += Deco.item(`🎵 *WhatsApp Native Sound Sticker*`) + '\n';
        specialHeader += Deco.item(`📦 *Ubicación:* \`${soundInfo.path}\``) + '\n';
        specialHeader += `\n> 🖼️ *Sticker WebP:*\n`;
        specialHeader += `> ☐ *Mime:* ${stk.mimetype || 'image/webp'}\n`;
        specialHeader += `> ☐ *Animado:* ${stk.isAnimated ? 'Sí' : 'No'}\n`;
        if (stk.firstFrameLength) specialHeader += `> ☐ *Primer Frame:* ${Number(stk.firstFrameLength).toLocaleString()} bytes\n`;
        specialHeader += `> ☐ *Peso:* ${stkKb} KB\n`;
        if (stk.directPath) specialHeader += `> ☐ *DirectPath:* \`${stk.directPath.slice(0, 35)}...\`\n`;

        specialHeader += `\n> 🔊 *Audio Opus Integrado (Tag 26):*\n`;
        specialHeader += `> ☐ *Mime:* ${aud.mimetype || 'audio/ogg; codecs=opus'}\n`;
        specialHeader += `> ☐ *Duración:* ${durSec} seg\n`;
        specialHeader += `> ☐ *Peso Audio:* ${audKb} KB\n`;
        if (aud.directPath) specialHeader += `> ☐ *DirectPath:* \`${aud.directPath.slice(0, 35)}...\`\n`;

        specialHeader += `\n> 💡 *Comandos disponibles:*\n`;
        specialHeader += `> ☐ \`${ctx.prefix}vivo audio\` ➔ Extrae y reproduce el audio oculto\n`;
        specialHeader += `> ☐ \`${ctx.prefix}vivo proto\` ➔ Inspecciona el árbol binario de Protobuf\n\n`;
      } else if (targetData?._unknown && Array.isArray(targetData._unknown) && targetData._unknown.length > 0) {
        specialHeader += Deco.header('VIVO • TAGS PROTOBUF DESCONOCIDOS') + '\n';
        specialHeader += Deco.item(`⚠️ *Tags Protobuf no mapeados oficialmente por Baileys:*`) + '\n';
        for (const unk of targetData._unknown) {
          specialHeader += `> ☐ *Tag:* ${unk.tag} (WireType ${unk.wireType}) ${unk.length ? `- ${unk.length} bytes` : ''}\n`;
        }
        specialHeader += `\n> 💡 *Usa* \`${ctx.prefix}vivo proto\` *para inspeccionar la estructura completa.*\n\n`;
      }

      const jsonStr = serializeRawBaileys(targetData);
      const MAX_INLINE_LENGTH = 3800 - specialHeader.length;

      if (jsonStr.length <= MAX_INLINE_LENGTH) {
        await sock.sendMessage(
          from,
          { text: specialHeader + '```json\n' + jsonStr + '\n```' },
          { quoted: msg }
        );
      } else {
        const preview = jsonStr.slice(0, Math.max(1500, MAX_INLINE_LENGTH - 300)) + '\n\n... [Truncado por límite de WhatsApp. Ver archivo JSON adjunto]';
        await sock.sendMessage(
          from,
          { text: specialHeader + '```json\n' + preview + '\n```' },
          { quoted: msg }
        );
        await sock.sendMessage(
          from,
          {
            document: Buffer.from(jsonStr, 'utf8'),
            mimetype: 'application/json',
            fileName: 'mensaje_vivo.json',
          },
          { quoted: msg }
        );
      }
    } catch (err: any) {
      console.error('[Vivo Error]', err);
      await sock.sendMessage(
        from,
        { text: '```json\n{\n  "error": ' + JSON.stringify(err?.message || String(err)) + '\n}\n```' },
        { quoted: msg }
      ).catch((sendErr: any) => {
        console.error('[Vivo Error Reply Failed]', sendErr?.message || sendErr);
      });
    }
  },
};

export default vivoCommand;
