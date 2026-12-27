import { describe, expect, it } from 'vitest';
import {
  AI_PERSONA_IDEAS,
  EXPRESSION_LABELS,
  I18N,
  MOTION_LABELS,
  OPENAI_PRESET_I18N,
  PARAM_GROUP_LABELS,
  PERSONA_TEMPLATE_I18N,
  TUNING_SLIDER_LABELS,
  VOICE_LABELS,
  localizeExpressionLabel,
  localizeMotionLabel,
  localizeParamGroup,
  localizeParamLabel,
  localizeVoiceLabel,
  type UiLanguage,
} from '../src/editor/i18n';
import { EXPRESSIONS, ALL_MOTIONS } from '../src/engine/motion';
import { PARAMS } from '../src/engine/params';
import { OPENAI_PRESETS } from '../src/server/harness/config-store';
import { VOICE_CATALOG } from '../src/server/persona-store';

const CJK_RE = /[\u4e00-\u9fff]/;

describe('UI i18n coverage (zh / en / ja)', () => {
  it('has identical keys across zh, en, and ja and no Chinese characters in en', () => {
    const zhKeys = Object.keys(I18N.zh).sort();
    expect(Object.keys(I18N.en).sort()).toEqual(zhKeys);
    expect(Object.keys(I18N.ja).sort()).toEqual(zhKeys);

    for (const key of zhKeys) {
      const enVal = I18N.en[key as keyof typeof I18N.en];
      const jaVal = I18N.ja[key as keyof typeof I18N.ja];
      if (typeof enVal === 'string') {
        expect(enVal.length, `en.${key} should be non-empty`).toBeGreaterThan(0);
        expect(CJK_RE.test(enVal), `en.${key} should not contain CJK: ${enVal}`).toBe(false);
      }
      if (typeof jaVal === 'string') {
        expect(jaVal.length, `ja.${key} should be non-empty`).toBeGreaterThan(0);
      }
    }
  });

  it('localizes all engine parameter labels and groups into en and ja', () => {
    const groups = [...new Set(PARAMS.map(p => p.group))];
    for (const g of groups) {
      const enG = localizeParamGroup(g, 'en');
      const jaG = localizeParamGroup(g, 'ja');
      expect(CJK_RE.test(enG), `en group for ${g} should not contain CJK: ${enG}`).toBe(false);
      expect(PARAM_GROUP_LABELS.ja[g], `ja group missing for ${g}`).toBeTruthy();
      expect(jaG.length).toBeGreaterThan(0);
    }

    for (const p of PARAMS) {
      const enLabel = localizeParamLabel(p.id, p.label, 'en');
      const jaLabel = localizeParamLabel(p.id, p.label, 'ja');
      expect(CJK_RE.test(enLabel), `en param label for ${p.id} contains CJK: ${enLabel}`).toBe(false);
      expect(jaLabel.length, `ja param label for ${p.id} should be non-empty`).toBeGreaterThan(0);
    }
  });

  it('localizes all built-in motions and expressions into en and ja', () => {
    for (const m of Object.values(ALL_MOTIONS)) {
      const enM = localizeMotionLabel(m.id, m.label, 'en');
      const jaM = localizeMotionLabel(m.id, m.label, 'ja');
      expect(CJK_RE.test(enM), `en motion for ${m.id} contains CJK: ${enM}`).toBe(false);
      expect(MOTION_LABELS.ja[m.id], `ja motion missing for ${m.id}`).toBeTruthy();
      expect(jaM.length).toBeGreaterThan(0);
    }

    for (const [id, expr] of Object.entries(EXPRESSIONS)) {
      const enE = localizeExpressionLabel(id, expr.label, 'en');
      const jaE = localizeExpressionLabel(id, expr.label, 'ja');
      expect(CJK_RE.test(enE), `en expression for ${id} contains CJK: ${enE}`).toBe(false);
      expect(EXPRESSION_LABELS.ja[id], `ja expression missing for ${id}`).toBeTruthy();
      expect(jaE.length).toBeGreaterThan(0);
    }
  });

  it('localizes tuning sliders, OpenAI presets, voices, templates, and AI ideas', () => {
    const sliderKeys = Object.keys(TUNING_SLIDER_LABELS.zh).sort();
    expect(Object.keys(TUNING_SLIDER_LABELS.en).sort()).toEqual(sliderKeys);
    expect(Object.keys(TUNING_SLIDER_LABELS.ja).sort()).toEqual(sliderKeys);
    for (const k of sliderKeys) {
      expect(CJK_RE.test(TUNING_SLIDER_LABELS.en[k])).toBe(false);
    }

    for (const preset of OPENAI_PRESETS) {
      expect(OPENAI_PRESET_I18N.en[preset.id]?.label).toBeTruthy();
      expect(OPENAI_PRESET_I18N.en[preset.id]?.hint).toBeTruthy();
      expect(CJK_RE.test(OPENAI_PRESET_I18N.en[preset.id].label)).toBe(false);
      expect(CJK_RE.test(OPENAI_PRESET_I18N.en[preset.id].hint)).toBe(false);
      expect(OPENAI_PRESET_I18N.ja[preset.id]?.label).toBeTruthy();
      expect(OPENAI_PRESET_I18N.ja[preset.id]?.hint).toBeTruthy();
    }

    for (const v of VOICE_CATALOG) {
      const enV = localizeVoiceLabel(v.id, v.label, 'en');
      const jaV = localizeVoiceLabel(v.id, v.label, 'ja');
      expect(CJK_RE.test(enV), `en voice label for ${v.id} contains CJK: ${enV}`).toBe(false);
      expect(VOICE_LABELS.ja[v.id], `ja voice missing for ${v.id}`).toBeTruthy();
      expect(jaV.length).toBeGreaterThan(0);
    }

    for (const lang of ['zh', 'en', 'ja'] as UiLanguage[]) {
      expect(AI_PERSONA_IDEAS[lang].length).toBe(4);
    }
    for (const idea of AI_PERSONA_IDEAS.en) {
      expect(CJK_RE.test(idea)).toBe(false);
    }

    for (const id of ['cyber-catgirl', 'energetic-buddy', 'flandre', 'gentle-companion', 'tsundere-coder']) {
      expect(PERSONA_TEMPLATE_I18N.en[id]?.title).toBeTruthy();
      expect(CJK_RE.test(PERSONA_TEMPLATE_I18N.en[id].title)).toBe(false);
      expect(CJK_RE.test(PERSONA_TEMPLATE_I18N.en[id].summary)).toBe(false);
      expect(PERSONA_TEMPLATE_I18N.ja[id]?.title).toBeTruthy();
      expect(PERSONA_TEMPLATE_I18N.ja[id]?.summary).toBeTruthy();
    }
  });
});
