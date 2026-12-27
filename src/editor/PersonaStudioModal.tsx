import { useEffect, useState } from 'react';
import {
  AI_PERSONA_IDEAS,
  I18N,
  PERSONA_TEMPLATE_I18N,
  localizeExpressionLabel,
  localizeVoiceLabel,
  type UiLanguage,
} from './i18n';

interface VoiceOption {
  id: string;
  label: string;
  lang: string;
  style: string;
}

interface PersonaTemplate {
  id: string;
  title: string;
  summary: string;
  voice: string;
  rate: string;
  pitch: string;
  sample: string;
  markdown: string;
}

interface PersonaStudioModalProps {
  open: boolean;
  model: string;
  lang: UiLanguage;
  onClose: () => void;
  onSaved?: () => void;
}

type PersonaTab = 'templates' | 'guided' | 'ai' | 'raw';

function compileGuidedMarkdown(
  f: {
    name: string;
    userTitle: string;
    identity: string;
    personality: string;
    contrast: string;
    speechStyle: string;
    taboos: string;
  },
  lang: UiLanguage,
): string {
  if (lang === 'en') {
    const name = f.name.trim() || 'Custom Character';
    return [
      `# ${name}`,
      '',
      '## Core Identity & Worldview',
      `- **Identity**: ${f.identity.trim() || `Desktop companion "${name}"`}`,
      `- **How she calls the user**: Always address the user as **${f.userTitle.trim() || 'you'}**`,
      '',
      '## Personality & Contrast',
      `- **Core Personality**: ${f.personality.trim() || 'Natural, genuine, expressive, and engaging'}`,
      `- **Charming Contrast**: ${f.contrast.trim() || 'Occasionally reveals an unexpectedly cute side'}`,
      '',
      '## Speech Style & Taboos',
      `- **Speech Style**: ${f.speechStyle.trim() || I18N.en.personaGuidedDefaultSpeech}`,
      `- **Hard Taboos**: ${f.taboos.trim() || I18N.en.personaGuidedDefaultTaboos}`,
    ].join('\n');
  }
  if (lang === 'ja') {
    const name = f.name.trim() || 'カスタムキャラクター';
    return [
      `# ${name}`,
      '',
      '## キャラクターの核と世界観',
      `- **立場**：${f.identity.trim() || `デスクトップに寄り添うキャラクター「${name}」`}`,
      `- **ユーザーの呼び方**：常にユーザーを **「${f.userTitle.trim() || 'あなた'}」** と呼ぶ`,
      '',
      '## 性格とギャップ',
      `- **基本性格**：${f.personality.trim() || '自然体で親しみやすく、会話を楽しむ性格'}`,
      `- **ギャップの魅力**：${f.contrast.trim() || '時折見せる意外で可愛らしい一面'}`,
      '',
      '## 話し方と禁止事項',
      `- **話し方**：${f.speechStyle.trim() || I18N.ja.personaGuidedDefaultSpeech}`,
      `- **禁止事項**：${f.taboos.trim() || I18N.ja.personaGuidedDefaultTaboos}`,
    ].join('\n');
  }
  const name = f.name.trim() || '自定义角色';
  return [
    `# ${name}`,
    '',
    '## 角色内核与世界观',
    `- **身份**：${f.identity.trim() || `陪伴在桌面上的角色「${name}」`}`,
    `- **对用户的称呼**：永远称呼用户为 **「${f.userTitle.trim() || '你'}」**`,
    '',
    '## 性格与反差',
    `- **核心性格**：${f.personality.trim() || '自然真诚、有情绪价值、爱互动'}`,
    `- **反差魅力**：${f.contrast.trim() || '偶尔流露让人意想不到的可爱反差'}`,
    '',
    '## 说话风格与禁忌',
    `- **说话方式**：${f.speechStyle.trim() || I18N.zh.personaGuidedDefaultSpeech}`,
    `- **绝对禁忌**：${f.taboos.trim() || I18N.zh.personaGuidedDefaultTaboos}`,
  ].join('\n');
}

const PREVIEW_EXPRS = ['smile', 'shy', 'smug', 'smirk', 'pout', 'surprise'] as const;

