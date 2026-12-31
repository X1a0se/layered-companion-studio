import { useEffect, useMemo, useState } from 'react';
import { I18N, type UiLanguage } from './i18n';
import { saveBlobAsFile } from '@platform-mobile';
import type {
  AffinityLevel,
  CharacterMemoryBook,
  DerivedCharacterMemory,
  EpisodeLeaf,
  ForestViewNode,
  LifeDetailTier,
  MemLifeDetail,
  MemPlan,
  MemSummaryNode,
  PlanKind,
  PlanOutcome,
  SharedPublicCard,
  WorldEventEntry,
} from '../memory/types';

interface HistoryEntry {
  id?: string;
  ts: string;
  user: string;
  assistant: string;
  omit?: boolean;
  index?: number;
}

interface HistoryPayload {
  characterId: string;
  characterName: string;
  total: number;
  entries: HistoryEntry[];
  unconsolidatedTurns?: number;
  dirtyLeaves?: number;
  book?: CharacterMemoryBook;
  derived?: DerivedCharacterMemory;
  forestView?: ForestViewNode[];
  shared?: {
    publicCard: SharedPublicCard;
    worldEvents: WorldEventEntry[];
  };
}

interface ChatHistoryModalProps {
  open: boolean;
  model: string;
  lang: UiLanguage;
  onClose: () => void;
  onConsolidate?: () => void;
}

type ModalTab = 'dialogue' | 'summaries' | 'details' | 'bonds';

const AFFINITY_OPTIONS: Array<{ val: AffinityLevel | null; label: string }> = [
  { val: null, label: '—' },
  { val: -2, label: '-2' },
  { val: -1, label: '-1' },
  { val: 0, label: '0' },
  { val: 1, label: '+1' },
  { val: 2, label: '+2' },
];

