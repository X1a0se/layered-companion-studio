import { describe, expect, it } from 'vitest';
import { parseAvatarReply, stripStreamingCues } from '../src/server/harness/cue-parser';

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
  });
});
