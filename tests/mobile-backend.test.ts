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
});