function formatTs(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortSpan(startIso: string, endIso: string): string {
  const s = formatTs(startIso);
  const e = formatTs(endIso || startIso);
  if (s === e) return s;
  if (s.slice(0, 10) === e.slice(0, 10)) return `${s}–${e.slice(11)}`;
  return `${s.slice(5)} ~ ${e.slice(5)}`;
}

export function ChatHistoryModal({ open, model, lang, onClose, onConsolidate }: ChatHistoryModalProps) {
  const t = I18N[lang];
  const [tab, setTab] = useState<ModalTab>('dialogue');
  const [data, setData] = useState<HistoryPayload | null>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [consolidatingMode, setConsolidatingMode] = useState<'incremental' | 'backfill_all' | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [replayingKey, setReplayingKey] = useState<string | null>(null);
  const [deletingIdx, setDeletingIdx] = useState<number | null>(null);

  // Summary forest UI state
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({});
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null);
  const [editingNodeText, setEditingNodeText] = useState('');

  // Life details & knowledge form state
  const [lifeSubjectFilter, setLifeSubjectFilter] = useState<'all' | 'user' | 'char'>('all');
  const [newLifeSubject, setNewLifeSubject] = useState<'user' | 'char'>('user');
  const [newLifeTier, setNewLifeTier] = useState<LifeDetailTier>('active');
  const [newLifeText, setNewLifeText] = useState('');
  const [newLifeAnchors, setNewLifeAnchors] = useState('');
  const [newLifeUntil, setNewLifeUntil] = useState('');
  const [editingLifeId, setEditingLifeId] = useState<string | null>(null);
  const [editingLifeText, setEditingLifeText] = useState('');
  const [editingLifeAnchors, setEditingLifeAnchors] = useState('');
  const [editingLifeUntil, setEditingLifeUntil] = useState('');

  const [newKnowText, setNewKnowText] = useState('');
  const [editingKnowId, setEditingKnowId] = useState<string | null>(null);
  const [editingKnowText, setEditingKnowText] = useState('');

  // Relationship & plans & shared state
  const [relRelation, setRelRelation] = useState('');
  const [relInner, setRelInner] = useState<AffinityLevel | null>(null);
  const [relOuter, setRelOuter] = useState<AffinityLevel | null>(null);
  const [relNote, setRelNote] = useState('');

  const [newPlanKind, setNewPlanKind] = useState<PlanKind>('promise');
  const [newPlanContent, setNewPlanContent] = useState('');
  const [newPlanTime, setNewPlanTime] = useState('');
  const [resolveReasons, setResolveReasons] = useState<Record<string, string>>({});

  const [pubNickname, setPubNickname] = useState('');
  const [pubTimezone, setPubTimezone] = useState('');
  const [pubNotes, setPubNotes] = useState('');

  const syncDerivedForms = (payload: HistoryPayload) => {
    const rel = payload.derived?.relationship;
    if (rel) {
      setRelRelation(rel.relation ?? '');
      setRelInner(rel.affinityInner ?? null);
      setRelOuter(rel.affinityOuter ?? null);
      setRelNote(rel.affinityNote ?? '');
    }
    const card = payload.shared?.publicCard;
    setPubNickname(card?.userNickname ?? '');
    setPubTimezone(card?.timezone ?? '');
    setPubNotes(card?.publicNotes ?? '');
  };

  const loadHistory = async () => {
    if (!model) return;
    setLoading(true);
    setError(null);
    try {
      const r = await fetch(`/__chat/${model}/history?limit=300`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as HistoryPayload;
      setData(d);
      syncDerivedForms(d);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!open) {
      setConfirmClear(false);
      setStatusMsg(null);
      setSelectedNodeIds([]);
      setEditingNodeId(null);
      return;
    }
    void loadHistory();
  }, [open, model]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const filtered = useMemo(() => {
    const entries = data?.entries ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      e => e.user.toLowerCase().includes(q) || e.assistant.toLowerCase().includes(q),
    );
  }, [data, query]);

  const turnIndexById = useMemo(() => {
    const map = new Map<string, number>();
    (data?.entries ?? []).forEach((e, i) => {
      if (e.id) map.set(e.id, (e.index ?? i) + 1);
    });
    return map;
  }, [data]);

  const leafById = useMemo(() => {
    const map = new Map<string, EpisodeLeaf>();
    for (const l of data?.book?.leaves ?? []) map.set(l.id, l);
    return map;
  }, [data]);

  const summaryById = useMemo(() => {
    const map = new Map<string, MemSummaryNode>();
    for (const s of data?.book?.summaries ?? []) map.set(s.id, s);
    return map;
  }, [data]);

  const reversedForestRoots = useMemo(() => {
    const roots = data?.forestView ?? [];
    return [...roots].reverse();
  }, [data]);

  if (!open) return null;

  const postMemoryAction = async (payload: Record<string, unknown>, toast?: string) => {
    setBusyAction(true);
    setError(null);
    setStatusMsg(null);
    try {
      const r = await fetch(`/__chat/${model}/memory`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify(payload),
      });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
      await loadHistory();
      setStatusMsg(toast || t.memActionDone);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

  const triggerConsolidate = async (mode: 'incremental' | 'backfill_all') => {
    if (consolidatingMode) return;
    setConsolidatingMode(mode);
    setError(null);
    setStatusMsg(t.memConsolidating);
    try {
      const r = await fetch(`/__chat/${model}/consolidate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({ mode, sync: true }),
      });
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      onConsolidate?.();
      await loadHistory();
      setStatusMsg(t.memActionDone);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setConsolidatingMode(null);
    }
  };

  const toggleOmitEntry = async (entry: HistoryEntry) => {
    if (typeof entry.index !== 'number' || busyAction) return;
    setBusyAction(true);
    setError(null);
    try {
      const r = await fetch(`/__chat/${model}/history/${entry.index}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-LAS-Chat': '1' },
        body: JSON.stringify({ omit: !entry.omit }),
      });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      await loadHistory();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  };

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
      const d = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !d.ok) setError(t.replayFailed(d.error || `HTTP ${r.status}`));
    } catch (e) {
      setError(t.replayFailed((e as Error).message));
    } finally {
      setReplayingKey(null);
    }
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
            `### ${formatTs(e.ts)}${e.omit ? ' [OMIT]' : ''}`,
            `- **${t.you}**: ${e.user}`,
            `- **${charName}**: ${e.assistant}`,
            '',
          ]),
        ];
        const blob = new Blob([lines.join('\n')], { type: 'text/markdown; charset=utf-8' });
        const savedPath = await saveBlobAsFile(blob, `${model}-chat-history.md`, 'text/markdown; charset=utf-8');
        if (savedPath) {
          setError(null);
          setStatusMsg(`已导出到：${savedPath}`);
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

  const toggleNodeSelect = (nodeId: string) => {
    setSelectedNodeIds(cur =>
      cur.includes(nodeId) ? cur.filter(id => id !== nodeId) : [...cur, nodeId],
    );
  };

  const formatTurnRange = (turnIds: string[]): string => {
    const nums = turnIds
      .map(id => turnIndexById.get(id))
      .filter((n): n is number => typeof n === 'number')
      .sort((a, b) => a - b);
    if (nums.length === 0) return '';
    return nums[0] === nums[nums.length - 1] ? `#${nums[0]}` : `#${nums[0]}–#${nums[nums.length - 1]}`;
  };

  const renderChildNode = (childId: string, depth: number) => {
    const leaf = leafById.get(childId);
    const sum = summaryById.get(childId);
    if (!leaf && !sum) return null;
    const isLeaf = Boolean(leaf);
    const nodeText = leaf ? leaf.text : sum!.text;
    const timeSpan = formatShortSpan(leaf ? leaf.timeStart : sum!.timeStart, leaf ? leaf.timeEnd : sum!.timeEnd);
    const childIds = sum?.childIds ?? [];
    const isExp = Boolean(expandedNodes[childId]);

    return (
      <div key={childId} className="las-forest-child" style={{ marginLeft: depth * 12 }}>
        <div className="las-forest-meta">
          <span className="las-badge">
            {isLeaf ? (leaf!.seed ? t.memNodeSeed : t.memNodeLeaf) : t.memNodeLevel(sum!.level)}
          </span>
          {leaf?.dirty && <span className="las-badge is-warn">{t.memNodeDirty}</span>}
          <span className="las-history-ts">{timeSpan}</span>
          {childIds.length > 0 && (
            <button
              type="button"
              className="mini"
              onClick={() => setExpandedNodes(m => ({ ...m, [childId]: !m[childId] }))}
            >
              {isExp ? t.memCollapseChildren : t.memExpandChildren(childIds.length)}
            </button>
          )}
        </div>
        <div className="las-forest-text">{nodeText}</div>
        {isExp && childIds.length > 0 && (
          <div className="las-forest-children">
            {childIds.map(cid => renderChildNode(cid, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  const charName = data?.characterName || model;
  const derived = data?.derived;
  const unconsolidated = data?.unconsolidatedTurns ?? 0;
  const dirtyLeaves = data?.dirtyLeaves ?? 0;
  const lifeDetails = (derived?.lifeDetails ?? []).filter(
    d => lifeSubjectFilter === 'all' || d.subject === lifeSubjectFilter,
  );
  const pinnedCount = (derived?.lifeDetails ?? []).filter(d => d.tier === 'pinned').length;
  const openPlans = (derived?.plans ?? []).filter(p => p.status === 'open');
  const resolvedPlans = (derived?.plans ?? []).filter(p => p.status === 'resolved');
  const worldEvents = data?.shared?.worldEvents ?? [];

  const addLifeDetail = () => {
    const text = newLifeText.trim();
    if (!text) return;
    const anchors = newLifeAnchors
      .split(/[,，、\s]+/)
      .map(s => s.trim())
      .filter(Boolean);
    void postMemoryAction({
      action: 'manualOp',
      op: {
        op: 'life.add',
        detail: {
          id: `detail_man_${Date.now()}`,
          subject: newLifeSubject,
          text,
          topics: [],
          anchors,
          tier: newLifeTier,
          ...(newLifeUntil.trim() ? { until: newLifeUntil.trim() } : {}),
          createdAt: new Date().toISOString(),
        },
      },
    }).then(() => {
      setNewLifeText('');
      setNewLifeAnchors('');
      setNewLifeUntil('');
    });
  };

  const saveLifeEdit = (detail: MemLifeDetail) => {
    const text = editingLifeText.trim();
    if (!text) return;
    const anchors = editingLifeAnchors
      .split(/[,，、\s]+/)
      .map(s => s.trim())
      .filter(Boolean);
    void postMemoryAction({
      action: 'manualOp',
      op: {
        op: 'life.update',
        targetId: detail.id,
        patch: {
          text,
          anchors,
          until: editingLifeUntil.trim() || null,
        },
      },
    }).then(() => setEditingLifeId(null));
  };

  const addKnowledge = () => {
    const text = newKnowText.trim();
    if (!text) return;
    const nowIso = new Date().toISOString();
    void postMemoryAction({
      action: 'manualOp',
      op: {
        op: 'knowledge.add',
        item: {
          id: `know_man_${Date.now()}`,
          text,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      },
    }).then(() => setNewKnowText(''));
  };

  const saveRelationship = () => {
    void postMemoryAction({
      action: 'manualOp',
      op: {
        op: 'relationship.patch',
        patch: {
          relation: relRelation.trim(),
          affinityInner: relInner,
          affinityOuter: relOuter,
          affinityNote: relNote.trim(),
        },
      },
    });
  };

  const addPlan = () => {
    const content = newPlanContent.trim();
    if (!content) return;
    void postMemoryAction({
      action: 'manualOp',
      op: {
        op: 'plan.add',
        plan: {
          id: `plan_man_${Date.now()}`,
          kind: newPlanKind,
          content,
          status: 'open',
          createdAt: new Date().toISOString(),
          ...(newPlanTime.trim() ? { targetTime: newPlanTime.trim() } : {}),
        },
      },
    }).then(() => {
      setNewPlanContent('');
      setNewPlanTime('');
    });
  };

  const resolvePlan = (plan: MemPlan, outcome: PlanOutcome) => {
    const reason = (resolveReasons[plan.id] ?? '').trim();
    void postMemoryAction({
      action: 'manualOp',
      op: {
        op: 'plan.resolve',
        targetId: plan.id,
        outcome,
        ...(reason ? { reason } : {}),
      },
    });
  };

  const savePublicCard = () => {
    void postMemoryAction({
      action: 'updateShared',
      publicCard: {
        userNickname: pubNickname.trim() || undefined,
        timezone: pubTimezone.trim() || undefined,
        publicNotes: pubNotes.trim() || undefined,
      },
    });
  };

  const deleteWorldEvent = (eventId: string) => {
    const next = worldEvents.filter(e => e.id !== eventId);
    void postMemoryAction({ action: 'updateShared', worldEvents: next });
  };

  return (
    <div className="las-modal-backdrop" onClick={onClose}>
      <div className="las-modal-card las-modal-wide las-ledger-modal" onClick={e => e.stopPropagation()}>
        <div className="las-modal-head">
          <div>
            <h2>{t.historyTitle} · {charName}</h2>
            <p className="las-modal-sub">{t.historySub}</p>
          </div>
          <button className="las-modal-close" onClick={onClose} aria-label={t.close}>×</button>
        </div>

        <div className="las-tabs las-ledger-tabs">
          <button className={tab === 'dialogue' ? 'on' : ''} onClick={() => setTab('dialogue')}>
            💬 {t.tabDialogue} ({data?.total ?? 0})
          </button>
          <button className={tab === 'summaries' ? 'on' : ''} onClick={() => setTab('summaries')}>
            {t.tabSummaries} ({data?.forestView?.length ?? 0})
          </button>
          <button className={tab === 'details' ? 'on' : ''} onClick={() => setTab('details')}>
            {t.tabDetails} ({(derived?.lifeDetails.length ?? 0) + (derived?.knowledge.length ?? 0)})
          </button>
          <button className={tab === 'bonds' ? 'on' : ''} onClick={() => setTab('bonds')}>
            {t.tabBonds} ({openPlans.length})
          </button>
        </div>

        <div className="las-modal-body">
          {/* ── Tab 1: Dialogue ── */}
          {tab === 'dialogue' && (
            <div className="las-stack">
              <div className="las-mem-health-bar">
                <span className="las-mem-health-text">
                  {unconsolidated > 0 || dirtyLeaves > 0
                    ? t.memHealthSummary(unconsolidated, dirtyLeaves)
                    : t.memHealthClean}
                </span>
                <div className="las-mem-health-actions">
                  <button
                    type="button"
                    className="las-btn-secondary"
                    disabled={Boolean(consolidatingMode) || loading}
                    onClick={() => void triggerConsolidate('incremental')}
                  >
                    🔄 {consolidatingMode === 'incremental' ? t.memConsolidating : t.consolidateMemory}
                  </button>
                  <button
                    type="button"
                    className="las-btn-secondary"
                    disabled={Boolean(consolidatingMode) || loading || (unconsolidated === 0 && dirtyLeaves === 0)}
                    onClick={() => void triggerConsolidate('backfill_all')}
                  >
                    {consolidatingMode === 'backfill_all' ? t.memConsolidating : t.memBackfillAll}
                  </button>
                </div>
              </div>

              <div className="las-inline-row" style={{ flexWrap: 'wrap' }}>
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

              {filtered.length === 0 ? (
                <div className="las-empty-box">{t.noHistory}</div>
              ) : (
                <div className="las-history-list">
                  {filtered.map((entry, idx) => {
                    const key = `${entry.id ?? entry.ts}-${entry.index ?? idx}`;
                    const isReplaying = replayingKey === key;
                    return (
                      <div key={key} className={`las-history-turn${entry.omit ? ' is-omitted' : ''}`}>
                        <div className="las-history-head">
                          <div className="las-history-head-left">
                            <span className="las-history-ts">
                              {typeof entry.index === 'number' ? `#${entry.index + 1} · ` : ''}
                              {formatTs(entry.ts)}
                            </span>
                            {entry.omit && <span className="las-badge is-omit">{t.memOmittedBadge}</span>}
                          </div>
                          <div className="las-history-head-actions">
                            {typeof entry.index === 'number' && (
                              <button
                                type="button"
                                className={`mini las-omit-btn${entry.omit ? ' on' : ''}`}
                                disabled={busyAction}
                                onClick={() => void toggleOmitEntry(entry)}
                              >
                                {entry.omit ? t.memUnomitBtn : t.memOmitBtn}
                              </button>
                            )}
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

          {/* ── Tab 2: Summary Forest ── */}
          {tab === 'summaries' && (
            <div className="las-stack">
              <div className="las-inline-row" style={{ flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <div className="las-inline-row">
                  <button
                    type="button"
                    className="las-btn-secondary"
                    disabled={selectedNodeIds.length < 2 || busyAction}
                    onClick={() => {
                      void postMemoryAction({ action: 'mergeNodes', nodeIds: selectedNodeIds }).then(() =>
                        setSelectedNodeIds([]),
                      );
                    }}
                  >
                    {busyAction && selectedNodeIds.length >= 2
                      ? t.memMerging
                      : t.memMergeSelected(selectedNodeIds.length)}
                  </button>
                  <button
                    type="button"
                    className="las-btn-secondary"
                    disabled={Boolean(consolidatingMode)}
                    onClick={() => void triggerConsolidate('incremental')}
                  >
                    🔄 {consolidatingMode ? t.memConsolidating : t.consolidateMemory}
                  </button>
                </div>
                <button className="las-btn-secondary" onClick={() => void loadHistory()} disabled={loading}>
                  {t.refresh}
                </button>
              </div>

              {reversedForestRoots.length === 0 ? (
                <div className="las-empty-box">{t.memForestEmpty}</div>
              ) : (
                <div className="las-forest-list">
                  {reversedForestRoots.map(node => {
                    const isExpanded = Boolean(expandedNodes[node.id]);
                    const isEditing = editingNodeId === node.id;
                    const isChecked = selectedNodeIds.includes(node.id);
                    const turnRange = formatTurnRange(node.turnIds);
                    const childIds = node.childIds ?? [];
                    const leafObj = node.kind === 'leaf' ? leafById.get(node.id) : undefined;

                    return (
                      <div key={node.id} className={`las-forest-card${isChecked ? ' is-selected' : ''}`}>
                        <div className="las-forest-card-head">
                          <label className="las-forest-check">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleNodeSelect(node.id)}
                            />
                            <span className={`las-badge${node.level > 0 ? ' is-accent' : ''}`}>
                              {node.seed
                                ? t.memNodeSeed
                                : node.level > 0
                                  ? t.memNodeLevel(node.level)
                                  : t.memNodeLeaf}
                            </span>
                          </label>
                          {turnRange && <span className="las-badge">{turnRange}</span>}
                          {(node.dirty || leafObj?.dirty) && (
                            <span className="las-badge is-warn">{t.memNodeDirty}</span>
                          )}
                          <span className="las-history-ts" style={{ marginLeft: 'auto' }}>
                            {formatShortSpan(node.timeStart, node.timeEnd)}
                          </span>
                        </div>

                        {isEditing ? (
                          <div className="las-stack" style={{ gap: 6 }}>
                            <textarea
                              rows={3}
                              className="las-textarea"
                              value={editingNodeText}
                              onChange={e => setEditingNodeText(e.target.value)}
                            />
                            <div className="las-inline-row">
                              <button
                                type="button"
                                className="las-btn-primary"
                                disabled={busyAction}
                                onClick={() => {
                                  void postMemoryAction({
                                    action: 'editNode',
                                    nodeId: node.id,
                                    text: editingNodeText,
                                  }).then(() => setEditingNodeId(null));
                                }}
                              >
                                {t.memSave}
                              </button>
                              <button
                                type="button"
                                className="las-btn-secondary"
                                onClick={() => setEditingNodeId(null)}
                              >
                                {t.cancel}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="las-forest-text">{node.text}</div>
                        )}

                        {leafObj && (leafObj.anchors.length > 0 || leafObj.topics.length > 0) && (
                          <div className="las-chip-row">
                            {leafObj.topics.map(tp => (
                              <span key={`t-${tp}`} className="las-chip is-topic">#{tp}</span>
                            ))}
                            {leafObj.anchors.map(ac => (
                              <span key={`a-${ac}`} className="las-chip">{ac}</span>
                            ))}
                          </div>
                        )}

                        <div className="las-forest-actions">
                          {childIds.length > 0 && (
                            <button
                              type="button"
                              className="mini"
                              onClick={() => setExpandedNodes(m => ({ ...m, [node.id]: !m[node.id] }))}
                            >
                              {isExpanded ? t.memCollapseChildren : t.memExpandChildren(childIds.length)}
                            </button>
                          )}
                          {!isEditing && (
                            <button
                              type="button"
                              className="mini"
                              onClick={() => {
                                setEditingNodeId(node.id);
                                setEditingNodeText(node.text);
                              }}
                            >
                              {t.memEdit}
                            </button>
                          )}
                          <button
                            type="button"
                            className="mini las-history-del"
                            disabled={busyAction}
                            onClick={() => void postMemoryAction({ action: 'deleteNode', nodeId: node.id })}
                          >
                            {t.memDelete}
                          </button>
                        </div>

                        {isExpanded && childIds.length > 0 && (
                          <div className="las-forest-children">
                            {childIds.map(cid => renderChildNode(cid, 1))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ── Tab 3: Life Details & Epistemic Boundary ── */}
          {tab === 'details' && (
            <div className="las-stack">
              <div className="las-step-card">
                <div className="las-ledger-sec-head">
                  <h4>{t.memLifeTitle} ({pinnedCount}/5 {t.memTierPinned})</h4>
                  <div className="las-seg-group">
                    {(['all', 'user', 'char'] as const).map(f => (
                      <button
                        key={f}
                        type="button"
                        className={`mini${lifeSubjectFilter === f ? ' on' : ''}`}
                        onClick={() => setLifeSubjectFilter(f)}
                      >
                        {f === 'all' ? 'ALL' : f === 'user' ? t.memLifeUser : t.memLifeChar}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="las-ledger-form-grid">
                  <select
                    className="las-select"
                    value={newLifeSubject}
                    onChange={e => setNewLifeSubject(e.target.value as 'user' | 'char')}
                  >
                    <option value="user">{t.memLifeUser}</option>
                    <option value="char">{t.memLifeChar}</option>
                  </select>
                  <select
                    className="las-select"
                    value={newLifeTier}
                    onChange={e => setNewLifeTier(e.target.value as LifeDetailTier)}
                  >
                    <option value="pinned">{t.memTierPinned}</option>
                    <option value="active">{t.memTierActive}</option>
                    <option value="archive">{t.memTierArchive}</option>
                  </select>
                  <input
                    type="date"
                    className="las-input"
                    title={t.memLifeUntilLabel}
                    value={newLifeUntil}
                    onChange={e => setNewLifeUntil(e.target.value)}
                  />
                </div>
                <div className="las-inline-row" style={{ flexWrap: 'wrap' }}>
                  <input
                    type="text"
                    className="las-search-input"
                    value={newLifeText}
                    onChange={e => setNewLifeText(e.target.value)}
                    placeholder={t.memLifeAddPlaceholder}
                  />
                  <input
                    type="text"
                    className="las-input"
                    style={{ minWidth: 160 }}
                    value={newLifeAnchors}
                    onChange={e => setNewLifeAnchors(e.target.value)}
                    placeholder={t.memLifeAnchorsPlaceholder}
                  />
                  <button
                    type="button"
                    className="las-btn-primary"
                    disabled={busyAction || !newLifeText.trim()}
                    onClick={addLifeDetail}
                  >
                    {t.memAddBtn}
                  </button>
                </div>

                <div className="las-ledger-cards">
                  {lifeDetails.map(d => {
                    const isEdit = editingLifeId === d.id;
                    return (
                      <div key={d.id} className={`las-ledger-item tier-${d.tier}`}>
                        <div className="las-ledger-item-head">
                          <span className="las-badge">
                            {d.subject === 'char' ? t.memLifeChar : t.memLifeUser}
                          </span>
                          <div className="las-seg-group">
                            {(['pinned', 'active', 'archive'] as const).map(tier => (
                              <button
                                key={tier}
                                type="button"
                                className={`mini${d.tier === tier ? ' on' : ''}`}
                                disabled={busyAction}
                                onClick={() =>
                                  void postMemoryAction({
                                    action: 'manualOp',
                                    op: { op: 'life.update', targetId: d.id, patch: { tier } },
                                  })
                                }
                              >
                                {tier === 'pinned'
                                  ? t.memTierPinned
                                  : tier === 'active'
                                    ? t.memTierActive
                                    : t.memTierArchive}
                              </button>
                            ))}
                          </div>
                          {d.until && <span className="las-history-ts">{t.memLifeUntilLabel}: {d.until.slice(0, 10)}</span>}
                        </div>

                        {isEdit ? (
                          <div className="las-stack" style={{ gap: 6 }}>
                            <input
                              type="text"
                              className="las-input"
                              value={editingLifeText}
                              onChange={e => setEditingLifeText(e.target.value)}
                            />
                            <div className="las-inline-row">
                              <input
                                type="text"
                                className="las-input"
                                value={editingLifeAnchors}
                                onChange={e => setEditingLifeAnchors(e.target.value)}
                                placeholder={t.memLifeAnchorsPlaceholder}
                              />
                              <input
                                type="date"
                                className="las-input"
                                value={editingLifeUntil}
                                onChange={e => setEditingLifeUntil(e.target.value)}
                              />
                              <button type="button" className="las-btn-primary" onClick={() => saveLifeEdit(d)}>
                                {t.memSave}
                              </button>
                              <button type="button" className="las-btn-secondary" onClick={() => setEditingLifeId(null)}>
                                {t.cancel}
                              </button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="las-forest-text">{d.text}</div>
                            {d.anchors.length > 0 && (
                              <div className="las-chip-row">
                                {d.anchors.map(a => <span key={a} className="las-chip">{a}</span>)}
                              </div>
                            )}
                            <div className="las-forest-actions">
                              <button
                                type="button"
                                className="mini"
                                onClick={() => {
                                  setEditingLifeId(d.id);
                                  setEditingLifeText(d.text);
                                  setEditingLifeAnchors(d.anchors.join(', '));
                                  setEditingLifeUntil(d.until?.slice(0, 10) ?? '');
                                }}
                              >
                                {t.memEdit}
                              </button>
                              <button
                                type="button"
                                className="mini las-history-del"
                                disabled={busyAction}
                                onClick={() =>
                                  void postMemoryAction({
                                    action: 'manualOp',
                                    op: { op: 'life.remove', targetId: d.id },
                                  })
                                }
                              >
                                {t.memDelete}
                              </button>
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="las-step-card">
                <h4>{t.memKnowledgeTitle}</h4>
                <p className="las-desc">{t.memKnowledgeHint}</p>
                <div className="las-inline-row">
                  <input
                    type="text"
                    className="las-search-input"
                    value={newKnowText}
                    onChange={e => setNewKnowText(e.target.value)}
                    placeholder={t.memKnowledgeAddPlaceholder}
                  />
                  <button
                    type="button"
                    className="las-btn-primary"
                    disabled={busyAction || !newKnowText.trim()}
                    onClick={addKnowledge}
                  >
                    {t.memAddBtn}
                  </button>
                </div>

                <div className="las-ledger-cards">
                  {(derived?.knowledge ?? []).map(k => {
                    const isEdit = editingKnowId === k.id;
                    return (
                      <div key={k.id} className="las-ledger-item">
                        {isEdit ? (
                          <div className="las-inline-row">
                            <input
                              type="text"
                              className="las-search-input"
                              value={editingKnowText}
                              onChange={e => setEditingKnowText(e.target.value)}
                            />
                            <button
                              type="button"
                              className="las-btn-primary"
                              disabled={busyAction}
                              onClick={() => {
                                void postMemoryAction({
                                  action: 'manualOp',
                                  op: { op: 'knowledge.update', targetId: k.id, text: editingKnowText },
                                }).then(() => setEditingKnowId(null));
                              }}
                            >
                              {t.memSave}
                            </button>
                            <button type="button" className="las-btn-secondary" onClick={() => setEditingKnowId(null)}>
                              {t.cancel}
                            </button>
                          </div>
                        ) : (
                          <div className="las-inline-row" style={{ justifyContent: 'space-between' }}>
                            <span className="las-forest-text">{k.text}</span>
                            <div className="las-inline-row" style={{ flexShrink: 0 }}>
                              <button
                                type="button"
                                className="mini"
                                onClick={() => {
                                  setEditingKnowId(k.id);
                                  setEditingKnowText(k.text);
                                }}
                              >
                                {t.memEdit}
                              </button>
                              <button
                                type="button"
                                className="mini las-history-del"
                                disabled={busyAction}
                                onClick={() =>
                                  void postMemoryAction({
                                    action: 'manualOp',
                                    op: { op: 'knowledge.remove', targetId: k.id },
                                  })
                                }
                              >
                                {t.memDelete}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* ── Tab 4: Bonds, Plans, & Shared ── */}
          {tab === 'bonds' && (
            <div className="las-stack">
              <div className="las-step-card">
                <h4>{t.memRelTitle}</h4>
                <div className="las-rel-grid">
                  <label className="las-field">
                    <span>{t.memRelRelationLabel}</span>
                    <input
                      type="text"
                      className="las-input"
                      value={relRelation}
                      onChange={e => setRelRelation(e.target.value)}
                      placeholder={t.memRelRelationPh}
                    />
                  </label>
                  <div className="las-field">
                    <span>{t.memRelInnerLabel}</span>
                    <div className="las-affinity-bar">
                      {AFFINITY_OPTIONS.map(opt => (
                        <button
                          key={`in-${String(opt.val)}`}
                          type="button"
                          className={`mini${relInner === opt.val ? ' on' : ''}`}
                          onClick={() => setRelInner(opt.val)}
                        >
                          {opt.val === null ? t.memRelUnknown : opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="las-field">
                    <span>{t.memRelOuterLabel}</span>
                    <div className="las-affinity-bar">
                      {AFFINITY_OPTIONS.map(opt => (
                        <button
                          key={`out-${String(opt.val)}`}
                          type="button"
                          className={`mini${relOuter === opt.val ? ' on' : ''}`}
                          onClick={() => setRelOuter(opt.val)}
                        >
                          {opt.val === null ? t.memRelUnknown : opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="las-field">
                    <span>{t.memRelNoteLabel}</span>
                    <input
                      type="text"
                      className="las-input"
                      value={relNote}
                      onChange={e => setRelNote(e.target.value)}
                      placeholder={t.memRelNotePh}
                    />
                  </label>
                </div>
                <div className="las-inline-row" style={{ marginTop: 8 }}>
                  <button type="button" className="las-btn-primary" disabled={busyAction} onClick={saveRelationship}>
                    {t.memSave}
                  </button>
                </div>

                <div className="las-focus-box">
                  <div className="las-ledger-sec-head">
                    <strong>{t.memFocusTitle}</strong>
                    {derived?.dialogueFocus && (
                      <button
                        type="button"
                        className="mini"
                        disabled={busyAction}
                        onClick={() =>
                          void postMemoryAction({
                            action: 'manualOp',
                            op: { op: 'focus.set', focus: null },
                          })
                        }
                      >
                        {t.memFocusClear}
                      </button>
                    )}
                  </div>
                  {derived?.dialogueFocus ? (
                    <div className="las-forest-text">
                      {derived.dialogueFocus.vibe}
                      {derived.dialogueFocus.emotionalTone ? ` · ${derived.dialogueFocus.emotionalTone}` : ''}
                      {derived.dialogueFocus.unresolvedTopic
                        ? ` ｜ ${derived.dialogueFocus.unresolvedTopic}`
                        : ''}
                    </div>
                  ) : (
                    <div className="las-history-ts">{t.memFocusEmpty}</div>
                  )}
                </div>
              </div>

              <div className="las-step-card">
                <h4>{t.memPlansTitle}</h4>
                <div className="las-inline-row" style={{ flexWrap: 'wrap' }}>
                  <select
                    className="las-select"
                    value={newPlanKind}
                    onChange={e => setNewPlanKind(e.target.value as PlanKind)}
                  >
                    <option value="promise">{t.memPlanKindPromise}</option>
                    <option value="followup">{t.memPlanKindFollowup}</option>
                  </select>
                  <input
                    type="text"
                    className="las-search-input"
                    value={newPlanContent}
                    onChange={e => setNewPlanContent(e.target.value)}
                    placeholder={t.memPlanAddPh}
                  />
                  <input
                    type="text"
                    className="las-input"
                    style={{ minWidth: 140 }}
                    value={newPlanTime}
                    onChange={e => setNewPlanTime(e.target.value)}
                    placeholder={t.memPlanTimePh}
                  />
                  <button
                    type="button"
                    className="las-btn-primary"
                    disabled={busyAction || !newPlanContent.trim()}
                    onClick={addPlan}
                  >
                    {t.memAddBtn}
                  </button>
                </div>

                <div className="las-plan-group">
                  <div className="las-plan-subhead">{t.memPlansOpen} ({openPlans.length})</div>
                  {openPlans.map(p => (
                    <div key={p.id} className="las-ledger-item">
                      <div className="las-ledger-item-head">
                        <span className="las-badge is-accent">
                          {p.kind === 'promise' ? t.memPlanKindPromise : t.memPlanKindFollowup}
                        </span>
                        {p.targetTime && <span className="las-history-ts">{p.targetTime}</span>}
                      </div>
                      <div className="las-forest-text">{p.content}</div>
                      <div className="las-inline-row" style={{ flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="las-input"
                          style={{ flex: 1, minWidth: 140 }}
                          value={resolveReasons[p.id] ?? ''}
                          onChange={e => setResolveReasons(r => ({ ...r, [p.id]: e.target.value }))}
                          placeholder={t.memPlanReasonPh}
                        />
                        <button type="button" className="mini" disabled={busyAction} onClick={() => resolvePlan(p, 'done')}>
                          ✅ {t.memPlanDone}
                        </button>
                        <button type="button" className="mini" disabled={busyAction} onClick={() => resolvePlan(p, 'cancelled')}>
                          🚫 {t.memPlanCancelled}
                        </button>
                        <button type="button" className="mini" disabled={busyAction} onClick={() => resolvePlan(p, 'failed')}>
                          ⚠️ {t.memPlanFailed}
                        </button>
                        <button
                          type="button"
                          className="mini las-history-del"
                          disabled={busyAction}
                          onClick={() =>
                            void postMemoryAction({
                              action: 'manualOp',
                              op: { op: 'plan.remove', targetId: p.id },
                            })
                          }
                        >
                          {t.memDelete}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {resolvedPlans.length > 0 && (
                  <div className="las-plan-group">
                    <div className="las-plan-subhead">{t.memPlansResolved} ({resolvedPlans.length})</div>
                    {resolvedPlans.map(p => (
                      <div key={p.id} className="las-ledger-item is-resolved">
                        <div className="las-ledger-item-head">
                          <span className="las-badge">
                            {p.outcome === 'cancelled'
                              ? t.memPlanCancelled
                              : p.outcome === 'failed'
                                ? t.memPlanFailed
                                : t.memPlanDone}
                          </span>
                          <span className="las-forest-text" style={{ flex: 1 }}>{p.content}</span>
                          <button
                            type="button"
                            className="mini"
                            disabled={busyAction}
                            onClick={() =>
                              void postMemoryAction({
                                action: 'manualOp',
                                op: { op: 'plan.reopen', targetId: p.id },
                              })
                            }
                          >
                            {t.memPlanReopen}
                          </button>
                          <button
                            type="button"
                            className="mini las-history-del"
                            disabled={busyAction}
                            onClick={() =>
                              void postMemoryAction({
                                action: 'manualOp',
                                op: { op: 'plan.remove', targetId: p.id },
                              })
                            }
                          >
                            {t.memDelete}
                          </button>
                        </div>
                        {p.resolvedReason && <div className="las-history-ts">{p.resolvedReason}</div>}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <details className="las-step-card las-shared-details">
                <summary>{t.memSharedSectionTitle} ({worldEvents.length})</summary>
                <div className="las-stack" style={{ marginTop: 10 }}>
                  <div className="las-desc">{t.memPublicCardTitle}</div>
                  <div className="las-inline-row" style={{ flexWrap: 'wrap' }}>
                    <input
                      type="text"
                      className="las-input"
                      value={pubNickname}
                      onChange={e => setPubNickname(e.target.value)}
                      placeholder={t.memPublicNicknamePh}
                    />
                    <input
                      type="text"
                      className="las-input"
                      value={pubTimezone}
                      onChange={e => setPubTimezone(e.target.value)}
                      placeholder={t.memPublicTimezonePh}
                    />
                    <input
                      type="text"
                      className="las-search-input"
                      value={pubNotes}
                      onChange={e => setPubNotes(e.target.value)}
                      placeholder={t.memPublicNotesPh}
                    />
                    <button type="button" className="las-btn-primary" disabled={busyAction} onClick={savePublicCard}>
                      {t.memSave}
                    </button>
                  </div>

                  {worldEvents.length === 0 ? (
                    <div className="las-history-ts">{t.memWorldEventsEmpty}</div>
                  ) : (
                    <div className="las-ledger-cards">
                      {worldEvents.map(ev => (
                        <div key={ev.id} className="las-ledger-item">
                          <div className="las-inline-row" style={{ justifyContent: 'space-between' }}>
                            <div>
                              <span className="las-badge" style={{ marginRight: 6 }}>{ev.sourceCharName}</span>
                              <span className="las-forest-text">{ev.text}</span>
                            </div>
                            <button
                              type="button"
                              className="mini las-history-del"
                              disabled={busyAction}
                              onClick={() => deleteWorldEvent(ev.id)}
                            >
                              {t.memDelete}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            </div>
          )}

          {statusMsg && <div className="las-banner-ok">{statusMsg}</div>}
          {error && <div className="las-banner-err">{error}</div>}
        </div>

        <div className="las-modal-foot">
          <div style={{ flex: 1 }} />
          <button className="las-btn-primary" onClick={onClose}>
            {t.close}
          </button>
        </div>
      </div>
    </div>
  );
}