export function PersonaStudioModal({ open, model, lang, onClose, onSaved }: PersonaStudioModalProps) {
  const t = I18N[lang];
  const [tab, setTab] = useState<PersonaTab>('templates');
  const [name, setName] = useState(model);
  const [persona, setPersona] = useState('');
  const [voice, setVoice] = useState('zh-CN-XiaoyiNeural');
  const [rate, setRate] = useState('+0%');
  const [pitch, setPitch] = useState('+0Hz');
  const [scale, setScale] = useState(1.25);
  const [voices, setVoices] = useState<VoiceOption[]>([]);
  const [templates, setTemplates] = useState<PersonaTemplate[]>([]);
  const [sampleText, setSampleText] = useState(() => I18N[lang].personaSampleDefault);
  const [previewExpr, setPreviewExpr] = useState('smile');
  const [previewMotion, setPreviewMotion] = useState('tilt');

  const [guided, setGuided] = useState(() => ({
    name: '',
    userTitle: I18N[lang].personaGuidedDefaultUserTitle,
    identity: '',
    personality: '',
    contrast: '',
    speechStyle: I18N[lang].personaGuidedDefaultSpeech,
    taboos: I18N[lang].personaGuidedDefaultTaboos,
  }));

  const [aiIdea, setAiIdea] = useState('');
  const [voiceHint, setVoiceHint] = useState('');
  const [voiceRecommending, setVoiceRecommending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<{
    name: string;
    persona: string;
    voice: string;
    rate: string;
    pitch: string;
    scale: number;
  } | null>(null);

  // Sync default sample/guided placeholders when language changes if untouched
  useEffect(() => {
    setSampleText(cur => {
      const defaults = [I18N.zh.personaSampleDefault, I18N.en.personaSampleDefault, I18N.ja.personaSampleDefault];
      return defaults.includes(cur) ? t.personaSampleDefault : cur;
    });
    setGuided(g => ({
      ...g,
      userTitle: [I18N.zh.personaGuidedDefaultUserTitle, I18N.en.personaGuidedDefaultUserTitle, I18N.ja.personaGuidedDefaultUserTitle].includes(g.userTitle)
        ? t.personaGuidedDefaultUserTitle
        : g.userTitle,
      speechStyle: [I18N.zh.personaGuidedDefaultSpeech, I18N.en.personaGuidedDefaultSpeech, I18N.ja.personaGuidedDefaultSpeech].includes(g.speechStyle)
        ? t.personaGuidedDefaultSpeech
        : g.speechStyle,
      taboos: [I18N.zh.personaGuidedDefaultTaboos, I18N.en.personaGuidedDefaultTaboos, I18N.ja.personaGuidedDefaultTaboos].includes(g.taboos)
        ? t.personaGuidedDefaultTaboos
        : g.taboos,
    }));
  }, [lang, t]);

  useEffect(() => {
    if (!open || !model) return;
    setError(null);
    setStatus(null);
    Promise.all([
      fetch(`/__persona/${model}`).then(r => (r.ok ? r.json() : null)),
      fetch('/__persona/templates').then(r => (r.ok ? r.json() : null)),
    ]).then(([cur, tpl]: [
      { name?: string; persona?: string; tts?: { voice?: string; rate?: string; pitch?: string; scale?: number }; voices?: VoiceOption[] } | null,
      { templates?: PersonaTemplate[]; voices?: VoiceOption[] } | null,
    ]) => {
      if (cur) {
        const nextName = cur.name || model;
        const nextPersona = cur.persona || '';
        const nextVoice = cur.tts?.voice || 'zh-CN-XiaoyiNeural';
        const nextRate = cur.tts?.rate || '+0%';
        const nextPitch = cur.tts?.pitch || '+0Hz';
        const nextScale = typeof cur.tts?.scale === 'number' ? cur.tts.scale : 1.25;
        setName(nextName);
        setPersona(nextPersona);
        setVoice(nextVoice);
        setRate(nextRate);
        setPitch(nextPitch);
        setScale(nextScale);
        setSavedSnapshot({ name: nextName, persona: nextPersona, voice: nextVoice, rate: nextRate, pitch: nextPitch, scale: nextScale });
        setGuided(g => ({ ...g, name: nextName }));
        if (cur.voices) setVoices(cur.voices);
      }
      if (tpl) {
        if (tpl.templates) setTemplates(tpl.templates);
        if (tpl.voices && tpl.voices.length > 0) setVoices(tpl.voices);
      }
    }).catch(() => {});
  }, [open, model]);

  const isDirty = savedSnapshot !== null && (
    name !== savedSnapshot.name ||
    persona !== savedSnapshot.persona ||
    voice !== savedSnapshot.voice ||
    rate !== savedSnapshot.rate ||
    pitch !== savedSnapshot.pitch ||
    scale !== savedSnapshot.scale
  );

  const requestClose = () => {
    if (isDirty && !window.confirm(t.confirmDiscardChanges)) return;
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (isDirty && !window.confirm(t.confirmDiscardChanges)) return;
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isDirty, onClose, t.confirmDiscardChanges]);

  if (!open) return null;

  const localizedTplTitle = (tpl: PersonaTemplate) => PERSONA_TEMPLATE_I18N[lang][tpl.id]?.title ?? tpl.title;
  const localizedTplSummary = (tpl: PersonaTemplate) => PERSONA_TEMPLATE_I18N[lang][tpl.id]?.summary ?? tpl.summary;

  const applyTemplate = (tpl: PersonaTemplate) => {
    const title = localizedTplTitle(tpl);
    setName(title.split(/[（(]/)[0].trim() || model);
    setPersona(tpl.markdown);
    setVoice(tpl.voice);
    setRate(tpl.rate);
    setPitch(tpl.pitch);
    if (tpl.sample) setSampleText(tpl.sample);
    setStatus(t.personaTplApplied(title));
    setError(null);
  };

  const applyGuided = () => {
    const compiled = compileGuidedMarkdown({ ...guided, name: guided.name || name }, lang);
    if (guided.name.trim()) setName(guided.name.trim());
    setPersona(compiled);
    setTab('raw');
    setStatus(t.personaGuidedCompiled);
    setError(null);
  };

  const generateWithAi = async () => {
    if (!aiIdea.trim()) {
      setError(t.personaAiNeedIdea);
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(t.personaAiRunningStatus);
    try {
      const r = await fetch(`/__persona/${model}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({ idea: aiIdea.trim() }),
      });
      const d = await r.json().catch(() => ({})) as {
        ok?: boolean;
        name?: string;
        persona?: string;
        voice?: string;
        rate?: string;
        pitch?: string;
        sample?: string;
        expression?: string;
        motion?: string;
        error?: string;
      };
      if (!r.ok || !d.ok || !d.persona) {
        setError(d.error || t.personaAiFailed);
        setStatus(null);
        return;
      }
      if (d.name) setName(d.name);
      setPersona(d.persona);
      if (d.voice) setVoice(d.voice);
      if (d.rate) setRate(d.rate);
      if (d.pitch) setPitch(d.pitch);
      if (typeof (d as { scale?: number }).scale === 'number') setScale((d as { scale: number }).scale);
      if (d.sample) setSampleText(d.sample);
      if (d.expression) setPreviewExpr(d.expression);
      if (d.motion) setPreviewMotion(d.motion);
      setTab('raw');
      setStatus(t.personaAiDoneStatus);
    } catch (e) {
      setError(t.personaGenerateFailed((e as Error).message));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  const recommendVoiceWithAi = async () => {
    setVoiceRecommending(true);
    setError(null);
    setStatus(t.personaVoiceRecStatus);
    try {
      const r = await fetch(`/__persona/${model}/recommend-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          name: name.trim() || model,
          persona,
          hint: voiceHint.trim(),
        }),
      });
      const d = await r.json().catch(() => ({})) as {
        ok?: boolean;
        voice?: string;
        rate?: string;
        pitch?: string;
        scale?: number;
        reason?: string;
        sample?: string;
        expression?: string;
        motion?: string;
        error?: string;
      };
      if (!r.ok || !d.ok || !d.voice) {
        setError(d.error || t.personaVoiceRecFailed);
        setStatus(null);
        return;
      }
      setVoice(d.voice);
      if (d.rate) setRate(d.rate);
      if (d.pitch) setPitch(d.pitch);
      if (typeof d.scale === 'number') setScale(d.scale);
      if (d.sample) setSampleText(d.sample);
      if (d.expression) setPreviewExpr(d.expression);
      if (d.motion) setPreviewMotion(d.motion);
      setStatus(t.personaVoiceRecDone(d.voice, d.rate ?? '+0%', d.pitch ?? '+0Hz', d.scale ?? 1.25, d.reason));
    } catch (e) {
      setError(t.personaRecommendFailed((e as Error).message));
      setStatus(null);
    } finally {
      setVoiceRecommending(false);
    }
  };

  const previewVoice = async () => {
    setPreviewing(true);
    setError(null);
    setStatus(t.personaPreviewStatus);
    try {
      const r = await fetch(`/__persona/${model}/preview-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          text: sampleText,
          speaker: name,
          voice,
          rate,
          pitch,
          scale,
          expression: previewExpr,
          motion: previewMotion,
        }),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; detail?: string; error?: string };
      if (!r.ok || !d.ok) {
        setError(d.error || t.personaPreviewFailed);
        setStatus(null);
        return;
      }
      setStatus(t.personaPreviewSent);
    } catch (e) {
      setError(t.personaPreviewErr((e as Error).message));
      setStatus(null);
    } finally {
      setPreviewing(false);
    }
  };

  const savePersona = async () => {
    setBusy(true);
    setError(null);
    setStatus(t.personaSavingStatus);
    try {
      const r = await fetch(`/__persona/${model}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          name: name.trim() || model,
          persona,
          tts: { voice, rate, pitch, scale },
        }),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) {
        setError(d.error || t.saveFailed(String(r.status)));
        setStatus(null);
        return;
      }
      setSavedSnapshot({
        name: name.trim() || model,
        persona,
        voice,
        rate,
        pitch,
        scale,
      });
      setStatus(t.personaSavedStatus(model));
      onSaved?.();
    } catch (e) {
      setError(t.saveFailed((e as Error).message));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="las-modal-backdrop" onClick={requestClose}>
      <div className="las-modal-card las-modal-wide" onClick={e => e.stopPropagation()}>
        <div className="las-modal-head">
          <div>
            <h2>{t.personaTitle} · {model}{isDirty ? ' •' : ''}</h2>
            <p className="las-modal-sub">
              {t.personaSubPrefix}<code>characters/{model}.persona.md</code>{t.personaSubSuffix}
            </p>
          </div>
          <button className="las-modal-close" onClick={requestClose} aria-label={t.close}>×</button>
        </div>

        <div className="las-tabs">
          <button className={tab === 'templates' ? 'on' : ''} onClick={() => setTab('templates')}>{t.personaTabTemplates}</button>
          <button className={tab === 'guided' ? 'on' : ''} onClick={() => setTab('guided')}>{t.personaTabGuided}</button>
          <button className={tab === 'ai' ? 'on' : ''} onClick={() => setTab('ai')}>{t.personaTabAi}</button>
          <button className={tab === 'raw' ? 'on' : ''} onClick={() => setTab('raw')}>{t.personaTabRaw}</button>
        </div>

        <div className="las-modal-body">
          {/* Shared character display name + TTS bar */}
          <div className="las-tts-bar">
            <label className="las-field">
              <span>{t.personaDisplayName}</span>
              <input value={name} onChange={e => setName(e.target.value)} placeholder={t.personaDisplayNamePh} />
            </label>
            <label className="las-field">
              <span>{t.personaVoiceLabel}</span>
              <select value={voice} onChange={e => setVoice(e.target.value)}>
                {voices.map(v => (
                  <option key={v.id} value={v.id}>[{v.lang}] {localizeVoiceLabel(v.id, v.label, lang)}</option>
                ))}
              </select>
            </label>
            <label className="las-field las-field-sm">
              <span>{t.personaRateLabel}</span>
              <input value={rate} onChange={e => setRate(e.target.value)} placeholder="+6%" />
            </label>
            <label className="las-field las-field-sm">
              <span>{t.personaPitchLabel}</span>
              <input value={pitch} onChange={e => setPitch(e.target.value)} placeholder="+8Hz" />
            </label>
            <label className="las-field las-field-sm">
              <span>{t.voiceScaleLabel}</span>
              <input
                type="number"
                step={0.05}
                min={0.8}
                max={1.5}
                value={scale}
                onChange={e => setScale(Number(e.target.value) || 1.25)}
              />
            </label>
            <div className="las-ai-voice-row">
              <input
                type="text"
                value={voiceHint}
                onChange={e => setVoiceHint(e.target.value)}
                placeholder={t.aiVoiceHintPlaceholder}
                disabled={voiceRecommending}
              />
              <button
                type="button"
                className="las-btn-secondary"
                disabled={voiceRecommending || busy}
                onClick={() => void recommendVoiceWithAi()}
              >
                {voiceRecommending ? t.aiVoiceRunning : t.aiVoiceBtn}
              </button>
            </div>
          </div>

          {tab === 'templates' && (
            <div className="las-tpl-grid">
              {templates.map(tpl => (
                <div key={tpl.id} className="las-tpl-card">
                  <h4>{localizedTplTitle(tpl)}</h4>
                  <p>{localizedTplSummary(tpl)}</p>
                  <div className="las-tpl-meta">{t.personaTplMeta(tpl.voice, tpl.rate, tpl.pitch)}</div>
                  <button className="las-btn-secondary" onClick={() => applyTemplate(tpl)}>{t.personaApplyTpl}</button>
                </div>
              ))}
            </div>
          )}

          {tab === 'guided' && (
            <div className="las-form-grid">
              <label className="las-field">
                <span>{t.personaGuidedName}</span>
                <input value={guided.name} onChange={e => setGuided({ ...guided, name: e.target.value })} placeholder={t.personaDisplayNamePh} />
              </label>
              <label className="las-field">
                <span>{t.personaGuidedUserTitle}</span>
                <input value={guided.userTitle} onChange={e => setGuided({ ...guided, userTitle: e.target.value })} placeholder={t.personaGuidedUserTitlePh} />
              </label>
              <label className="las-field las-span-2">
                <span>{t.personaGuidedIdentity}</span>
                <input value={guided.identity} onChange={e => setGuided({ ...guided, identity: e.target.value })} placeholder={t.personaGuidedIdentityPh} />
              </label>
              <label className="las-field">
                <span>{t.personaGuidedPersonality}</span>
                <textarea rows={2} value={guided.personality} onChange={e => setGuided({ ...guided, personality: e.target.value })} placeholder={t.personaGuidedPersonalityPh} />
              </label>
              <label className="las-field">
                <span>{t.personaGuidedContrast}</span>
                <textarea rows={2} value={guided.contrast} onChange={e => setGuided({ ...guided, contrast: e.target.value })} placeholder={t.personaGuidedContrastPh} />
              </label>
              <label className="las-field">
                <span>{t.personaGuidedSpeech}</span>
                <textarea rows={2} value={guided.speechStyle} onChange={e => setGuided({ ...guided, speechStyle: e.target.value })} />
              </label>
              <label className="las-field">
                <span>{t.personaGuidedTaboos}</span>
                <textarea rows={2} value={guided.taboos} onChange={e => setGuided({ ...guided, taboos: e.target.value })} />
              </label>
              <div className="las-span-2">
                <button className="las-btn-primary" onClick={applyGuided}>{t.personaGuidedCompileBtn}</button>
              </div>
            </div>
          )}

          {tab === 'ai' && (
            <div className="las-stack">
              <p className="las-desc">{t.personaAiDesc}</p>
              <div className="las-chip-bar">
                <span className="las-chip-lbl">{t.personaAiIdeasLabel}</span>
                {AI_PERSONA_IDEAS[lang].map((idea, i) => (
                  <button key={i} className="las-chip" onClick={() => setAiIdea(idea)}>
                    {t.personaAiIdeaChip(i + 1)}
                  </button>
                ))}
              </div>
              <textarea
                rows={4}
                className="las-textarea"
                placeholder={t.personaAiPlaceholder}
                value={aiIdea}
                onChange={e => setAiIdea(e.target.value)}
                disabled={busy}
              />
              <div>
                <button className="las-btn-primary" disabled={busy} onClick={() => void generateWithAi()}>
                  {busy ? t.personaAiGenerating : t.personaAiGenerateBtn}
                </button>
              </div>
            </div>
          )}

          {tab === 'raw' && (
            <div className="las-stack">
              <textarea
                rows={13}
                className="las-textarea las-mono"
                value={persona}
                onChange={e => setPersona(e.target.value)}
                placeholder={t.personaRawPlaceholder}
              />
            </div>
          )}

          {/* Live voice & expression preview bar */}
          <div className="las-preview-box">
            <div className="las-preview-row">
              <input
                type="text"
                value={sampleText}
                onChange={e => setSampleText(e.target.value)}
                placeholder={t.personaSamplePlaceholder}
              />
              <select value={previewExpr} onChange={e => setPreviewExpr(e.target.value)} title={t.personaPreviewExprTitle}>
                {PREVIEW_EXPRS.map(id => (
                  <option key={id} value={id}>{localizeExpressionLabel(id, id, lang)}</option>
                ))}
              </select>
              <button className="las-btn-secondary" disabled={previewing} onClick={() => void previewVoice()}>
                {previewing ? t.personaPreviewing : t.personaPreviewBtn}
              </button>
            </div>
          </div>

          {status && <div className="las-banner-ok">{status}</div>}
          {error && <div className="las-banner-err">{error}</div>}
        </div>

        <div className="las-modal-foot">
          <button className="las-btn-secondary" onClick={requestClose}>{t.cancel}</button>
          <button className="las-btn-primary" disabled={busy} onClick={() => void savePersona()}>
            {busy ? t.saving : t.personaSaveBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
