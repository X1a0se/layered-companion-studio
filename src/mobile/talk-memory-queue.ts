// In-memory Speech Inbox for standalone Android / Mobile mode.
// Implements the exact /__talk/<model>/poll, /report, /file/<id>/<kind> protocol
// consumed by src/live/talk-client.ts so TalkClient works identically with zero changes.
import type { ParsedCue } from '../server/harness/types';
import type { VowelsTimeline } from '../server/voice/analyze-vowels';

export interface MobileSpeechItem {
  id: string;
  model: string;
  name: string;
  wavBytes: Uint8Array;
  vowels: VowelsTimeline | null;
  cuesPayload: {
    text: string;
    speaker?: string;
    userText?: string;
    cues: ParsedCue[];
  };
  startedAt: number | null;
  voicePage: string | null;
}

const queues = new Map<string, MobileSpeechItem[]>();
const itemsById = new Map<string, MobileSpeechItem>();

export function enqueueMobileSpeech(item: Omit<MobileSpeechItem, 'id' | 'startedAt' | 'voicePage'>): string {
  const id = `mob-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const full: MobileSpeechItem = {
    ...item,
    id,
    startedAt: null,
    voicePage: null,
  };
  let q = queues.get(item.model);
  if (!q) {
    q = [];
    queues.set(item.model, q);
  }
  // Keep queue bounded so rapid taps don't pile up stale lines
  while (q.length >= 2) {
    const dropped = q.shift();
    if (dropped) itemsById.delete(dropped.id);
  }
  q.push(full);
  itemsById.set(id, full);
  return id;
}

export function clearMobileSpeechQueue(model: string): void {
  const q = queues.get(model);
  if (q) {
    for (const item of q) itemsById.delete(item.id);
    q.length = 0;
  }
}

export function handleMobileTalkRequest(
  model: string,
  actionPath: string,
  method: string,
  body?: Record<string, unknown>,
): Response {
  const jsonRes = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });

  if (method === 'POST' && actionPath === 'poll') {
    const q = queues.get(model);
    if (!q || q.length === 0) {
      return jsonRes({ item: null, blocked: false });
    }
    const head = q[0];
    const page = typeof body?.page === 'string' ? body.page : 'mobile';
    const soundAllowed = body?.sound !== false;
    const kinds: string[] = ['wav', 'cues'];
    if (head.vowels) kinds.push('vowels');

    if (!head.voicePage && soundAllowed) {
      head.voicePage = page;
    }
    const isVoice = head.voicePage === page;
    const elapsed = head.startedAt !== null ? Math.max(0, Date.now() - head.startedAt) : null;

    return jsonRes({
      blocked: !soundAllowed && !head.voicePage,
      item: {
        id: head.id,
        name: head.name,
        kinds,
        sound: isVoice,
        elapsed,
      },
    });
  }

  if (method === 'POST' && actionPath === 'report') {
    const id = typeof body?.id === 'string' ? body.id : '';
    const event = (body?.event ?? {}) as { type?: string };
    const q = queues.get(model);
    const head = q?.[0];
    if (head && head.id === id) {
      if (event.type === 'started') {
        head.startedAt = Date.now();
      } else if (event.type === 'blocked') {
        head.voicePage = null;
      } else if (event.type === 'finished' || event.type === 'failed') {
        q.shift();
        // Keep item in itemsById briefly in case a fetch is in flight, then prune
        setTimeout(() => itemsById.delete(id), 5000);
      }
    }
    return jsonRes({ ok: true });
  }

  const fileMatch = /^file\/([^/]+)\/(wav|vowels|cues)$/.exec(actionPath);
  if (method === 'GET' && fileMatch) {
    const [, id, kind] = fileMatch;
    const item = itemsById.get(id);
    if (!item) return new Response('Not Found', { status: 404 });
    if (kind === 'wav') {
      const copy = new Uint8Array(item.wavBytes.byteLength);
      copy.set(item.wavBytes);
      return new Response(copy.buffer, {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    }
    if (kind === 'vowels') {
      if (!item.vowels) return new Response('Not Found', { status: 404 });
      return jsonRes(item.vowels);
    }
    if (kind === 'cues') {
      return jsonRes(item.cuesPayload);
    }
  }

  return new Response('Not Found', { status: 404 });
}
