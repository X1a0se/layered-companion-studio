// Pure TypeScript data model for Pure-Dialogue Long-Term Memory System v2.
// Zero Node.js dependencies — shared verbatim by desktop server and Android mobile backend.

export const MEMORY_BOOK_VERSION = 2 as const;

export interface HistoryTurn {
  id: string;
  ts: string;
  user: string;
  assistant: string;
  omit?: boolean;
}

export type AffinityLevel = -2 | -1 | 0 | 1 | 2;

export interface RelationshipSnapshot {
  relation: string;
  affinityInner: AffinityLevel | null;
  affinityOuter: AffinityLevel | null;
  affinityNote: string;
}

export interface DialogueFocus {
  vibe: string;
  emotionalTone?: string;
  unresolvedTopic?: string;
  updatedAt: string;
}

export type LifeDetailTier = 'pinned' | 'active' | 'archive';

export interface MemLifeDetail {
  id: string;
  subject: 'user' | 'char';
  text: string;
  topics: string[];
  anchors: string[];
  tier: LifeDetailTier;
  /** Optional ISO date/datetime after which an `active` detail stops being injected automatically. */
  until?: string;
  createdAt: string;
}

export type PlanKind = 'promise' | 'followup';
export type PlanOutcome = 'done' | 'cancelled' | 'failed';

export interface MemPlan {
  id: string;
  kind: PlanKind;
  content: string;
  status: 'open' | 'resolved';
  createdAt: string;
  targetTime?: string;
  resolvedAt?: string;
  outcome?: PlanOutcome;
  resolvedReason?: string;
}

