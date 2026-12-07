import { dirname } from "path";
import { fileURLToPath } from "url";
import * as fs from "fs";
import * as path from "path";
import * as crypto from "crypto";
import * as os from "os";
import fluent_ffmpeg from "fluent-ffmpeg";
import { fileTypeFromBuffer } from "file-type";
import webp from "node-webpmux";
import fetch from "node-fetch";
const __dirname = dirname(fileURLToPath(import.meta.url));

const normalizeZoom = (value) => {
    const zoom = Number(value);
    return Number.isFinite(zoom) && zoom >= 20 && zoom <= 200 ? zoom / 100 : 1;
};

export const parseStickerFraming = (value = '') => {
    const text = String(value || '');
    const match = /(?:^|\s)\+\s*cuadro(?:\s*\+\s*(arriba|centro|abajo))?(?=\s|$)/i.exec(text);
    if (!match) return { text, framing: {} };
    return {
        text: `${text.slice(0, match.index)} ${text.slice(match.index + match[0].length)}`.replace(/\s+/g, ' ').trim(),
        framing: { square: true, cropPosition: String(match[1] || 'centro').toLowerCase() },
    };
};

const makeStickerFilter = (zoom, canvasSize = 512, fps = 15, normalizeTimestamps = false, extra = {}) => {
    const factor = normalizeZoom(zoom);
    const cropSquare = extra.square
        ? `crop=w='min(iw,ih)':h='min(iw,ih)':x=(iw-ow)/2:y=${extra.cropPosition === 'arriba' ? '0' : extra.cropPosition === 'abajo' ? 'ih-oh' : '(ih-oh)/2'}`
        : '';
    const fit = [
        ...(cropSquare ? [cropSquare] : []),
        `scale=${canvasSize}:${canvasSize}:force_original_aspect_ratio=decrease`,
        `scale=iw*${factor}:ih*${factor}`,
        `crop=w='min(iw,${canvasSize})':h='min(ih,${canvasSize})':x=(iw-ow)/2:y=(ih-oh)/2`,
        `pad=${canvasSize}:${canvasSize}:(ow-iw)/2:(oh-ih)/2:color=black@0`,
        "setsar=1",
        `fps=${fps}`,
    ].join(",");
    const timedFit = normalizeTimestamps ? `setpts=PTS-STARTPTS,${fit}` : fit;
    return `${timedFit},split[a][b];[a]palettegen=reserve_transparent=on:transparency_color=ffffff[p];[b][p]paletteuse`;
};
export { makeStickerFilter };

async function fetchStickerInput(img, url) {
    if (!url) return img;
    const res = await fetch(url);
    if (res.status !== 200) throw new Error(await res.text());
    return res.buffer();
}

async function renderStickerWebp(img, extra = {}, { compress = false } = {}) {
    const type = (await fileTypeFromBuffer(img)) || { mime: "application/octet-stream", ext: "bin" };
    if (type.ext === "bin") throw new Error("Formato de imagen/video no reconocido para crear el sticker.");

    const tempDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "joaking-sticker-"));
    const inputPath = path.join(tempDir, `input.${type.ext}`);
    const outputPath = path.join(tempDir, "output.webp");
    const isVideo = /video|image\/gif/i.test(type.mime);

    try {
        await fs.promises.writeFile(inputPath, img);
        await new Promise((resolve, reject) => {
            const command = isVideo
                ? fluent_ffmpeg(inputPath).inputFormat(type.ext)
                : fluent_ffmpeg(inputPath);
            command
                .on("error", reject)
                .on("end", resolve)
                .addOutputOptions([
                    "-vcodec", "libwebp",
                    "-filter_complex", makeStickerFilter(extra.zoom, 512, Number(extra.fps) > 0 ? Number(extra.fps) : (compress ? 10 : 15), isVideo, extra),
                    ...(Number(extra.quality) > 0 ? ["-quality", String(Number(extra.quality))] : []),
                    ...(compress ? ["-compression_level", "6"] : []),
                    ...(isVideo ? ["-an", "-loop", "0", ...(Number(extra.duration) > 0 ? ["-t", String(extra.duration)] : [])] : []),
                ])
                .toFormat("webp")
                .save(outputPath);
        });

        return await fs.promises.readFile(outputPath);
    } finally {
        await fs.promises.rm(tempDir, { recursive: true, force: true }).catch((error) => {
            console.warn(`[STICKER] No se pudo limpiar el temporal ${tempDir}:`, error.message);
        });
    }
}

