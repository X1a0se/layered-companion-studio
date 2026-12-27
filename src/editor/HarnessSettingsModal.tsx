import { useEffect, useMemo, useState } from 'react';
import { CLI_INSTALL_HINTS, I18N, OPENAI_PRESET_I18N, type UiLanguage } from './i18n';
import { isMobileStandaloneMode } from '../mobile/native-plugin';
import { createDefaultApiProfile, findApiPreset } from '../server/harness/api-presets';
import { resolveApiEndpoints } from '../server/harness/api-protocol';
import type {
  ApiModelOption,
  ApiPreset,
  ApiProtocol,
  DetectedCliInfo,
  HarnessKind,
  InteractionMode,
  SanitizedApiProfile,
  SanitizedHarnessConfig,
  ThinkingMode,
} from '../server/harness/types';

interface HarnessSettingsModalProps {
  open: boolean;
  lang: UiLanguage;
  onClose: () => void;
  onSaved?: (cfg: SanitizedHarnessConfig) => void;
}

type ProviderTab = 'cli' | 'openai' | 'custom';

interface EditableApiProfile extends SanitizedApiProfile {
  apiKeyInput: string;
  clearApiKey: boolean;
}

function toEditableProfile(p: SanitizedApiProfile): EditableApiProfile {
  return {
    ...p,
    apiKeyInput: '',
    clearApiKey: false,
  };
}