export interface MemKnowledge {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface StoredLifeDetailAdd {
  id: string;
  subject: 'user' | 'char';
  text: string;
  topics: string[];
  anchors: string[];
  tier: LifeDetailTier;
  until?: string;
  createdAt?: string;
}

export interface StoredLifeDetailUpdate {
  id: string;
  text?: string;
  topics?: string[];
  anchors?: string[];
  tier?: LifeDetailTier;
  until?: string | null;
}

export interface StoredPlanAdd {
  id: string;
  kind: PlanKind;
  content: string;
  targetTime?: string;
  createdAt?: string;
}

export interface StoredPlanUpdate {
  id: string;
  kind?: PlanKind;
  content?: string;
  targetTime?: string | null;
}

export interface StoredPlanResolve {
  id: string;
  outcome: PlanOutcome;
  reason?: string;
  resolvedAt?: string;
}

export type StoredKnowledgeOp =
  | { op: 'add'; id: string; text: string; createdAt?: string }
  | { op: 'update'; id: string; text: string; updatedAt?: string }
  | { op: 'remove'; id: string };

export interface StoredDelta {
  relationship?: Partial<RelationshipSnapshot>;
  dialogueFocus?: DialogueFocus | null;
  lifeDetails?: {
    add?: StoredLifeDetailAdd[];
    update?: StoredLifeDetailUpdate[];
    archive?: string[];
    remove?: string[];
  };
  plans?: {
    add?: StoredPlanAdd[];
    update?: StoredPlanUpdate[];
    resolve?: StoredPlanResolve[];
  };
  knowledge?: StoredKnowledgeOp[];
}

export interface EpisodeLeaf {
  id: string;
  turnIds: string[];
  text: string;
  anchors: string[];
  topics: string[];
  timeStart: string;
  timeEnd: string;
  createdAt: number;
  delta: StoredDelta;
  dirty?: boolean;
  seed?: boolean;
}

export interface MemSummaryNode {
  id: string;
  level: number;
  text: string;
  timeStart: string;
  timeEnd: string;
  childIds: string[];
  auto: boolean;
  createdAt: number;
}

export type ManualMemoryOp =
  | {
      id: string;
      ts: string;
      op: 'relationship.patch';
      patch: Partial<RelationshipSnapshot>;
    }
  | {
      id: string;
      ts: string;
      op: 'focus.set';
      focus: DialogueFocus | null;
    }
  | {
      id: string;
      ts: string;
      op: 'life.add';
      detail: MemLifeDetail;
    }
  | {
      id: string;
      ts: string;
      op: 'life.update';
      targetId: string;
      patch: {
        subject?: 'user' | 'char';
        text?: string;
        topics?: string[];
        anchors?: string[];
        tier?: LifeDetailTier;
        until?: string | null;
      };
    }
  | {
      id: string;
      ts: string;
      op: 'life.remove';
      targetId: string;
    }
  | {
      id: string;
      ts: string;
      op: 'plan.add';
      plan: MemPlan;
    }
  | {
      id: string;
      ts: string;
      op: 'plan.update';
      targetId: string;
      patch: {
        kind?: PlanKind;
        content?: string;
        targetTime?: string | null;
      };
    }
  | {
      id: string;
      ts: string;
      op: 'plan.resolve';
      targetId: string;
      outcome: PlanOutcome;
      reason?: string;
      resolvedAt?: string;
    }
  | {
      id: string;
      ts: string;
      op: 'plan.reopen';
      targetId: string;
    }
  | {
      id: string;
      ts: string;
      op: 'plan.remove';
      targetId: string;
    }
  | {
      id: string;
      ts: string;
      op: 'knowledge.add';
      item: MemKnowledge;
    }
  | {
      id: string;
      ts: string;
      op: 'knowledge.update';
      targetId: string;
      text: string;
    }
  | {
      id: string;
      ts: string;
      op: 'knowledge.remove';
      targetId: string;
    };

export interface CharacterMemoryBook {
  version: typeof MEMORY_BOOK_VERSION;
  migratedFromLegacyAt?: string;
  leaves: EpisodeLeaf[];
  summaries: MemSummaryNode[];
  manualOps: ManualMemoryOp[];
}

export interface SharedPublicCard {
  userNickname?: string;
  timezone?: string;
  publicNotes?: string;
  updatedAt?: string;
}

export interface WorldEventEntry {
  id: string;
  ts: string;
  sourceCharId: string;
  sourceCharName: string;
  text: string;
  pinned?: boolean;
}

export interface DerivedCharacterMemory {
  relationship: RelationshipSnapshot;
  dialogueFocus: DialogueFocus | null;
  lifeDetails: MemLifeDetail[];
  plans: MemPlan[];
  knowledge: MemKnowledge[];
  activeLeafCount: number;
  dirtyLeafCount: number;
}

export interface ForestViewNode {
  kind: 'leaf' | 'summary';
  id: string;
  level: number;
  text: string;
  timeStart: string;
  timeEnd: string;
  leafIds: string[];
  turnIds: string[];
  childIds?: string[];
  auto?: boolean;
  seed?: boolean;
  dirty?: boolean;
}

export interface MemoryStateRecord {
  conversationId: string | null;
  turnsInSession: number;
  lastActiveAt: string | null;
  lastConsolidatedLine: number;
  lastConsolidatedAt?: string | null;
  lastMemoryMtimeMs?: number;
  lastBookUpdatedAt?: number;
  lastSeenWorldEventId?: string | null;
}

export interface LegacyMemoryFiles {
  charMemory?: string | null;
  userProfile?: string | null;
  worldEvents?: string | null;
}

export type MaybePromise<T> = T | Promise<T>;

export interface MemoryStorageAdapter {
  readBook(charId: string): MaybePromise<CharacterMemoryBook | null>;
  writeBook(charId: string, book: CharacterMemoryBook, charName?: string): MaybePromise<void>;
  readHistory(charId: string): MaybePromise<HistoryTurn[]>;
  writeHistory(charId: string, turns: HistoryTurn[]): MaybePromise<void>;
  appendHistory(charId: string, turn: HistoryTurn): MaybePromise<number>;
  readState(charId: string): MaybePromise<MemoryStateRecord>;
  writeState(charId: string, state: MemoryStateRecord): MaybePromise<void>;
  readPublicCard(): MaybePromise<SharedPublicCard>;
  writePublicCard(card: SharedPublicCard): MaybePromise<void>;
  readWorldEvents(): MaybePromise<WorldEventEntry[]>;
  writeWorldEvents(events: WorldEventEntry[]): MaybePromise<void>;
  readLegacyFiles?(charId: string): MaybePromise<LegacyMemoryFiles | null>;
  backupLegacyFiles?(charId: string): MaybePromise<void>;
  writeMarkdownMirror?(charId: string, markdown: string): MaybePromise<void>;
  getLatestMtimeMs?(charId: string): MaybePromise<number>;
}

export type MemoryDistillRunner = (prompt: string, summaryModel?: string) => Promise<string>;

export function createEmptyRelationship(): RelationshipSnapshot {
  return {
    relation: '',
    affinityInner: null,
    affinityOuter: null,
    affinityNote: '',
  };
}

export function createEmptyBook(): CharacterMemoryBook {
  return {
    version: MEMORY_BOOK_VERSION,
    leaves: [],
    summaries: [],
    manualOps: [],
  };
}

export function createEmptyMemoryState(): MemoryStateRecord {
  return {
    conversationId: null,
    turnsInSession: 0,
    lastActiveAt: null,
    lastConsolidatedLine: 0,
  };
}

let idCounter = 0;

export function generateStableId(prefix: string): string {
  idCounter = (idCounter + 1) % 10_000;
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0');
  return `${prefix}_${Date.now()}_${idCounter.toString(36)}${rand}`;
}

export function sanitizeHistoryTextPure(text: string): string {
  return text
    .replace(/<las-detail>[\s\S]*?<\/las-detail>/gi, '')
    .replace(/<las-cues>[\s\S]*?<\/las-cues>/gi, '')
    .replace(/\r?\n*【用户附加文件】[\s\S]*$/m, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function normalizeCompareText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .trim();
}

export function isValidAffinityLevel(val: unknown): val is AffinityLevel {
  return val === -2 || val === -1 || val === 0 || val === 1 || val === 2;
}
