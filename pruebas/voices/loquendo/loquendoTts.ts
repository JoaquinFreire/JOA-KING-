import fs from 'fs';
import fsp from 'fs/promises';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { randomUUID } from 'crypto';

const LOQUENDO_BIN = process.env.LOQUENDO_BIN || path.join(process.cwd(), 'data', 'loquendo', 'bin', 'loquendo-tts');
const LOQUENDO_DATA = process.env.LOQUENDO_DATA || path.join(process.cwd(), 'data', 'loquendo', 'LTTS7', 'data');
export const DEFAULT_LOQUENDO_VOICE = process.env.LOQUENDO_VOICE || 'Jorge';
export const MAX_LOQUENDO_CHARS = 300;

export interface LoquendoWordTiming {
    text: string;
    startMs: number;
    endMs: number;
}

export interface LoquendoSynthesisResult {
    wavBuffer: Buffer;
    voice: string;
    durationMs: number;
    words: LoquendoWordTiming[];
}

export function isLoquendoAvailable(): boolean {
    return fs.existsSync(LOQUENDO_BIN) && fs.existsSync(LOQUENDO_DATA);
}

/**
 * Limpia emojis, formato markdown y espacios extra para síntesis limpia con Loquendo 7.
 */
export function cleanLoquendoText(input: string): string {
    return String(input || '')
        .replace(/[*_~`]/g, '')
        .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{200D}]/gu, '')
        .replace(/[\r\n]+/g, ', ')
        .replace(/\s+/g, ' ')
        .trim();
}

function runLoquendoProcess(args: string[], stdinText: string, timeoutMs = 15000): Promise<string> {
    return new Promise((resolve, reject) => {
        const child = spawn(LOQUENDO_BIN, args, {
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
        });

        let stdout = '';
        let stderr = '';
        let settled = false;

        const timer = setTimeout(() => {
            if (!settled) {
                settled = true;
                try { child.kill('SIGKILL'); } catch {}
                reject(new Error('Tiempo de espera agotado sintetizando voz Loquendo.'));
            }
        }, timeoutMs);

        child.stdout.on('data', (chunk) => {
            stdout += chunk.toString('utf8');
        });
        child.stderr.on('data', (chunk) => {
            stderr += chunk.toString('utf8');
        });
        child.on('error', (err) => {
            if (!settled) {
                settled = true;
                clearTimeout(timer);
                reject(err);
            }
        });
        child.on('close', (code) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (code !== 0) {
                reject(new Error(stderr.trim() || `loquendo-tts salió con código ${code}`));
                return;
            }
            resolve(stdout.trim());
        });

        child.stdin.on('error', () => {});
        child.stdin.end(stdinText, 'utf8');
    });
}

/**
 * Sintetiza audio WAV PCM (32 kHz) con el motor nativo clean-room de Loquendo 7
 * junto con los tiempos por palabra en milisegundos.
 */
export async function synthesizeLoquendoWav(
    text: string,
    options: { voice?: string; smooth?: boolean } = {}
): Promise<LoquendoSynthesisResult> {
    if (!isLoquendoAvailable()) {
        throw new Error('El motor local de voz Loquendo no está instalado en data/loquendo.');
    }

    const spokenText = cleanLoquendoText(text);
    if (!spokenText) {
        throw new Error('No hay texto legible para sintetizar la voz.');
    }
    if (spokenText.length > MAX_LOQUENDO_CHARS) {
        throw new Error(`El texto es muy largo para audio en sticker (máximo ${MAX_LOQUENDO_CHARS} caracteres).`);
    }

    const voice = (options.voice || DEFAULT_LOQUENDO_VOICE).trim() || DEFAULT_LOQUENDO_VOICE;
    const tmpDir = path.join(os.tmpdir(), `loq-${Date.now()}-${randomUUID()}`);
    const outWav = path.join(tmpDir, 'speech.wav');

    await fsp.mkdir(tmpDir, { recursive: true });
    try {
        const args = [
            'say',
            '--data', LOQUENDO_DATA,
            '--voice', voice,
            '--out', outWav,
            options.smooth ? '--smooth' : '--original',
            '--stdin',
        ];
        const rawStdout = await runLoquendoProcess(args, spokenText);
        const parsed = JSON.parse(rawStdout);
        if (!parsed?.ok) {
            throw new Error('loquendo-tts devolvió una respuesta inválida.');
        }

        const wavBuffer = await fsp.readFile(outWav);
        const words: LoquendoWordTiming[] = Array.isArray(parsed.words)
            ? parsed.words.map((w: any) => ({
                text: String(w?.text || ''),
                startMs: Number(w?.startMs || 0),
                endMs: Number(w?.endMs || 0),
            }))
            : [];

        return {
            wavBuffer,
            voice: String(parsed.voice || voice),
            durationMs: Math.max(100, Number(parsed.durationMs || 0)),
            words,
        };
    } finally {
        await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    }
}
