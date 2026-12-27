import { describe, expect, it } from 'vitest';
import { compileGuidedPersonaMarkdown, parseTemplateFile } from '../src/server/persona-store';

describe('persona-store helpers', () => {
  it('parses frontmatter metadata and body from template files', () => {
    const raw = [
      '---',
      'title: 测试模板',
      'summary: 一句话简介',
      'voice: zh-CN-XiaoyiNeural',
      'rate: "+5%"',
      'pitch: "+6Hz"',
      'sample: （微笑）你好！',
      '---',
      '# 角色名',
      '',
      '正文内容',
    ].join('\n');
    const tpl = parseTemplateFile('demo', raw);
    expect(tpl.id).toBe('demo');
    expect(tpl.title).toBe('测试模板');
    expect(tpl.rate).toBe('+5%');
    expect(tpl.pitch).toBe('+6Hz');
    expect(tpl.markdown).toBe('# 角色名\n\n正文内容');
  });

  it('compiles guided persona fields into structured markdown', () => {
    const md = compileGuidedPersonaMarkdown({
      name: '小樱',
      userTitle: '前辈',
      identity: '图书馆管理员',
      personality: '温柔细心',
      contrast: '看到推理小说会激动',
      speechStyle: '轻声细语',
      taboos: '不说官话',
    });
    expect(md).toContain('# 小樱');
    expect(md).toContain('「前辈」');
    expect(md).toContain('图书馆管理员');
    expect(md).toContain('不说官话');
  });
});