function createBlankEditableProfile(presets: ApiPreset[], existingCount: number): EditableApiProfile {
  const defPreset = presets.find(p => p.id === 'deepseek') ?? presets[0];
  const base = createDefaultApiProfile({
    id: `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: defPreset ? `${defPreset.label} ${existingCount + 1}` : `API ${existingCount + 1}`,
    protocol: defPreset?.protocol ?? 'openai',
    preset: defPreset?.id ?? 'custom',
    baseUrl: defPreset?.baseUrl ?? '',
    model: defPreset?.defaultModel ?? '',
  });
  return {
    id: base.id,
    name: base.name,
    protocol: base.protocol,
    preset: base.preset,
    baseUrl: base.baseUrl,
    model: base.model,
    summaryModel: base.summaryModel,
    maxHistoryTurns: base.maxHistoryTurns,
    temperature: base.temperature,
    maxTokens: base.maxTokens,
    topP: base.topP,
    timeoutSec: base.timeoutSec,
    thinkingMode: base.thinkingMode,
    hasApiKey: false,
    apiKeyMask: '',
    apiKeyInput: '',
    clearApiKey: false,
  };
}

function protocolBadgeText(protocol: ApiProtocol): string {
  if (protocol === 'anthropic') return 'Claude';
  if (protocol === 'gemini') return 'Gemini';
  return 'OpenAI';
}

export function HarnessSettingsModal({ open, lang, onClose, onSaved }: HarnessSettingsModalProps) {
  const t = I18N[lang];
  const [providerTab, setProviderTab] = useState<ProviderTab>(() => (isMobileStandaloneMode() ? 'openai' : 'cli'));
  const [kind, setKind] = useState<HarnessKind>(() => (isMobileStandaloneMode() ? 'openai-compatible' : 'antigravity'));
  const [interactionMode, setInteractionMode] = useState<InteractionMode>('companion');
  const [cliModel, setCliModel] = useState('');
  const [summaryModel, setSummaryModel] = useState('');

  // Multi-profile API state
  const [profiles, setProfiles] = useState<EditableApiProfile[]>(() => [createBlankEditableProfile([], 0)]);
  const [activeProfileId, setActiveProfileId] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // Model picker state (per profile session cache)
  const [fetchedModelsByProfile, setFetchedModelsByProfile] = useState<Record<string, ApiModelOption[]>>({});
  const [fetchingModels, setFetchingModels] = useState(false);
  const [modelPickerTarget, setModelPickerTarget] = useState<'main' | 'summary' | null>(null);
  const [modelFilter, setModelFilter] = useState('');

  const [customCmd, setCustomCmd] = useState('');
  const [customUseStdin, setCustomUseStdin] = useState(true);
  const [customTimeoutSec, setCustomTimeoutSec] = useState(120);

  const [detectedClis, setDetectedClis] = useState<DetectedCliInfo[]>([]);
  const [presets, setPresets] = useState<ApiPreset[]>([]);
  const [mobileStandalone, setMobileStandalone] = useState(() => isMobileStandaloneMode());

  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStatus(null);
    setShowApiKey(false);
    setModelPickerTarget(null);
    setModelFilter('');
    fetch('/__chat/harness/status')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { config?: SanitizedHarnessConfig; detectedClis?: DetectedCliInfo[]; openaiPresets?: ApiPreset[]; mobileStandalone?: boolean } | null) => {
        if (!d) return;
        setMobileStandalone(Boolean(d.mobileStandalone));
        if (d.detectedClis) setDetectedClis(d.detectedClis);
        if (d.openaiPresets) setPresets(d.openaiPresets);
        if (d.config) {
          const c = d.config;
          setKind(c.kind);
          setInteractionMode(c.interactionMode);
          setCliModel(c.cliModel);
          setSummaryModel(c.summaryModel);
          setCustomCmd(c.customCli.command);
          setCustomUseStdin(c.customCli.useStdin);
          setCustomTimeoutSec(c.customCli.timeoutSec);

          if (Array.isArray(c.apiProfiles) && c.apiProfiles.length > 0) {
            const list = c.apiProfiles.map(toEditableProfile);
            setProfiles(list);
            setActiveProfileId(
              list.some(p => p.id === c.activeApiProfileId) ? c.activeApiProfileId : list[0].id,
            );
          } else {
            const fallback = createBlankEditableProfile(d.openaiPresets ?? [], 0);
            fallback.preset = c.openai.preset;
            fallback.baseUrl = c.openai.baseUrl;
            fallback.model = c.openai.model;
            fallback.summaryModel = c.openai.summaryModel;
            fallback.maxHistoryTurns = c.openai.maxHistoryTurns;
            fallback.hasApiKey = c.openai.hasApiKey;
            fallback.apiKeyMask = c.openai.apiKeyMask;
            setProfiles([fallback]);
            setActiveProfileId(fallback.id);
          }

          if (c.kind === 'openai-compatible' || d.mobileStandalone) setProviderTab('openai');
          else if (c.kind === 'custom-cli') setProviderTab('custom');
          else setProviderTab('cli');
        }
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const activeProfile = useMemo(
    () => profiles.find(p => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId],
  );

  const activePresetInfo = useMemo(
    () => presets.find(p => p.id === activeProfile?.preset) ?? findApiPreset(activeProfile?.preset ?? ''),
    [presets, activeProfile?.preset],
  );

  const resolvedEndpoints = useMemo(
    () => activeProfile
      ? resolveApiEndpoints(activeProfile.protocol, activeProfile.baseUrl, activeProfile.model)
      : { chatUrl: '', streamUrl: '', modelsUrl: '', verbatim: false },
    [activeProfile?.protocol, activeProfile?.baseUrl, activeProfile?.model],
  );

  const availableModels = activeProfile ? (fetchedModelsByProfile[activeProfile.id] ?? []) : [];
  const filteredModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter(m =>
      m.id.toLowerCase().includes(q) || (m.label && m.label.toLowerCase().includes(q)),
    );
  }, [availableModels, modelFilter]);

  if (!open || !activeProfile) return null;

  const activeCliInfo = detectedClis.find(c => c.kind === kind);

  const updateActiveProfile = (patch: Partial<EditableApiProfile>) => {
    setProfiles(prev => prev.map(p => (p.id === activeProfile.id ? { ...p, ...patch } : p)));
  };

  const handleSelectProfile = (id: string) => {
    setActiveProfileId(id);
    setShowApiKey(false);
    setModelPickerTarget(null);
    setModelFilter('');
    setError(null);
    setStatus(null);
  };

  const handleAddProfile = () => {
    const next = createBlankEditableProfile(presets, profiles.length);
    setProfiles(prev => [...prev, next]);
    handleSelectProfile(next.id);
  };

  const handleDuplicateProfile = () => {
    const copy: EditableApiProfile = {
      ...activeProfile,
      id: `profile-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      name: `${activeProfile.name} (Copy)`.slice(0, 60),
      // New duplicated profile doesn't automatically hold server-side masked key unless user enters one
      hasApiKey: false,
      apiKeyMask: '',
      apiKeyInput: activeProfile.apiKeyInput,
      clearApiKey: false,
    };
    setProfiles(prev => [...prev, copy]);
    handleSelectProfile(copy.id);
  };

  const handleDeleteProfile = () => {
    if (profiles.length <= 1) return;
    const remaining = profiles.filter(p => p.id !== activeProfile.id);
    setProfiles(remaining);
    handleSelectProfile(remaining[0].id);
  };

  const handlePresetChange = (nextId: string) => {
    const p = presets.find(x => x.id === nextId) ?? findApiPreset(nextId);
    if (!p) {
      updateActiveProfile({ preset: nextId });
      return;
    }
    const oldPresetLabel = activePresetInfo
      ? (OPENAI_PRESET_I18N[lang][activePresetInfo.id]?.label ?? activePresetInfo.label)
      : '';
    const nextLabel = OPENAI_PRESET_I18N[lang][p.id]?.label ?? p.label;
    const shouldRename =
      !activeProfile.name.trim() ||
      activeProfile.name === oldPresetLabel ||
      activeProfile.name === activePresetInfo?.label;

    const isCustomPreset = p.id.startsWith('custom');
    updateActiveProfile({
      preset: nextId,
      protocol: p.protocol,
      ...(shouldRename ? { name: nextLabel } : {}),
      ...(!isCustomPreset ? { baseUrl: p.baseUrl, model: p.defaultModel } : {}),
    });
  };

  const buildPayload = (clearActiveKey = false) => ({
    kind: mobileStandalone ? 'openai-compatible' as HarnessKind : kind,
    interactionMode: (mobileStandalone || kind === 'openai-compatible') ? 'companion' as InteractionMode : interactionMode,
    cliModel,
    summaryModel,
    activeApiProfileId: activeProfile.id,
    apiProfiles: profiles.map(p => ({
      id: p.id,
      name: p.name,
      protocol: p.protocol,
      preset: p.preset,
      baseUrl: p.baseUrl,
      apiKey: p.apiKeyInput,
      clearApiKey: p.clearApiKey || (clearActiveKey && p.id === activeProfile.id),
      model: p.model,
      summaryModel: p.summaryModel,
      maxHistoryTurns: p.maxHistoryTurns,
      temperature: p.temperature,
      maxTokens: p.maxTokens,
      topP: p.topP,
      timeoutSec: p.timeoutSec,
      thinkingMode: p.thinkingMode,
    })),
    customCli: {
      command: customCmd,
      useStdin: customUseStdin,
      timeoutSec: customTimeoutSec,
    },
  });

  const saveConfig = async (clearActiveKey = false) => {
    setBusy(true);
    setError(null);
    setStatus(t.harnessSavingStatus);
    try {
      const r = await fetch('/__chat/harness/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify(buildPayload(clearActiveKey)),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; config?: SanitizedHarnessConfig; error?: string };
      if (!r.ok || !d.ok || !d.config) {
        setError(d.error || t.saveFailed(String(r.status)));
        setStatus(null);
        return;
      }
      if (Array.isArray(d.config.apiProfiles) && d.config.apiProfiles.length > 0) {
        setProfiles(d.config.apiProfiles.map(toEditableProfile));
        setActiveProfileId(d.config.activeApiProfileId);
      }
      setStatus(mobileStandalone ? t.harnessMobileSavedStatus : t.harnessSavedStatus);
      onSaved?.(d.config);
    } catch (e) {
      setError(t.saveFailed((e as Error).message));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setError(null);
    setStatus(t.harnessTestingStatus);
    try {
      const r = await fetch('/__chat/harness/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify(buildPayload(false)),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; reply?: string; latencyMs?: number; error?: string };
      if (!r.ok || !d.ok) {
        setError(d.error || t.harnessTestFailed);
        setStatus(null);
        return;
      }
      setStatus(t.harnessTestSuccess(d.latencyMs ?? 0, d.reply ?? ''));
    } catch (e) {
      setError(t.harnessTestErr((e as Error).message));
      setStatus(null);
    } finally {
      setTesting(false);
    }
  };

  const fetchModels = async () => {
    setFetchingModels(true);
    setError(null);
    setStatus(null);
    try {
      const r = await fetch('/__chat/harness/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          id: activeProfile.id,
          protocol: activeProfile.protocol,
          preset: activeProfile.preset,
          baseUrl: activeProfile.baseUrl,
          apiKey: activeProfile.apiKeyInput,
          model: activeProfile.model,
        }),
      });
      const d = await r.json().catch(() => ({})) as {
        ok?: boolean;
        models?: ApiModelOption[];
        warning?: string;
        error?: string;
      };
      if (!r.ok || !d.ok || !Array.isArray(d.models)) {
        setError(d.error || `HTTP ${r.status}`);
        return;
      }
      setFetchedModelsByProfile(prev => ({ ...prev, [activeProfile.id]: d.models! }));
      setModelPickerTarget('main');
      setModelFilter('');
      setStatus(d.warning ? `${t.harnessModelsLoaded(d.models.length)}（${d.warning}）` : t.harnessModelsLoaded(d.models.length));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setFetchingModels(false);
    }
  };

  const selectFetchedModel = (modelId: string) => {
    if (modelPickerTarget === 'summary') {
      updateActiveProfile({ summaryModel: modelId });
    } else {
      updateActiveProfile({ model: modelId });
    }
    setModelPickerTarget(null);
  };

  return (
    <div className="las-modal-backdrop" onClick={onClose}>
      <div className="las-modal-card las-modal-wide las-harness-modal" onClick={e => e.stopPropagation()}>
        <div className="las-modal-head">
          <div>
            <h2>{t.harnessTitle}</h2>
            <p className="las-modal-sub">{t.harnessSub}</p>
          </div>
          <button type="button" className="las-modal-close" onClick={onClose} aria-label={t.close}>×</button>
        </div>

        <div className="las-modal-body">
          {/* Interaction Mode Selector (hidden in mobile standalone where API companion mode is always active) */}
          {!mobileStandalone && (
            <div className="las-mode-grid">
              <button
                type="button"
                className={`las-mode-card${interactionMode === 'companion' || kind === 'openai-compatible' ? ' on' : ''}`}
                onClick={() => setInteractionMode('companion')}
              >
                <div className="las-mode-title">{t.harnessCompanionTitle}</div>
                <div className="las-mode-desc">{t.harnessCompanionDesc}</div>
              </button>
              <button
                type="button"
                className={`las-mode-card${interactionMode === 'agent' && kind !== 'openai-compatible' ? ' on' : ''}`}
                disabled={kind === 'openai-compatible'}
                title={kind === 'openai-compatible' ? t.harnessAgentDisabledTitle : t.harnessAgentEnabledTitle}
                onClick={() => setInteractionMode('agent')}
              >
                <div className="las-mode-title">{t.harnessAgentTitle}</div>
                <div className="las-mode-desc">{t.harnessAgentDesc}</div>
              </button>
            </div>
          )}

          {/* Harness Provider Tabs */}
          {!mobileStandalone && (
            <div className="las-tabs">
              <button
                type="button"
                className={providerTab === 'cli' ? 'on' : ''}
                onClick={() => {
                  setProviderTab('cli');
                  if (kind === 'openai-compatible' || kind === 'custom-cli') {
                    const firstDetected = detectedClis.find(c => c.detected);
                    setKind(firstDetected?.kind ?? 'antigravity');
                  }
                }}
              >
                {t.harnessTabCli}
              </button>
              <button
                type="button"
                className={providerTab === 'openai' ? 'on' : ''}
                onClick={() => { setProviderTab('openai'); setKind('openai-compatible'); }}
              >
                {t.harnessTabApi}
              </button>
              <button
                type="button"
                className={providerTab === 'custom' ? 'on' : ''}
                onClick={() => { setProviderTab('custom'); setKind('custom-cli'); }}
              >
                {t.harnessTabCustom}
              </button>
            </div>
          )}

          {providerTab === 'cli' && !mobileStandalone && (
            <div className="las-stack">
              <div className="las-cli-grid">
                {detectedClis.map(cli => (
                  <button
                    type="button"
                    key={cli.kind}
                    className={`las-cli-card${kind === cli.kind ? ' on' : ''}`}
                    onClick={() => setKind(cli.kind)}
                  >
                    <div className="las-cli-top">
                      <strong>{cli.label}</strong>
                      <span className={`las-badge${cli.detected ? ' ok' : ''}`}>
                        {cli.detected ? t.harnessCliDetected : t.harnessCliNotInstalled}
                      </span>
                    </div>
                    <div className="las-cli-path">
                      {cli.detected ? cli.resolvedPath : (CLI_INSTALL_HINTS[lang][cli.kind] ?? cli.installHint)}
                    </div>
                  </button>
                ))}
              </div>
              <div className="las-form-grid">
                <label className="las-field">
                  <span>{t.harnessCliModelLabel}</span>
                  <input
                    list="las-cli-models"
                    value={cliModel}
                    onChange={e => setCliModel(e.target.value)}
                    placeholder={t.harnessCliModelPh}
                  />
                  <datalist id="las-cli-models">
                    {(activeCliInfo?.defaultModels ?? []).map(m => <option key={m} value={m} />)}
                  </datalist>
                </label>
                <label className="las-field">
                  <span>{t.harnessCliSummaryLabel}</span>
                  <input
                    list="las-cli-models"
                    value={summaryModel}
                    onChange={e => setSummaryModel(e.target.value)}
                    placeholder={t.harnessCliSummaryPh}
                  />
                </label>
              </div>
            </div>
          )}

          {(providerTab === 'openai' || mobileStandalone) && (
            <div className="las-api-split">
              {/* Mobile / Narrow-screen compact profile selector bar */}
              <div className="las-api-mobile-bar">
                <select
                  className="las-api-mobile-select"
                  value={activeProfile.id}
                  onChange={e => handleSelectProfile(e.target.value)}
                >
                  {profiles.map(p => (
                    <option key={p.id} value={p.id}>
                      [{protocolBadgeText(p.protocol)}] {p.name || p.id}
                    </option>
                  ))}
                </select>
                <button type="button" className="las-btn-secondary las-btn-xs" onClick={handleAddProfile}>
                  {t.harnessProfileAdd}
                </button>
                <button type="button" className="las-btn-secondary las-btn-xs" onClick={handleDuplicateProfile}>
                  {t.harnessProfileDuplicate}
                </button>
                <button
                  type="button"
                  className="las-btn-secondary las-btn-xs las-btn-danger-ghost"
                  disabled={profiles.length <= 1}
                  onClick={handleDeleteProfile}
                >
                  {t.harnessProfileDelete}
                </button>
              </div>

              {/* Desktop Left Sidebar: Profile List */}
              <aside className="las-api-sidebar">
                <div className="las-api-sidebar-head">
                  <span>{t.harnessProfilesTitle}</span>
                  <button type="button" className="las-btn-secondary las-btn-xs" onClick={handleAddProfile}>
                    {t.harnessProfileAdd}
                  </button>
                </div>
                <div className="las-api-profile-list">
                  {profiles.map(p => {
                    const isActive = p.id === activeProfile.id;
                    return (
                      <button
                        type="button"
                        key={p.id}
                        className={`las-api-profile-item${isActive ? ' on' : ''}`}
                        onClick={() => handleSelectProfile(p.id)}
                      >
                        <div className="las-api-profile-top">
                          <span className="las-api-profile-name">{p.name || p.id}</span>
                          <span className={`las-proto-pill proto-${p.protocol}`}>
                            {protocolBadgeText(p.protocol)}
                          </span>
                        </div>
                        <div className="las-api-profile-sub">
                          <span className="las-api-profile-model">{p.model || '—'}</span>
                          {isActive && <span className="las-badge ok">{t.harnessProfileActiveBadge}</span>}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="las-api-sidebar-foot">
                  <button type="button" className="las-btn-secondary las-btn-xs" onClick={handleDuplicateProfile}>
                    {t.harnessProfileDuplicate}
                  </button>
                  <button
                    type="button"
                    className="las-btn-secondary las-btn-xs las-btn-danger-ghost"
                    disabled={profiles.length <= 1}
                    onClick={handleDeleteProfile}
                  >
                    {t.harnessProfileDelete}
                  </button>
                </div>
              </aside>

              {/* Right Editor Pane */}
              <div className="las-api-editor">
                <div className="las-form-grid">
                  <label className="las-field">
                    <span>{t.harnessProfileNameLabel}</span>
                    <input
                      value={activeProfile.name}
                      onChange={e => updateActiveProfile({ name: e.target.value })}
                      placeholder={t.harnessProfileNamePh}
                    />
                  </label>

                  <label className="las-field">
                    <span>{t.harnessPresetLabel}</span>
                    <select value={activeProfile.preset} onChange={e => handlePresetChange(e.target.value)}>
                      {presets.map(p => (
                        <option key={p.id} value={p.id}>
                          {OPENAI_PRESET_I18N[lang][p.id]?.label ?? p.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  {activePresetInfo && (
                    <small className="las-field-hint las-span-2">
                      {OPENAI_PRESET_I18N[lang][activePresetInfo.id]?.hint ?? activePresetInfo.hint}
                    </small>
                  )}

                  {/* Protocol Segmented Switch */}
                  <div className="las-field las-span-2">
                    <span>{t.harnessProtocolLabel}</span>
                    <div className="las-proto-seg">
                      {(['openai', 'anthropic', 'gemini'] as ApiProtocol[]).map(proto => (
                        <button
                          type="button"
                          key={proto}
                          className={activeProfile.protocol === proto ? 'on' : ''}
                          onClick={() => updateActiveProfile({ protocol: proto })}
                        >
                          {proto === 'openai'
                            ? t.harnessProtocolOpenai
                            : proto === 'anthropic'
                              ? t.harnessProtocolAnthropic
                              : t.harnessProtocolGemini}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Base URL + Live Endpoint Preview */}
                  <label className="las-field las-span-2">
                    <span>{t.harnessBaseUrlLabel}</span>
                    <input
                      value={activeProfile.baseUrl}
                      onChange={e => updateActiveProfile({ baseUrl: e.target.value })}
                      placeholder={
                        activeProfile.protocol === 'gemini'
                          ? 'https://generativelanguage.googleapis.com/v1beta'
                          : activeProfile.protocol === 'anthropic'
                            ? 'https://api.anthropic.com/v1'
                            : 'https://api.deepseek.com/v1'
                      }
                    />
                    {resolvedEndpoints.chatUrl ? (
                      <small className="las-endpoint-preview">
                        {t.harnessEndpointPreview(resolvedEndpoints.chatUrl, resolvedEndpoints.verbatim)}
                      </small>
                    ) : (
                      <small className="las-field-hint">{t.harnessBaseUrlTip}</small>
                    )}
                  </label>

                  {/* API Key + Show/Hide + Clear */}
                  <label className="las-field las-span-2">
                    <span>
                      {t.harnessApiKeyPrefix}
                      <code>{mobileStandalone ? 'IndexedDB' : 'config/harness.local.json'}</code>)
                      {activeProfile.hasApiKey && !activeProfile.clearApiKey && (
                        <span className="las-badge ok" style={{ marginLeft: 8 }}>
                          {t.harnessApiKeySaved(activeProfile.apiKeyMask)}
                        </span>
                      )}
                    </span>
                    <div className="las-inline-row">
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={activeProfile.apiKeyInput}
                        onChange={e => updateActiveProfile({ apiKeyInput: e.target.value, clearApiKey: false })}
                        placeholder={
                          activeProfile.hasApiKey && !activeProfile.clearApiKey
                            ? t.harnessApiKeyKeepPh
                            : (activePresetInfo?.needsKey === false ? t.harnessApiKeyNoKeyPh : 'sk-...')
                        }
                      />
                      <button
                        type="button"
                        className="las-btn-secondary las-btn-xs"
                        onClick={() => setShowApiKey(v => !v)}
                      >
                        {showApiKey ? t.harnessApiKeyHide : t.harnessApiKeyShow}
                      </button>
                      {activeProfile.hasApiKey && !activeProfile.clearApiKey && (
                        <button
                          type="button"
                          className="las-btn-secondary las-btn-xs"
                          onClick={() => void saveConfig(true)}
                        >
                          {t.harnessClearKey}
                        </button>
                      )}
                    </div>
                  </label>

                  {/* Main Model + Fetch Models Button */}
                  <label className="las-field las-span-2">
                    <span>{t.harnessOpenaiModelLabel}</span>
                    <div className="las-inline-row">
                      <input
                        value={activeProfile.model}
                        onChange={e => updateActiveProfile({ model: e.target.value })}
                        onFocus={() => { if (availableModels.length > 0) setModelPickerTarget('main'); }}
                        placeholder="deepseek-chat / gpt-4o-mini / gemini-2.5-flash / claude-sonnet-4-5"
                      />
                      <button
                        type="button"
                        className="las-btn-secondary"
                        disabled={fetchingModels || busy}
                        onClick={() => void fetchModels()}
                      >
                        {fetchingModels ? t.harnessFetchingModelsBtn : t.harnessFetchModelsBtn}
                      </button>
                    </div>
                  </label>

                  {/* Summary Model */}
                  <label className="las-field las-span-2">
                    <span>{t.harnessOpenaiSummaryLabel}</span>
                    <input
                      value={activeProfile.summaryModel}
                      onChange={e => updateActiveProfile({ summaryModel: e.target.value })}
                      onFocus={() => { if (availableModels.length > 0) setModelPickerTarget('summary'); }}
                      placeholder={t.harnessOpenaiSummaryPh}
                    />
                  </label>

                  {/* Searchable Model Picker Drawer (appears after fetching models) */}
                  {availableModels.length > 0 && modelPickerTarget && (
                    <div className="las-model-picker las-span-2">
                      <div className="las-model-picker-head">
                        <input
                          className="las-model-filter"
                          value={modelFilter}
                          onChange={e => setModelFilter(e.target.value)}
                          placeholder={t.harnessModelsFilterPh}
                        />
                        <button
                          type="button"
                          className="las-btn-secondary las-btn-xs"
                          onClick={() => setModelPickerTarget(null)}
                        >
                          ×
                        </button>
                      </div>
                      <div className="las-model-picker-list">
                        {filteredModels.length === 0 ? (
                          <div className="las-model-picker-empty">{t.harnessModelsEmpty}</div>
                        ) : (
                          filteredModels.slice(0, 120).map(m => {
                            const selected = (modelPickerTarget === 'summary' ? activeProfile.summaryModel : activeProfile.model) === m.id;
                            return (
                              <button
                                type="button"
                                key={m.id}
                                className={`las-model-option${selected ? ' on' : ''}`}
                                onClick={() => selectFetchedModel(m.id)}
                              >
                                <span className="las-model-option-id">{m.id}</span>
                                {m.label && <span className="las-model-option-label">{m.label}</span>}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Collapsible Advanced Parameters */}
                  <div className="las-span-2 las-advanced-box">
                    <button
                      type="button"
                      className="las-advanced-toggle"
                      onClick={() => setAdvancedOpen(v => !v)}
                    >
                      <span>{advancedOpen ? '▾' : '▸'} {t.harnessAdvancedToggle}</span>
                    </button>

                    {advancedOpen && (
                      <div className="las-form-grid las-advanced-body">
                        <label className="las-field">
                          <span>{t.harnessTemperatureLabel(activeProfile.temperature)}</span>
                          <input
                            type="range"
                            min={0}
                            max={2}
                            step={0.05}
                            value={activeProfile.temperature}
                            onChange={e => updateActiveProfile({ temperature: Number(e.target.value) })}
                          />
                        </label>

                        <label className="las-field">
                          <span>{t.harnessMaxTurnsLabel(activeProfile.maxHistoryTurns)}</span>
                          <input
                            type="range"
                            min={2}
                            max={40}
                            value={activeProfile.maxHistoryTurns}
                            onChange={e => updateActiveProfile({ maxHistoryTurns: Number(e.target.value) })}
                          />
                        </label>

                        <label className="las-field">
                          <span>{t.harnessMaxTokensLabel}</span>
                          <input
                            type="number"
                            min={16}
                            max={128000}
                            value={activeProfile.maxTokens ?? ''}
                            onChange={e => {
                              const v = e.target.value.trim();
                              updateActiveProfile({ maxTokens: v ? Math.max(16, Number(v) || 0) : null });
                            }}
                            placeholder={t.harnessMaxTokensPh}
                          />
                        </label>

                        <label className="las-field">
                          <span>{t.harnessTopPLabel}</span>
                          <input
                            type="number"
                            min={0.01}
                            max={1}
                            step={0.05}
                            value={activeProfile.topP ?? ''}
                            onChange={e => {
                              const v = e.target.value.trim();
                              updateActiveProfile({ topP: v ? Math.min(1, Math.max(0.01, Number(v) || 0.01)) : null });
                            }}
                            placeholder={t.harnessTopPPh}
                          />
                        </label>

                        <label className="las-field">
                          <span>{t.harnessThinkingLabel}</span>
                          <select
                            value={activeProfile.thinkingMode}
                            onChange={e => updateActiveProfile({ thinkingMode: e.target.value as ThinkingMode })}
                          >
                            <option value="default">{t.harnessThinkingDefault}</option>
                            <option value="off">{t.harnessThinkingOff}</option>
                            <option value="low">{t.harnessThinkingLow}</option>
                            <option value="medium">{t.harnessThinkingMedium}</option>
                            <option value="high">{t.harnessThinkingHigh}</option>
                          </select>
                        </label>

                        <label className="las-field">
                          <span>{t.harnessTimeoutLabel}</span>
                          <input
                            type="number"
                            min={10}
                            max={600}
                            value={activeProfile.timeoutSec}
                            onChange={e => updateActiveProfile({ timeoutSec: Math.min(600, Math.max(10, Number(e.target.value) || 90)) })}
                          />
                        </label>

                        <small className="las-field-hint las-span-2">{t.harnessThinkingHint}</small>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {providerTab === 'custom' && !mobileStandalone && (
            <div className="las-stack">
              <p className="las-desc">
                {t.harnessCustomDescPrefix}<code>{'{{prompt}}'}</code>{t.harnessCustomDescMid}<code>{'{{model}}'}</code>{t.harnessCustomDescSuffix}
              </p>
              <label className="las-field">
                <span>{t.harnessCustomCmdLabel}</span>
                <input
                  value={customCmd}
                  onChange={e => setCustomCmd(e.target.value)}
                  placeholder={t.harnessCustomCmdPh}
                />
              </label>
              <div className="las-form-grid">
                <label className="las-checkbox">
                  <input type="checkbox" checked={customUseStdin} onChange={e => setCustomUseStdin(e.target.checked)} />
                  <span>{t.harnessCustomStdinLabel}</span>
                </label>
                <label className="las-field">
                  <span>{t.harnessCustomTimeoutLabel}</span>
                  <input type="number" min={15} max={600} value={customTimeoutSec} onChange={e => setCustomTimeoutSec(+e.target.value || 120)} />
                </label>
              </div>
            </div>
          )}

          {status && <div className="las-banner-ok">{status}</div>}
          {error && <div className="las-banner-err" style={{ whiteSpace: 'pre-wrap' }}>{error}</div>}
        </div>

        <div className="las-modal-foot">
          <button type="button" className="las-btn-secondary" disabled={testing || busy} onClick={() => void testConnection()}>
            {testing ? t.harnessTestingBtn : t.harnessTestBtn}
          </button>
          <div style={{ flex: 1 }} />
          <button type="button" className="las-btn-secondary" onClick={onClose}>{t.close}</button>
          <button type="button" className="las-btn-primary" disabled={busy || testing} onClick={() => void saveConfig(false)}>
            {busy ? t.saving : t.harnessSaveBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
