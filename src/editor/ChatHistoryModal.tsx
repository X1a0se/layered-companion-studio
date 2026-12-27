import { useEffect, useMemo, useState } from 'react';
import { I18N, type UiLanguage } from './i18n';
import { saveBlobAsFile } from '../mobile/native-plugin';

interface HistoryEntry {
  ts: string;
  user: string;
  assistant: string;
  index?: number;
}

interface MemoryDraft {
  userProfile: string;
  worldEvents: string;
  charMemory: string;
}

interface HistoryPayload {
  characterId: string;
  characterName: string;
  total: number;
  entries: HistoryEntry[];
  memory: MemoryDraft;
}

interface ChatHistoryModalProps {
  open: boolean;
  model: string;
  lang: UiLanguage;
  onClose: () => void;
  onConsolidate?: () => void;
}

function formatTs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ChatHistoryModal({ open, model, lang, onClose, onConsolidate }: ChatHistoryModalProps) {
  const t = I18N[lang];
  const [tab, setTab] = useState<'dialogue' | 'memory'>('dialogue');
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [draft, setDraft] = useState<MemoryDraft>({ charMemory: '', userProfile: '', worldEvents: '' });
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [savingMem, setSavingMem] = useState(false);
  const [memStatus, setMemStatus] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [replayingKey, setReplayingKey] = useState<string | null>(null);
  const [deletingIdx, setDeletingIdx] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async () => {
    if (!model) return;
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/__chat/${model}/history?limit=300`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as HistoryPayload;
      setData(d);
      setDraft({
        charMemory: d.memory?.charMemory ?? '',
        userProfile: d.memory?.userProfile ?? '',
        worldEvents: d.memory?.worldEvents ?? '',
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setMemStatus(null);
      return;
    }
    void loadHistory();
  }, [open, model]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = useMemo(() => {
    const entries = data?.entries ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(e =>
      e.user.toLowerCase().includes(q) || e.assistant.toLowerCase().includes(q),
    );
  }, [data, query]);

  const dirtyChar = data !== null && draft.charMemory !== (data.memory?.charMemory ?? '');
  const dirtyUser = data !== null && draft.userProfile !== (data.memory?.userProfile ?? '');
  const dirtyWorld = data !== null && draft.worldEvents !== (data.memory?.worldEvents ?? '');
  const isDirty = dirtyChar || dirtyUser || dirtyWorld;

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

  const deleteSingleEntry = async (entry: HistoryEntry) => {
    if (typeof entry.index !== 'number' || deletingIdx !== null) return;
    setDeletingIdx(entry.index);
    setError(null);
    try {
      const r = await fetch(`/__chat/${model}/history/${entry.index}`, {
        method: 'DELETE',
        headers: { 'X-LAS-Chat': '1' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await loadHistory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDeletingIdx(null);
    }
  };

  const replayLine = async (entry: HistoryEntry, key: string) => {
    const text = entry.assistant.trim();
    if (!text || replayingKey !== null) return;
    setReplayingKey(key);
    setError(null);
    try {
      const r = await fetch(`/__persona/${model}/preview-voice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({
          text,
          speaker: data?.characterName || model,
          userText: entry.user,
        }),
      });
      const d = await r.json().catch(() => ({})) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) {
        setError(t.replayFailed(d.error || `HTTP ${r.status}`));
      }
    } catch (e) {
      setError(t.replayFailed((e as Error).message));
    } finally {
      setReplayingKey(null);
    }
  };

  const saveMemory = async () => {
    if (!model || savingMem) return;
    setSavingMem(true);
    setError(null);
    setMemStatus(t.saving);
    try {
      const r = await fetch(`/__chat/${model}/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify(draft),
      });
      const res = await r.json().catch(() => ({})) as { ok?: boolean; memory?: MemoryDraft; error?: string };
      if (!r.ok || !res.ok || !res.memory) {
        setError(res.error || t.saveFailed(`HTTP ${r.status}`));
        setMemStatus(null);
        return;
      }
      setData(cur => (cur ? { ...cur, memory: res.memory! } : cur));
      setDraft(res.memory);
      setMemStatus(t.memSavedToast);
    } catch (e) {
      setError(t.saveFailed((e as Error).message));
      setMemStatus(null);
    } finally {
      setSavingMem(false);
    }
  };

  const discardMemoryChanges = () => {
    if (!data) return;
    setDraft({
      charMemory: data.memory?.charMemory ?? '',
      userProfile: data.memory?.userProfile ?? '',
      worldEvents: data.memory?.worldEvents ?? '',
    });
    setMemStatus(null);
    setError(null);
  };

  const exportMarkdown = () => {
    void (async () => {
      try {
        const entries = data?.entries ?? [];
        const charName = data?.characterName || model;
        const lines = [
          `# ${charName} — ${t.tabDialogue}`,
          '',
          ...entries.flatMap(e => [
            `### ${formatTs(e.ts)}`,
            `- **${t.you}**: ${e.user}`,
            `- **${charName}**: ${e.assistant}`,
            '',
          ]),
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/markdown; charset=utf-8' });
        const savedPath = await saveBlobAsFile(blob, `${model}-chat-history.md`, 'text/markdown; charset=utf-8');
        if (savedPath) {
          setError(null);
          setMemStatus(`已导出到：${savedPath}`);
        }
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  };

  const clearHistory = async () => {
    if (!confirmClear) {
      setConfirmClear(true);
      return;
    }
    try {
      const r = await fetch(`/__chat/${model}/history`, {
        method: 'DELETE',
        headers: { 'X-LAS-Chat': '1' },
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      setConfirmClear(false);
      await loadHistory();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const charName = data?.characterName || model;

  return (
    <div className="las-modal-backdrop" onClick={requestClose}>
      <div className="las-modal-card las-modal-wide" onClick={e => e.stopPropagation()}>
        <div className="las-modal-head">
          <div>
            <h2>{t.historyTitle} · {charName}</h2>
            <p className="las-modal-sub">{t.historySub}</p>
          </div>
          <button className="las-modal-close" onClick={requestClose} aria-label={t.close}>×</button>
        </div>

        <div className="las-tabs">
          <button className={tab === 'dialogue' ? 'on' : ''} onClick={() => setTab('dialogue')}>
            {t.tabDialogue} ({data?.total ?? 0})
          </button>
          <button className={tab === 'memory' ? 'on' : ''} onClick={() => setTab('memory')}>
            🧠 {t.tabMemory}{isDirty ? ' •' : ''}
          </button>
        </div>

        <div className="las-modal-body">
          {tab === 'dialogue' && (
            <div className="las-stack">
              <div className="las-inline-row">
                <input
                  type="text"
                  className="las-search-input"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                />
                <button className="las-btn-secondary" onClick={() => void loadHistory()} disabled={loading}>
                  {t.refresh}
                </button>
                <button className="las-btn-secondary" onClick={exportMarkdown} disabled={!data?.entries.length}>
                  {t.exportMd}
                </button>
                <button
                  className="las-btn-secondary"
                  onClick={() => void clearHistory()}
                  disabled={!data?.entries.length}
                >
                  {confirmClear ? t.confirmClear : t.clearHistory}
                </button>
              </div>

              {memStatus && <div className="las-banner-ok">{memStatus}</div>}

              {filtered.length === 0 ? (
                <div className="las-empty-box">{t.noHistory}</div>
              ) : (
                <div className="las-history-list">
                  {filtered.map((entry, idx) => {
                    const key = `${entry.ts}-${entry.index ?? idx}`;
                    const isReplaying = replayingKey === key;
                    return (
                      <div key={key} className="las-history-turn">
                        <div className="las-history-head">
                          <div className="las-history-ts">{formatTs(entry.ts)}</div>
                          {typeof entry.index === 'number' && (
                            <button
                              type="button"
                              className="mini las-history-del"
                              disabled={deletingIdx === entry.index}
                              title={t.deleteTurn}
                              onClick={() => void deleteSingleEntry(entry)}
                            >
                              {t.deleteTurn}
                            </button>
                          )}
                        </div>
                        <div className="las-bubble is-user">
                          <span className="las-bubble-who">{t.you}</span>
                          <div className="las-bubble-text">{entry.user}</div>
                        </div>
                        <div className="las-bubble is-char">
                          <div className="las-bubble-head">
                            <span className="las-bubble-who">{charName}</span>
                            <button
                              type="button"
                              className="mini las-replay-btn"
                              disabled={replayingKey !== null}
                              onClick={() => void replayLine(entry, key)}
                            >
                              {isReplaying ? t.replayingVoice : t.replayVoice}
                            </button>
                          </div>
                          <div className="las-bubble-text">{entry.assistant}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'memory' && (
            <div className="las-stack">
              <div className="las-inline-row" style={{ alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span className="las-desc" style={{ margin: 0, flex: 1 }}>{t.memEditHint}</span>
                <button className="las-btn-secondary" onClick={() => void loadHistory()} disabled={loading || savingMem}>
                  {t.refresh}
                </button>
                {onConsolidate && (
                  <button
                    className="las-btn-secondary"
                    disabled={savingMem}
                    onClick={() => { onConsolidate(); setTimeout(() => void loadHistory(), 3500); }}
                  >
                    🔄 {t.consolidateMemory}
                  </button>
                )}
              </div>

              <div className="las-step-card">
                <h4>
                  {t.memCharTitle}
                  {dirtyChar && <span className="las-badge" style={{ marginLeft: 8 }}>{t.memUnsavedBadge}</span>}
                </h4>
                <textarea
                  rows={7}
                  className="las-textarea las-mono"
                  value={draft.charMemory}
                  disabled={loading || savingMem}
                  onChange={e => { setDraft(d => ({ ...d, charMemory: e.target.value })); setMemStatus(null); }}
                />
              </div>

              <div className="las-step-card">
                <h4>
                  {t.memUserTitle}
                  {dirtyUser && <span className="las-badge" style={{ marginLeft: 8 }}>{t.memUnsavedBadge}</span>}
                </h4>
                <textarea
                  rows={6}
                  className="las-textarea las-mono"
                  value={draft.userProfile}
                  disabled={loading || savingMem}
                  onChange={e => { setDraft(d => ({ ...d, userProfile: e.target.value })); setMemStatus(null); }}
                />
              </div>

              <div className="las-step-card">
                <h4>
                  {t.memWorldTitle}
                  {dirtyWorld && <span className="las-badge" style={{ marginLeft: 8 }}>{t.memUnsavedBadge}</span>}
                </h4>
                <textarea
                  rows={6}
                  className="las-textarea las-mono"
                  value={draft.worldEvents}
                  disabled={loading || savingMem}
                  onChange={e => { setDraft(d => ({ ...d, worldEvents: e.target.value })); setMemStatus(null); }}
                />
              </div>

              {memStatus && <div className="las-banner-ok">{memStatus}</div>}
            </div>
          )}

          {error && <div className="las-banner-err">{error}</div>}
        </div>

        <div className="las-modal-foot">
          {tab === 'memory' && isDirty && (
            <button className="las-btn-secondary" disabled={savingMem} onClick={discardMemoryChanges}>
              {t.memDiscardBtn}
            </button>
          )}
          <div style={{ flex: 1 }} />
          {tab === 'memory' && (
            <button className="las-btn-primary" disabled={!isDirty || savingMem} onClick={() => void saveMemory()}>
              {savingMem ? t.saving : t.memSaveBtn}
            </button>
          )}
          <button className={tab === 'memory' ? 'las-btn-secondary' : 'las-btn-primary'} onClick={requestClose}>
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
