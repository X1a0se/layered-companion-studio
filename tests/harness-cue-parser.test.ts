import { describe, expect, it } from 'vitest';
import {
  buildCompanionStageProtocol,
  parseAvatarReply,
  StreamingSentenceSplitter,
  stripStreamingCues,
} from '../src/server/harness/cue-parser';

describe('parseAvatarReply', () => {
  it('parses <las-cues> tag and strips it from dialogue text', () => {
    const raw = `（七彩水晶翅膀扑扇着凑近）哥哥你来啦！\n<las-cues>[{"t":0,"expression":"shy","motion":"tilt","sweat":"small"},{"t":2.1,"expression":"smile","motion":"flutter","sweat":"off"}]</las-cues>`;
    const parsed = parseAvatarReply(raw);
    expect(parsed.replyText).toBe('（七彩水晶翅膀扑扇着凑近）哥哥你来啦！');
    expect(parsed.cues).toHaveLength(2);
    expect(parsed.cues[0]).toEqual({ t: 0, expression: 'shy', motion: 'tilt', sweat: 'small' });
    expect(parsed.cues[1]).toEqual({ t: 2.1, expression: 'smile', motion: 'flutter', sweat: 'off' });
  });

  it('filters out invalid expressions and motions while preserving valid ones', () => {
    const raw = `你好呀！<las-cues>[{"t":0,"expression":"made_up_expr","motion":"flutter","sweat":"invalid"}]</las-cues>`;
    const parsed = parseAvatarReply(raw);
    expect(parsed.replyText).toBe('你好呀！');
    expect(parsed.cues).toEqual([{ t: 0, motion: 'flutter' }]);
  });

  it('parses pure JSON reply payload', () => {
    const raw = '```json\n{"reply":"（微微一笑）早安！","cues":[{"t":0,"expression":"smile","motion":"nod"}]}\n```';
    const parsed = parseAvatarReply(raw);
    expect(parsed.replyText).toBe('（微微一笑）早安！');
    expect(parsed.cues).toEqual([{ t: 0, expression: 'smile', motion: 'nod' }]);
  });

  it('falls back gracefully on plain text replies', () => {
    const parsed = parseAvatarReply('（眨眨眼）今天过得怎么样？');
    expect(parsed.replyText).toBe('（眨眨眼）今天过得怎么样？');
    expect(parsed.cues.length).toBeGreaterThan(0);
    expect(parsed.cues[0].expression).toBe('smile');
  });
});

describe('stripStreamingCues', () => {
  it('hides complete, unclosed, and partial <las-cues> prefixes while streaming', () => {
    expect(stripStreamingCues('（歪头）你好呀！')).toBe('（歪头）你好呀！');
    expect(stripStreamingCues('（歪头）你好呀！<')).toBe('（歪头）你好呀！');
    expect(stripStreamingCues('（歪头）你好呀！<las-')).toBe('（歪头）你好呀！');
    expect(stripStreamingCues('（歪头）你好呀！\n<las-cues>[{"t":0')).toBe('（歪头）你好呀！');
    expect(stripStreamingCues('（歪头）你好呀！\n<las-cues>[{"t":0,"expression":"smile"}]</las-cues>')).toBe('（歪头）你好呀！');
    expect(stripStreamingCues('[expr:shy,motion:tilt] （歪头）你好呀！[expr:smi')).toBe('（歪头）你好呀！');
    expect(stripStreamingCues('[ex')).toBe('');
  });
});

describe('Phase 3: inline cue tags & StreamingSentenceSplitter', () => {
  it('upgrades buildCompanionStageProtocol to sentence-leading inline tag format', () => {
    const proto = buildCompanionStageProtocol('芙兰朵露');
    expect(proto).toContain('[expr:shy,motion:tilt,sweat:small]');
  });

  it('parses inline sentence-leading cue tags while keeping <las-cues> fallback', () => {
    const raw = '[expr:shy,motion:tilt,sweat:small] （轻轻歪头）哥哥你来啦！[expr:smile,motion:flutter] 今天想玩什么呢？';
    const parsed = parseAvatarReply(raw);
    expect(parsed.replyText).toBe('（轻轻歪头）哥哥你来啦！今天想玩什么呢？');
    expect(parsed.cues).toHaveLength(2);
    expect(parsed.cues[0]).toEqual({ t: 0, expression: 'shy', motion: 'tilt', sweat: 'small' });
    expect(parsed.cues[1]).toEqual({ t: 2, expression: 'smile', motion: 'flutter' });
  });

  it('buffers unclosed [ and （ while streaming and splits on sentence boundaries outside parentheses', () => {
    const splitter = new StreamingSentenceSplitter();
    const input = '[expr:shy,motion:tilt,sweat:small] （眨眨眼！凑近哥哥。）哥哥你来啦！[expr:smile,motion:flutter] 今天过得开心吗？';
    const emitted: ReturnType<StreamingSentenceSplitter['push']> = [];

    for (const ch of input) {
      const chunkOut = splitter.push(ch);
      emitted.push(...chunkOut);
      const preview = splitter.getSafeDisplayPreview();
      // Never flicker raw inline tags or unclosed brackets/parentheses
      expect(preview).not.toContain('[expr');
      expect(preview).not.toContain('[');
      // Unclosed `（` must be buffered until `）` closes
      const openCount = (preview.match(/（/g) ?? []).length;
      const closeCount = (preview.match(/）/g) ?? []).length;
      expect(openCount).toBe(closeCount);
    }
    emitted.push(...splitter.flush());

    expect(emitted).toHaveLength(2);
    expect(emitted[0]).toEqual({
      index: 0,
      displayText: '（眨眨眼！凑近哥哥。）哥哥你来啦！',
      spokenText: '哥哥你来啦！',
      cue: { t: 0, expression: 'shy', motion: 'tilt', sweat: 'small' },
    });
    expect(emitted[1]).toEqual({
      index: 1,
      displayText: '今天过得开心吗？',
      spokenText: '今天过得开心吗？',
      cue: { t: 0, expression: 'smile', motion: 'flutter' },
    });
  });

  it('ignores <las-cues> blocks and preserves normal brackets', () => {
    const splitter = new StreamingSentenceSplitter();
    const out = [
      ...splitter.push('这是 [测试] 句子！<las-cues>[{"t":0,"expression":"smile"}]</las-cues>'),
      ...splitter.flush(),
    ];
    expect(out).toHaveLength(1);
    expect(out[0].displayText).toBe('这是 [测试] 句子！');
    expect(out[0].spokenText).toBe('这是 [测试] 句子！');
  });
});
