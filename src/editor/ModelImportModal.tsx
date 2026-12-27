import { useEffect, useMemo, useRef, useState } from 'react';
import { I18N, UI_LANGUAGES, type UiLanguage } from './i18n';
import { isMobileStandaloneMode } from '../mobile/native-plugin';

interface ModelImportModalProps {
  open: boolean;
  inline?: boolean;
  lang: UiLanguage;
  onChangeLang?: (lang: UiLanguage) => void;
  currentModel: string;
  installedModels: string[];
  onClose?: () => void;
  onModelImported: (modelId: string, models: string[]) => void;
}

type ImportTab = 'zip' | 'sample' | 'create';

interface ExtractedPrompt {
  id: string;
  title: string;
  body: string;
  needsConstraints: boolean;
}

function inferTargetModelId(customName: string, fileName: string): string {
  const raw = customName.trim() || fileName.replace(/\.zip$/i, '').replace(/-model$/i, '');
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function extractGuidePrompts(markdown: string): { constraints: string; prompts: ExtractedPrompt[] } {
  if (!markdown.trim()) return { constraints: '', prompts: [] };
  const lines = markdown.split(/\r?\n/);
  let constraints = '';
  const prompts: ExtractedPrompt[] = [];
  let lastHeading = '';
  let inFence = false;
  let fenceLines: string[] = [];

  for (const line of lines) {
    if (!inFence) {
      const h = /^#{2,4}\s+(.+)$/.exec(line.trim());
      if (h) {
        lastHeading = h[1].trim();
        continue;
      }
      const bullet = /^-\s+\*\*(.+?)\*\*/.exec(line.trim());
      if (bullet) {
        lastHeading = bullet[1].trim();
        continue;
      }
      if (/^```/.test(line.trim())) {
        inFence = true;
        fenceLines = [];
      }
    } else if (/^```\s*$/.test(line.trim())) {
      inFence = false;
      const body = fenceLines.join('\n').trim();
      if (body) {
        if (!constraints && /STRICT CONSTRAINTS:/i.test(body)) {
          constraints = body;
        } else {
          prompts.push({
            id: `prompt-${prompts.length + 1}`,
            title: lastHeading || `Prompt ${prompts.length + 1}`,
            body,
            needsConstraints: /\[粘贴上方\s*STRICT CONSTRAINTS\]/i.test(body),
          });
        }
      }
      fenceLines = [];
    } else {
      fenceLines.push(line);
    }
  }
  return { constraints, prompts };
}

export function ModelImportModal({
  open,
  inline = false,
  lang,
  onChangeLang,
  currentModel,
  installedModels,
  onClose,
  onModelImported,
}: ModelImportModalProps) {
  const t = I18N[lang];
  const [tab, setTab] = useState<ImportTab>(installedModels.length === 0 ? 'sample' : 'zip');
  const [dragging, setDragging] = useState(false);
  const [customName, setCustomName] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [pendingOverwrite, setPendingOverwrite] = useState<{ file: File; targetId: string } | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [acceptedLicense, setAcceptedLicense] = useState(false);
  const [guideMarkdown, setGuideMarkdown] = useState('');
  const [licenseMarkdown, setLicenseMarkdown] = useState('');
  const [releaseUrl, setReleaseUrl] = useState('https://github.com/ushifuton/layered-avatar-studio/releases/latest/download/flandre-model.zip');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const zipInputRef = useRef<HTMLInputElement>(null);

  const { constraints, prompts } = useMemo(() => extractGuidePrompts(guideMarkdown), [guideMarkdown]);

  useEffect(() => {
    if (!open) return;
    fetch('/__models/guide')
      .then(r => (r.ok ? r.json() : null))
      .then((d: { guideMarkdown?: string; sampleLicenseMarkdown?: string; sampleReleaseUrl?: string } | null) => {
        if (!d) return;
        if (d.guideMarkdown) setGuideMarkdown(d.guideMarkdown);
        if (d.sampleLicenseMarkdown) setLicenseMarkdown(d.sampleLicenseMarkdown);
        if (d.sampleReleaseUrl) setReleaseUrl(d.sampleReleaseUrl);
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || inline || !onClose) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, inline, onClose]);

  if (!open) return null;

  const uploadZip = async (file: File, forceOverwrite = false) => {
    if (!file.name.toLowerCase().endsWith('.zip')) {
      setError(t.importZipOnlyErr);
      return;
    }

    const targetId = inferTargetModelId(customName, file.name);
    if (!forceOverwrite && targetId && installedModels.includes(targetId)) {
      setError(null);
      setStatus(null);
      setPendingOverwrite({ file, targetId });
      return;
    }

    setPendingOverwrite(null);
    setBusy(true);
    setError(null);
    setUploadPct(0);
    setStatus(t.importZipUploading(file.name));

    try {
      const preferred = customName.trim() || file.name.replace(/\.zip$/i, '').replace(/-model$/i, '');
      const qs = preferred ? `?name=${encodeURIComponent(preferred)}` : '';

      const res = isMobileStandaloneMode()
        ? await (async () => {
            setUploadPct(45);
            setStatus(t.importUploadProcessing(file.name));
            const r = await fetch(`/__models/import-zip${qs}`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/zip', 'X-LAS-Chat': '1' },
              body: file,
            });
            const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
            setUploadPct(100);
            return { status: r.status, body };
          })()
        : await new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            xhr.open('POST', `/__models/import-zip${qs}`);
            xhr.setRequestHeader('Content-Type', 'application/zip');
            xhr.setRequestHeader('X-LAS-Chat', '1');
            xhr.upload.onprogress = evt => {
              if (evt.lengthComputable && evt.total > 0) {
                const pct = Math.min(100, Math.round((evt.loaded / evt.total) * 100));
                setUploadPct(pct);
                if (pct >= 100) {
                  setStatus(t.importUploadProcessing(file.name));
                } else {
                  setStatus(t.importUploadProgress(file.name, pct));
                }
              }
            };
            xhr.upload.onload = () => {
              setUploadPct(100);
              setStatus(t.importUploadProcessing(file.name));
            };
            xhr.onload = () => {
              let parsed: Record<string, unknown> = {};
              try { parsed = JSON.parse(xhr.responseText || '{}') as Record<string, unknown>; } catch { /* ignore */ }
              resolve({ status: xhr.status, body: parsed });
            };
            xhr.onerror = () => reject(new Error('Network error'));
            xhr.send(file);
          });

      const d = res.body as {
        ok?: boolean;
        modelId?: string;
        partCount?: number;
        models?: string[];
        error?: string;
      };
      if (res.status < 200 || res.status >= 300 || !d.ok || !d.modelId) {
        setError(d.error || t.importFailedHttp(res.status));
        setStatus(null);
        return;
      }
      setStatus(t.importZipSuccess(d.modelId, d.partCount ?? 0));
      onModelImported(d.modelId, d.models ?? [...new Set([...installedModels, d.modelId])]);
    } catch (e) {
      setError(t.importFailedErr((e as Error).message));
      setStatus(null);
    } finally {
      setBusy(false);
      setUploadPct(null);
    }
  };

  const downloadSample = async () => {
    if (!acceptedLicense) {
      setError(t.importNeedLicenseErr);
      return;
    }
    setBusy(true);
    setError(null);
    setStatus(t.importSampleDownloading);
    try {
      const r = await fetch('/__models/download-sample', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-LAS-Chat': '1',
        },
        body: JSON.stringify({ acceptedLicense: true }),
      });
      const d = await r.json().catch(() => ({})) as {
        ok?: boolean;
        modelId?: string;
        partCount?: number;
        models?: string[];
        error?: string;
      };
      if (!r.ok || !d.ok || !d.modelId) {
        setError(d.error || t.importDownloadFailedHttp(r.status));
        setStatus(null);
        return;
      }
      setStatus(t.importSampleReady(d.partCount ?? 0));
      onModelImported(d.modelId, d.models ?? [...new Set([...installedModels, d.modelId])]);
    } catch (e) {
      setError(t.importDownloadFailedErr((e as Error).message));
      setStatus(null);
    } finally {
      setBusy(false);
    }
  };

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(cur => (cur === id ? null : cur)), 1800);
    }).catch(() => {});
  };

  const card = (
    <div className={`las-modal-card${inline ? ' is-inline' : ''}`} onClick={e => e.stopPropagation()}>
      <div className="las-modal-head">
        <div>
          <h2>{inline ? t.importWelcomeTitle : t.importModalTitle}</h2>
          <p className="las-modal-sub">
            {inline ? t.importWelcomeSub : t.importModalSub}
          </p>
        </div>
        <div className="las-inline-row" style={{ alignItems: 'center', gap: 8 }}>
          {inline && onChangeLang && (
            <div className="lang-switch" role="group" aria-label="Language">
              {UI_LANGUAGES.map(l => (
                <button
                  key={l.code}
                  type="button"
                  className={lang === l.code ? 'on' : ''}
                  onClick={() => onChangeLang(l.code)}
                  title={l.label}
                >
                  {l.short}
                </button>
              ))}
            </div>
          )}
          {!inline && onClose && (
            <button className="las-modal-close" onClick={onClose} aria-label={t.close}>×</button>
          )}
        </div>
      </div>

      {installedModels.length > 0 && (
        <div className="las-chip-bar">
          <span className="las-chip-lbl">{t.importInstalledLabel}</span>
          {installedModels.map(m => (
            <button
              key={m}
              className={`las-chip${m === currentModel ? ' on' : ''}`}
              onClick={() => onModelImported(m, installedModels)}
            >
              {m}{m === currentModel ? t.importCurrentBadge : ''}
            </button>
          ))}
        </div>
      )}

      <div className="las-tabs">
        <button className={tab === 'zip' ? 'on' : ''} onClick={() => { setTab('zip'); setError(null); }}>
          {t.importTabZip}
        </button>
        <button className={tab === 'sample' ? 'on' : ''} onClick={() => { setTab('sample'); setError(null); }}>
          {t.importTabSample}
        </button>
        <button className={tab === 'create' ? 'on' : ''} onClick={() => { setTab('create'); setError(null); }}>
          {t.importTabCreate}
        </button>
      </div>

      <div className="las-modal-body">
        {tab === 'zip' && (
          <div className="las-stack">
            <label className="las-field">
              <span>{t.importCustomIdLabel}</span>
              <input
                type="text"
                placeholder={t.importCustomIdPh}
                value={customName}
                onChange={e => {
                  setCustomName(e.target.value);
                  setPendingOverwrite(null);
                }}
                disabled={busy}
              />
            </label>
            <div
              className={`las-dropzone${dragging ? ' is-dragging' : ''}`}
              onDragOver={e => { e.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={e => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file && !busy) void uploadZip(file);
              }}
              onClick={() => !busy && zipInputRef.current?.click()}
            >
              <div className="las-drop-icon">📂</div>
              <div className="las-drop-title">{t.importDropTitle}</div>
              <div className="las-drop-hint">
                {t.importDropHintPrefix}<code>spec/parts.json</code>, <code>parts/*.png</code>{t.importDropHintAnd}<code>source/base.png</code>{t.importDropHintSuffix}
              </div>
              <input
                ref={zipInputRef}
                type="file"
                accept=".zip,application/zip"
                style={{ display: 'none' }}
                onChange={e => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void uploadZip(file);
                }}
              />
            </div>

            {pendingOverwrite && (
              <div className="las-overwrite-box" role="alertdialog" aria-live="polite">
                <div className="las-overwrite-title">⚠️ {t.importOverwriteTitle(pendingOverwrite.targetId)}</div>
                <p className="las-overwrite-desc">{t.importOverwriteDesc(pendingOverwrite.targetId)}</p>
                <div className="las-actions">
                  <button
                    type="button"
                    className="las-btn-primary"
                    disabled={busy}
                    onClick={() => void uploadZip(pendingOverwrite.file, true)}
                  >
                    {t.importOverwriteConfirm}
                  </button>
                  <button
                    type="button"
                    className="las-btn-secondary"
                    disabled={busy}
                    onClick={() => setPendingOverwrite(null)}
                  >
                    {t.cancel}
                  </button>
                </div>
              </div>
            )}

            {uploadPct !== null && (
              <div className="las-progress-wrap" aria-label="Upload progress">
                <div className="las-progress-track">
                  <div
                    className={`las-progress-fill${uploadPct >= 100 ? ' is-processing' : ''}`}
                    style={{ width: `${uploadPct}%` }}
                  />
                </div>
                <span className="las-progress-pct">{uploadPct}%</span>
              </div>
            )}
          </div>
        )}

        {tab === 'sample' && (
          <div className="las-stack">
            <p className="las-desc">
              {t.importSampleDescPrefix}
              <a href="https://github.com/ushifuton/layered-avatar-studio" target="_blank" rel="noreferrer">
                <code>ushifuton/layered-avatar-studio</code>
              </a>{' '}
              <strong>{t.importSampleDescBold}</strong>{t.importSampleDescSuffix}{' '}
              <a href="https://github.com/ushifuton/layered-avatar-studio/releases/latest" target="_blank" rel="noreferrer">
                Releases ↗
              </a>
            </p>
            <div className="las-license-box">
              <pre>{licenseMarkdown || t.importSampleLicenseFallback}</pre>
            </div>
            <label className="las-checkbox">
              <input
                type="checkbox"
                checked={acceptedLicense}
                onChange={e => setAcceptedLicense(e.target.checked)}
                disabled={busy}
              />
              <span>{t.importAcceptLicensePrefix}<code>MODEL_LICENSE.md</code>{t.importAcceptLicenseSuffix}</span>
            </label>
            <div className="las-actions">
              <button className="las-btn-primary" disabled={busy || !acceptedLicense} onClick={() => void downloadSample()}>
                {busy ? t.importSampleBusyBtn : t.importSampleBtn}
              </button>
              <a className="las-btn-link" href={releaseUrl} target="_blank" rel="noreferrer">
                {t.importSampleManualLink}
              </a>
            </div>
          </div>
        )}

        {tab === 'create' && (
          <div className="las-stack">
            <div className="las-step-card">
              <h4>{t.importStep1Title}</h4>
              <p>{t.importStep1Desc}</p>
            </div>
            <div className="las-step-card">
              <h4>{t.importStep2Title}</h4>
              <div className="las-code-row">
                <code>cd toolkit &amp;&amp; uv sync &amp;&amp; uv run layered-toolkit --help</code>
                <button
                  className="mini"
                  onClick={() => copyText('toolkit', 'cd toolkit && uv sync && uv run layered-toolkit --help')}
                >
                  {copiedId === 'toolkit' ? t.importCopied : t.importCopy}
                </button>
              </div>
            </div>
            <div className="las-step-card">
              <h4>{t.importStep3Title}</h4>
              <div className="las-code-row">
                <code>npm run pack-model -- models/&lt;your-model&gt;</code>
                <button
                  className="mini"
                  onClick={() => copyText('pack', 'npm run pack-model -- models/<your-model>')}
                >
                  {copiedId === 'pack' ? t.importCopied : t.importCopy}
                </button>
              </div>
            </div>

            {prompts.length > 0 && (
              <div className="las-prompts-section">
                <div className="las-prompts-head">
                  <h4>{t.importPromptsHeading}</h4>
                  {guideMarkdown && (
                    <button
                      type="button"
                      className="mini"
                      onClick={() => copyText('guide', guideMarkdown)}
                    >
                      {copiedId === 'guide' ? t.importCopiedAll : t.importCopyAll}
                    </button>
                  )}
                </div>
                <div className="las-prompt-list">
                  {prompts.map(p => {
                    const mergedText =
                      p.needsConstraints && constraints
                        ? p.body.replace(/\[粘贴上方\s*STRICT CONSTRAINTS\]/i, constraints)
                        : p.body;
                    return (
                      <div key={p.id} className="las-prompt-card">
                        <div className="las-prompt-card-head">
                          <span className="las-prompt-title">{p.title}</span>
                          <div className="las-prompt-actions">
                            {p.needsConstraints && constraints && (
                              <button
                                type="button"
                                className="mini on"
                                onClick={() => copyText(`${p.id}-full`, mergedText)}
                              >
                                {copiedId === `${p.id}-full` ? t.importCopied : t.importCopyWithConstraints}
                              </button>
                            )}
                            <button
                              type="button"
                              className="mini"
                              onClick={() => copyText(p.id, p.body)}
                            >
                              {copiedId === p.id ? t.importCopied : t.importCopyPrompt}
                            </button>
                          </div>
                        </div>
                        <pre className="las-prompt-pre">{p.body}</pre>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {guideMarkdown && (
              <details className="las-guide-details">
                <summary>
                  {t.importFullGuideToggle}
                  <button
                    className="mini"
                    style={{ marginLeft: 10 }}
                    onClick={e => { e.preventDefault(); copyText('guide-raw', guideMarkdown); }}
                  >
                    {copiedId === 'guide-raw' ? t.importCopiedAll : t.importCopyAll}
                  </button>
                </summary>
                <pre className="las-guide-pre">{guideMarkdown}</pre>
              </details>
            )}
          </div>
        )}

        {status && <div className="las-banner-ok">{status}</div>}
        {error && <div className="las-banner-err">{error}</div>}
      </div>
    </div>
  );

  if (inline) {
    return <div className="las-onboarding-shell">{card}</div>;
  }

  return (
    <div className="las-modal-backdrop" onClick={onClose}>
      {card}
    </div>
  );
}
