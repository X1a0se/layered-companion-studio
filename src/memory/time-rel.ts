// Real-world physical relative time formatting & Chinese temporal query intent parser.
// Pure TypeScript, zero Node.js dependencies.

const WEEKDAY_ZH = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

function endOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function formatLocalTime(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}（周${WEEKDAY_ZH[d.getDay()]}）`;
}

export function formatTimeGap(lastActiveIso: string | null, now: Date): string {
  if (!lastActiveIso) return '首次开启长期记忆对话';
  const prev = new Date(lastActiveIso);
  if (Number.isNaN(prev.getTime())) return '未知';
  const diffMin = Math.max(0, Math.round((now.getTime() - prev.getTime()) / 60_000));
  if (diffMin < 2) return '刚刚（不到 2 分钟前）';
  if (diffMin < 60) return `${diffMin} 分钟前`;
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return `约 ${diffHours} 小时前`;
  const diffDays = Math.round(diffHours / 24);
  return `约 ${diffDays} 天前（${diffHours} 小时前）`;
}

/**
 * Formats a real-world time span into a concise conversational anchor prefix:
 *   - Same day & recent: `【(3小时前) 09:40】` or `【(今天) 09:40–10:15】`
 *   - Yesterday / 2 days ago: `【(昨天·周日) 12-28 01:30–02:24】`
 *   - Older: `【2026-11-15(44天前)】`
 */
export function formatRelativeRealTime(startIso: string, endIso: string, nowDate = new Date()): string {
  const start = new Date(startIso);
  const end = new Date(endIso || startIso);
  if (Number.isNaN(start.getTime())) return '【往日】';
  const validEnd = Number.isNaN(end.getTime()) ? start : end;

  const nowDay = startOfLocalDay(nowDate).getTime();
  const startDay = startOfLocalDay(start).getTime();
  const endDay = startOfLocalDay(validEnd).getTime();
  const dayDiff = Math.round((nowDay - endDay) / 86_400_000);

  const hhmmStart = `${pad2(start.getHours())}:${pad2(start.getMinutes())}`;
  const hhmmEnd = `${pad2(validEnd.getHours())}:${pad2(validEnd.getMinutes())}`;
  const sameDay = startDay === endDay;
  const sameClock = hhmmStart === hhmmEnd;
  const mdStart = `${pad2(start.getMonth() + 1)}-${pad2(start.getDate())}`;
  const mdEnd = `${pad2(validEnd.getMonth() + 1)}-${pad2(validEnd.getDate())}`;
  const weekday = `周${WEEKDAY_ZH[validEnd.getDay()]}`;

  if (dayDiff <= 0) {
    const diffMin = Math.max(0, Math.round((nowDate.getTime() - validEnd.getTime()) / 60_000));
    let relLabel = '今天';
    if (diffMin < 5) relLabel = '刚刚';
    else if (diffMin < 60) relLabel = `${diffMin}分钟前`;
    else {
      const diffHours = Math.max(1, Math.round(diffMin / 60));
      relLabel = `${diffHours}小时前`;
    }
    if (sameDay && sameClock) return `【(${relLabel}) ${hhmmStart}】`;
    if (sameDay) return `【(${relLabel}) ${hhmmStart}–${hhmmEnd}】`;
    return `【(${relLabel}) ${mdStart} ${hhmmStart}–${mdEnd} ${hhmmEnd}】`;
  }

  if (dayDiff === 1) {
    const span = sameDay
      ? (sameClock ? `${mdStart} ${hhmmStart}` : `${mdStart} ${hhmmStart}–${hhmmEnd}`)
      : `${mdStart}–${mdEnd}`;
    return `【(昨天·${weekday}) ${span}】`;
  }

  if (dayDiff === 2) {
    const span = sameDay
      ? (sameClock ? `${mdStart} ${hhmmStart}` : `${mdStart} ${hhmmStart}–${hhmmEnd}`)
      : `${mdStart}–${mdEnd}`;
    return `【(前天·${weekday}) ${span}】`;
  }

  if (dayDiff <= 7) {
    const span = sameDay
      ? (sameClock ? `${mdStart} ${hhmmStart}` : `${mdStart} ${hhmmStart}–${hhmmEnd}`)
      : `${mdStart}–${mdEnd}`;
    return `【(${dayDiff}天前·${weekday}) ${span}】`;
  }

  const ymd = `${validEnd.getFullYear()}-${mdEnd}`;
  if (!sameDay && start.getFullYear() === validEnd.getFullYear()) {
    return `【${start.getFullYear()}-${mdStart}~${mdEnd}(${dayDiff}天前)】`;
  }
  return `【${ymd}(${dayDiff}天前)】`;
}

export interface TemporalQueryIntent {
  startMs: number;
  endMs: number;
  label: string;
}

const ZH_NUM_MAP: Record<string, number> = {
  一: 1,
  两: 2,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
};

function parseZhOrArabicInt(token: string): number | null {
  if (/^\d+$/.test(token)) {
    const n = Number(token);
    return Number.isFinite(n) && n > 0 ? n : null;
  }
  return ZH_NUM_MAP[token] ?? null;
}

/**
 * Pure local parser for common Chinese temporal references in conversational queries.
 */
export function parseTemporalQueryIntent(queryText: string, nowDate = new Date()): TemporalQueryIntent | null {
  const q = queryText.trim();
  if (!q) return null;

  const todayStart = startOfLocalDay(nowDate);

  // 1. N天前
  const daysAgoMatch = /(\d+|[一两二三四五六七八九十])天前/.exec(q);
  if (daysAgoMatch) {
    const days = parseZhOrArabicInt(daysAgoMatch[1]);
    if (days && days <= 365) {
      const target = new Date(todayStart);
      target.setDate(target.getDate() - days);
      return {
        startMs: startOfLocalDay(target).getTime(),
        endMs: endOfLocalDay(target).getTime(),
        label: `${days}天前`,
      };
    }
  }

  // 2. 大前天 / 前天 / 昨天
  if (q.includes('大前天')) {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - 3);
    return { startMs: startOfLocalDay(d).getTime(), endMs: endOfLocalDay(d).getTime(), label: '大前天' };
  }
  if (q.includes('前天')) {
    const d = new Date(todayStart);
    d.setDate(d.getDate() - 2);
    return { startMs: startOfLocalDay(d).getTime(), endMs: endOfLocalDay(d).getTime(), label: '前天' };
  }

  // 3. 今天凌晨 / 昨晚 / 昨夜 / 半夜
  if (q.includes('今天凌晨') || q.includes('今早凌晨')) {
    const s = new Date(todayStart.getTime());
    const e = new Date(todayStart.getTime() + 6 * 3_600_000);
    return { startMs: s.getTime(), endMs: e.getTime(), label: '今天凌晨' };
  }
  if (q.includes('昨晚') || q.includes('昨夜') || q.includes('昨天晚上') || q.includes('昨天半夜')) {
    const yest = new Date(todayStart);
    yest.setDate(yest.getDate() - 1);
    const s = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 18, 0, 0, 0);
    const e = new Date(todayStart.getTime() + 4 * 3_600_000);
    return { startMs: s.getTime(), endMs: e.getTime(), label: '昨晚' };
  }
  if (q.includes('昨天') || q.includes('昨日')) {
    const yest = new Date(todayStart);
    yest.setDate(yest.getDate() - 1);
    return { startMs: startOfLocalDay(yest).getTime(), endMs: endOfLocalDay(yest).getTime(), label: '昨天' };
  }
  if (q.includes('半夜') || q.includes('凌晨')) {
    // Cover last 30 hours' late-night window (yesterday 22:00 to today 06:00)
    const yest = new Date(todayStart);
    yest.setDate(yest.getDate() - 1);
    const s = new Date(yest.getFullYear(), yest.getMonth(), yest.getDate(), 22, 0, 0, 0);
    const e = new Date(todayStart.getTime() + 6 * 3_600_000);
    return { startMs: s.getTime(), endMs: e.getTime(), label: '半夜/凌晨' };
  }

  // 4. 上周[一二三四五六日天]?
  const lastWeekMatch = /上周([一二三四五六日天])?/.exec(q);
  if (lastWeekMatch) {
    const dayOfWeek = nowDate.getDay(); // 0=Sun, 1=Mon..6=Sat
    const daysSinceMonday = (dayOfWeek + 6) % 7;
    const thisMonday = new Date(todayStart);
    thisMonday.setDate(thisMonday.getDate() - daysSinceMonday);
    const lastMonday = new Date(thisMonday);
    lastMonday.setDate(lastMonday.getDate() - 7);
    if (lastWeekMatch[1]) {
      const map: Record<string, number> = { 一: 0, 二: 1, 三: 2, 四: 3, 五: 4, 六: 5, 日: 6, 天: 6 };
      const offset = map[lastWeekMatch[1]] ?? 0;
      const target = new Date(lastMonday);
      target.setDate(target.getDate() + offset);
      return {
        startMs: startOfLocalDay(target).getTime(),
        endMs: endOfLocalDay(target).getTime(),
        label: `上周${lastWeekMatch[1]}`,
      };
    }
    const lastSunday = new Date(lastMonday);
    lastSunday.setDate(lastSunday.getDate() + 6);
    return {
      startMs: startOfLocalDay(lastMonday).getTime(),
      endMs: endOfLocalDay(lastSunday).getTime(),
      label: '上周',
    };
  }

  // 5. 周末 (most recent past or current weekend)
  if (q.includes('周末')) {
    const dayOfWeek = nowDate.getDay(); // 0=Sun, 6=Sat
    const sat = new Date(todayStart);
    if (dayOfWeek === 6) {
      // Today is Saturday
    } else if (dayOfWeek === 0) {
      sat.setDate(sat.getDate() - 1);
    } else {
      sat.setDate(sat.getDate() - (dayOfWeek + 1));
    }
    const sun = new Date(sat);
    sun.setDate(sun.getDate() + 1);
    return {
      startMs: startOfLocalDay(sat).getTime(),
      endMs: endOfLocalDay(sun).getTime(),
      label: '周末',
    };
  }

  // 6. 上个月
  if (q.includes('上个月') || q.includes('上月')) {
    const firstOfLastMonth = new Date(nowDate.getFullYear(), nowDate.getMonth() - 1, 1, 0, 0, 0, 0);
    const lastOfLastMonth = new Date(nowDate.getFullYear(), nowDate.getMonth(), 0, 23, 59, 59, 999);
    return {
      startMs: firstOfLastMonth.getTime(),
      endMs: lastOfLastMonth.getTime(),
      label: '上个月',
    };
  }

  // 7. 前几天
  if (q.includes('前几天') || q.includes('前两天')) {
    const s = new Date(todayStart);
    s.setDate(s.getDate() - 5);
    const e = new Date(todayStart);
    e.setDate(e.getDate() - 1);
    return {
      startMs: startOfLocalDay(s).getTime(),
      endMs: endOfLocalDay(e).getTime(),
      label: '前几天',
    };
  }

  return null;
}