async function sticker6(img, url, packname, author, categories, extra = {}) {
    img = await fetchStickerInput(img, url);
    let resultSticker = await renderStickerWebp(img, extra);

    const maxSize = Number(extra.maxSize) > 0 ? Number(extra.maxSize) : 1000000;
    if (resultSticker.length > maxSize) {
        resultSticker = await sticker6_compress(img, null, extra);
    }
    if (resultSticker.length > maxSize && /video/i.test((await fileTypeFromBuffer(img))?.mime || "")) {
        for (const [fps, quality] of [[12, 45], [10, 38], [8, 32], [6, 25], [4, 20]]) {
            resultSticker = await renderStickerWebp(img, { ...extra, fps, quality }, { compress: true });
            if (resultSticker.length <= maxSize) break;
        }
    }
    return resultSticker;
}

async function sticker6_compress(img, url, extra = {}) {
    img = await fetchStickerInput(img, url);
    return renderStickerWebp(img, extra, { compress: true });
}

async function sticker5(
    img,
    url,
    packname,
    author,
    categories = [""],
    extra = {},
  ) {
    const { Sticker } = await import("wa-sticker-formatter");

    const buffer = await new Sticker(img ? img : url)
      .setPack(packname)
      .setAuthor(author)
      .setQuality(10)
      .toBuffer();
    return buffer;
  }

async function addExif(
    webpSticker,
    packname,
    author,
    categories = [""],
    extra = {}
) {
    const img = new webp.Image();
    const stickerPackId = crypto.randomBytes(32).toString("hex");
    const json = {
        "sticker-pack-id": stickerPackId,
        "sticker-pack-name": packname,
        "sticker-pack-publisher": author,
        emojis: categories,
        ...extra,
    };
    const exifAttr = Buffer.from([
        0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
        0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00,
    ]);
    const jsonBuffer = Buffer.from(JSON.stringify(json), "utf8");
    const exif = Buffer.concat([exifAttr, jsonBuffer]);
    exif.writeUIntLE(jsonBuffer.length, 14, 4);
    await img.load(webpSticker);
    img.exif = exif;
    return await img.save(null);
}

async function getStickerMetadata(m, conn) {
    const sender = m.sender || m.key?.participant || m.key?.senderPn || "";
    const user = global.db?.data?.users?.[sender] || {};
    let displayName = String(m.pushName || "").trim();
    if (!displayName && sender) {
        try {
            displayName = String(await conn.getName?.(sender) || "").trim();
        } catch (error) {
            console.warn(`[STICKER] No se pudo resolver el nombre de ${sender}:`, error?.message || error);
        }
    }
    displayName ||= sender.split("@")[0] || "Anónimo";
    const defaultPack = String(global.packsticker || "JOA-KING");
    const packname = user.text1 || (
        /Usuario:\s*[^\r\n]*/i.test(defaultPack)
            ? defaultPack.replace(/(Usuario:\s*)[^\r\n]*/i, (_match, prefix) => `${prefix}${displayName}`)
            : `${defaultPack}\nUsuario: ${displayName}`
    );
    const author = user.text2 || global.packsticker2 || global.dev || "JOA-KING";
    return { packname, author };
}

async function sticker(img, url, ...args) {
    let lastError;
    let stiker;
    for (const func of [
        global.support.ffmpeg && sticker6, sticker5
    ].filter((f) => f)) {
        try {
            console.log(`En sticker.js metodo en ejecucion: ${func.name}`);
            stiker = await func(img, url, ...args);
            if (stiker.includes("html")) continue;
            if (stiker.includes("WEBP")) {
                try {
                    return await addExif(stiker, ...args);
                } catch (e) {
                    console.error(e);
                    return stiker;
                }
            }
            throw stiker.toString();
        } catch (err) {
            lastError = err;
            continue;
        }
    }
    console.error(lastError);
    return lastError;
}

const support = {
    ffmpeg: true,
    ffprobe: true,
    ffmpegWebp: true,
    convert: true,
    magick: false,
    gm: false,
    find: false,
};

export { sticker, sticker6, addExif, getStickerMetadata, support };
