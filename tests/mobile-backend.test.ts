import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import {
  BUNDLED_MODELS,
  MOBILE_OPENAI_PRESETS,
  MOBILE_PERSONA_TEMPLATES,
  MOBILE_VOICE_CATALOG,
  parseAvatarReply,
  stripNarration,
  stripStreamingCues,
} from '../src/mobile/default-data';
import { encodePcm16Wav } from '../src/mobile/edge-tts-client';
import { clearMobileSpeechQueue, enqueueMobileSpeech, handleMobileTalkRequest } from '../src/mobile/talk-memory-queue';
import { appendMobileWorldEvent, handleMobileBackendFetch } from '../src/mobile/local-backend';
import {
  computePartCropAndProfile,
  isValidPackedManifest,
  readPngDimensions,
  resolveCanvasDimensions,
} from '../src/mobile/model-zip-installer';
import type { PackedManifest } from '../src/server/pack-model';

describe('Mobile standalone backend & TTS utilities', () => {
  it('bundles flandre model, 5 persona templates, voices, and OpenAI presets', () => {
    expect(BUNDLED_MODELS).toContain('flandre');
    expect(MOBILE_PERSONA_TEMPLATES.length).toBeGreaterThanOrEqual(5);
    expect(MOBILE_VOICE_CATALOG.some(v => v.id === 'zh-CN-XiaoyiNeural')).toBe(true);
    expect(MOBILE_OPENAI_PRESETS.some(p => p.id === 'deepseek')).toBe(true);
    expect(MOBILE_OPENAI_PRESETS.some(p => p.id === 'gemini-native')).toBe(true);
    expect(MOBILE_OPENAI_PRESETS.some(p => p.id === 'anthropic-native')).toBe(true);
  });

  it('parses <las-cues> and strips parenthetical narration cleanly', () => {
    const raw = '（开心地扑扇着七彩水晶翅膀）哥哥你回来啦！\n<las-cues>[{"t":0,"expression":"smile","motion":"flutter"}]</las-cues>';
    const parsed = parseAvatarReply(raw);
    expect(parsed.replyText).toBe('（开心地扑扇着七彩水晶翅膀）哥哥你回来啦！');
    expect(parsed.cues).toEqual([{ t: 0, expression: 'smile', motion: 'flutter' }]);
    expect(stripNarration(parsed.replyText)).toBe('哥哥你回来啦！');
    expect(stripStreamingCues('你好<las-cues>[{"t":0')).toBe('你好');
  });

  it('encodes valid RIFF PCM16 WAV headers', () => {
    const wav = encodePcm16Wav(new Float32Array([0, 0.5, -0.5, 1, -1]), 24000);
    expect(wav.byteLength).toBe(44 + 10);
    expect(String.fromCharCode(wav[0], wav[1], wav[2], wav[3])).toBe('RIFF');
    expect(String.fromCharCode(wav[8], wav[9], wav[10], wav[11])).toBe('WAVE');
  });

  it('delivers speech items through in-memory talk queue lifecycle', async () => {
    clearMobileSpeechQueue('flandre');
    const emptyPoll = await handleMobileTalkRequest('flandre', 'poll', 'POST', { page: 'p1', sound: true }).json();
    expect(emptyPoll.item).toBeNull();

    const wavBytes = encodePcm16Wav(new Float32Array(160), 8000);
    const id = enqueueMobileSpeech({
      model: 'flandre',
      name: 'test-line',
      wavBytes,
      vowels: null,
      cuesPayload: { text: '哥哥你好！', speaker: '芙兰朵露', cues: [{ t: 0, expression: 'smile' }] },
    });

    const poll1 = await handleMobileTalkRequest('flandre', 'poll', 'POST', { page: 'p1', sound: true }).json();
    expect(poll1.item.id).toBe(id);
    expect(poll1.item.sound).toBe(true);

    const wavRes = handleMobileTalkRequest('flandre', 'file/' + id + '/wav', 'GET');
    expect(wavRes.status).toBe(200);
    expect((await wavRes.arrayBuffer()).byteLength).toBe(wavBytes.byteLength);

    const cuesRes = await handleMobileTalkRequest('flandre', 'file/' + id + '/cues', 'GET').json();
    expect(cuesRes.speaker).toBe('芙兰朵露');

    handleMobileTalkRequest('flandre', 'report', 'POST', { id, event: { type: 'finished' } });
    const poll2 = await handleMobileTalkRequest('flandre', 'poll', 'POST', { page: 'p1', sound: true }).json();
    expect(poll2.item).toBeNull();
  });

  it('parses inline [expr:...,motion:...] cues and strips partial inline tags while streaming', () => {
    const raw = '[expr:shy,motion:tilt,sweat:small] （歪头）哥哥你来啦！[expr:smile,motion:flutter] 一起玩吧！';
    const parsed = parseAvatarReply(raw);
    expect(parsed.replyText).toBe('（歪头）哥哥你来啦！一起玩吧！');
    expect(parsed.cues).toEqual([
      { t: 0, expression: 'shy', motion: 'tilt', sweat: 'small' },
      { t: 2, expression: 'smile', motion: 'flutter' },
    ]);
    expect(stripStreamingCues('哥哥好[expr:shy,mot')).toBe('哥哥好');
  });

  it('appends timestamped mobile world events and caps list at 20 entries', () => {
    let doc = '# 跨角色公共见闻（互相记忆）\n';
    for (let i = 1; i <= 25; i++) {
      const next = appendMobileWorldEvent(doc, '芙兰朵露', `事件 ${i}`, 20, new Date('2026-12-27T12:34:00.000Z'));
      expect(next).toBeTruthy();
      doc = next!;
    }
    const bullets = doc.split(/\r?\n/).filter(l => l.trim().startsWith('- '));
    expect(bullets).toHaveLength(20);
    expect(bullets[0]).toContain('[芙兰朵露] 事件 6');
    expect(bullets[19]).toContain('[芙兰朵露] 事件 25');
    expect(bullets[19]).toMatch(/^-\s*\[\d{2}-\d{2}\s+\d{2}:\d{2}\]\s*\[芙兰朵露\]\s*事件 25$/);
  });

  it('rejects legacy mobile manifests missing rect and validates PackedManifest format', () => {
    const buggyLegacy = {
      version: 1,
      canvas: {},
      base: 'source/base-1872.png',
      parts: {
        eyes: { file: 'build/eyes.png', box: [0, 0, 2496, 1872], size: [2496, 1872], mtime: 1 },
      },
    };
    expect(isValidPackedManifest(buggyLegacy)).toBe(false);

    const valid: PackedManifest = {
      model: 'flandre',
      canvas: { width: 2496, height: 1872 },
      base: 'source/base-1872.png',
      missing: [],
      parts: {
        eyes: {
          file: 'build/parts/eyes.png',
          rect: [1000, 600, 420, 120],
          profile: { x: [1000], top: [600], bottom: [719] },
          mtime: 1,
        },
      },
    };
    expect(isValidPackedManifest(valid)).toBe(true);
  });

  it('computes crop rect and alpha profile matching desktop pack-model.ts', () => {
    const flandreDir = join(process.cwd(), 'models', 'flandre');
    const eyesPngPath = join(flandreDir, 'parts', 'eyes.png');
    const manifestPath = join(flandreDir, 'build', 'manifest.json');
    const basePngPath = join(flandreDir, 'source', 'base-1872.png');
    const partsJsonPath = join(flandreDir, 'spec', 'parts.json');
    if (!existsSync(eyesPngPath) || !existsSync(manifestPath)) return;

    const desktopManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as PackedManifest;
    const spec = JSON.parse(readFileSync(partsJsonPath, 'utf8')) as {
      canvas?: { recommended?: [number, number]; source?: string };
    };

    // Base PNG header & canvas size resolution (even when parts.json lacks canvas.width/height)
    const baseBytes = new Uint8Array(readFileSync(basePngPath));
    expect(readPngDimensions(baseBytes)).toEqual(desktopManifest.canvas);
    expect(resolveCanvasDimensions(spec.canvas, baseBytes)).toEqual(desktopManifest.canvas);
    expect(resolveCanvasDimensions(spec.canvas)).toEqual(desktopManifest.canvas);

    // Pixel-exact crop rect and profile match against desktop pack-model output
    const im = PNG.sync.read(readFileSync(eyesPngPath));
    const result = computePartCropAndProfile(im.data, im.width, im.height);
    expect(result.rect).toEqual(desktopManifest.parts.eyes.rect);
    expect(result.profile).toEqual(desktopManifest.parts.eyes.profile);
  });

  it('returns real static models in /models/index.json and clear error on sample download failure', async () => {
    const fakeRawFetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/models/index.json')) {
        return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      throw new TypeError('Failed to fetch');
    }) as typeof window.fetch;

    const idxRes = await handleMobileBackendFetch(
      fakeRawFetch,
      new URL('https://localhost/models/index.json'),
      { method: 'GET' },
    );
    expect(idxRes?.status).toBe(200);
    expect(await idxRes?.json()).toEqual([]);

    const dlRes = await handleMobileBackendFetch(
      fakeRawFetch,
      new URL('https://localhost/__models/download-sample'),
      { method: 'POST', body: JSON.stringify({ acceptedLicense: true }) },
    );
    expect(dlRes?.status).toBe(502);
    const body = (await dlRes?.json()) as { error?: string };
    expect(body.error).toContain('无法直连 GitHub');
    expect(body.error).toContain('导入模型包');
  });
});
