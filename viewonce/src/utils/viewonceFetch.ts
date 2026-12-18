// Descarga de view-once tolerante al bug de WhatsApp (#2930):
// el mediaKey puede venir vacío y a veces viene mediaKey SIN url ni directPath.
// En ese caso hay que pedirle reupload al teléfono vinculado antes de descargar.

import { downloadContentFromMessage, downloadMediaMessage } from "@whiskeysockets/baileys";
import type { WAMessage, WASocket } from "@whiskeysockets/baileys";

export const hasCred = (value: unknown): boolean => {
  if (typeof value === "string") return value.trim().length > 0;
  if (Buffer.isBuffer(value) || value instanceof Uint8Array) return value.byteLength > 0;
  return Boolean(value);
};

export const isDownloadable = (media: any): boolean =>
  Boolean(hasCred(media?.url) || hasCred(media?.directPath));

/** Pide al teléfono una copia nueva del medio (reupload) y devuelve el mensaje actualizado. */
export async function requestReupload(
  conn: WASocket,
  source: WAMessage,
  media: any,
): Promise<WAMessage> {
  if (!hasCred(media?.mediaKey)) {
    throw new Error(
      "El view-once no tiene mediaKey (view_once_unavailable). Abrilo en el teléfono vinculado y reintentá con vv."
    );
  }
  if (typeof conn?.updateMediaMessage !== "function") {
    throw new Error("Baileys no soporta updateMediaMessage; no se puede pedir el reupload.");
  }
  const updated = await conn.updateMediaMessage(source);
  return (updated as WAMessage) ?? source;
}

/**
 * Descarga el medio reintentando con reupload ante 403/404/410.
 * `media` debe ser el nodo interno (imageMessage/videoMessage/...).
 */
export async function downloadResilient(
  conn: WASocket,
  source: WAMessage,
  media: any,
  type: string,
): Promise<Buffer> {
  let current = source;
  let node = media;

  if (!isDownloadable(node)) {
    current = await requestReupload(conn, current, node);
    node = refreshNode(current, type) ?? node;
    if (!isDownloadable(node)) {
      throw new Error("WhatsApp no devolvió un enlace para el medio. Abrí el mensaje en el teléfono vinculado.");
    }
  }

  const run = async (): Promise<Buffer> => {
    try {
      const stream = await downloadContentFromMessage(
        node,
        type.replace("Message", "") as "image" | "video" | "audio" | "document" | "sticker",
      );
      const chunks: Buffer[] = [];
      for await (const chunk of stream) chunks.push(chunk as Buffer);
      const buffer = Buffer.concat(chunks);
      if (buffer.length) return buffer;
      throw new Error("El stream de Baileys no devolvió datos.");
    } catch (streamError) {
      // Segunda ruta: descarga desde el WAMessage completo (usa getMessage/reupload interno).
      const buffer = await downloadMediaMessage(current, "buffer", {}, {
        logger: (conn as any)?.logger ?? { info() {} },
        reuploadRequest: (conn as any)?.updateMediaMessage?.bind(conn),
      });
      const result = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || []);
      if (result.length) return result;
      throw new Error(`Fallaron las dos rutas de descarga: ${(streamError as Error)?.message}`);
    }
  };

  try {
    return await run();
  } catch (error) {
    const status = (error as any)?.output?.statusCode ?? (error as any)?.status;
    if (![403, 404, 410].includes(status)) throw error;
    current = await requestReupload(conn, current, node);
    node = refreshNode(current, type) ?? node;
    return run();
  }
}

/** Saca el nodo del tipo pedido desde un WAMessage ya normalizado/actualizado. */
export function refreshNode(message: WAMessage | undefined, type: string): any | null {
  const content: any = (message as any)?.message;
  if (!content) return null;
  const inner =
    content.viewOnceMessageV2?.message ??
    content.viewOnceMessage?.message ??
    content.viewOnceMessageV2Extension?.message ??
    content.ephemeralMessage?.message ??
    content;
  return inner?.[type] ?? null;
}
