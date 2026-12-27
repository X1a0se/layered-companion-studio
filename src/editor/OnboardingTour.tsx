import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { I18N, type UiLanguage } from './i18n';

export interface TourStep {
  id: string;
  /** CSS selector of target DOM element; omit for a centered overview card */
  selector?: string;
  title: string;
  description: string;
  placement?: 'bottom' | 'top' | 'left' | 'right' | 'center';
  padding?: number;
}

export interface OnboardingTourProps {
  open: boolean;
  steps: TourStep[];
  lang: UiLanguage;
  hideKeyboardHint?: boolean;
  onStepChange?: (step: TourStep, index: number) => void;
  onClose: (reason: 'done' | 'skip' | 'open-harness') => void;
}

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const VIEWPORT_MARGIN = 14;
const CARD_GAP = 14;

function computeCardPosition(
  target: Rect | null,
  cardW: number,
  cardH: number,
  placement: TourStep['placement'],
): { top: number; left: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxLeft = Math.max(VIEWPORT_MARGIN, vw - cardW - VIEWPORT_MARGIN);
  const maxTop = Math.max(VIEWPORT_MARGIN, vh - cardH - VIEWPORT_MARGIN);

  if (!target || placement === 'center') {
    return {
      left: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, (vw - cardW) / 2))),
      top: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(maxTop, (vh - cardH) / 2))),
    };
  }

  const cx = target.left + target.width / 2;
  const cy = target.top + target.height / 2;

  const tryPlace = (dir: 'bottom' | 'top' | 'left' | 'right'): { top: number; left: number; fits: boolean } => {
    if (dir === 'bottom') {
      const top = target.top + target.height + CARD_GAP;
      const left = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, cx - cardW / 2));
      return { top, left, fits: top + cardH <= vh - VIEWPORT_MARGIN };
    }
    if (dir === 'top') {
      const top = target.top - cardH - CARD_GAP;
      const left = Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, cx - cardW / 2));
      return { top, left, fits: top >= VIEWPORT_MARGIN };
    }
    if (dir === 'left') {
      const left = target.left - cardW - CARD_GAP;
      const top = Math.max(VIEWPORT_MARGIN, Math.min(maxTop, cy - cardH / 2));
      return { top, left, fits: left >= VIEWPORT_MARGIN };
    }
    const left = target.left + target.width + CARD_GAP;
    const top = Math.max(VIEWPORT_MARGIN, Math.min(maxTop, cy - cardH / 2));
    return { top, left, fits: left + cardW <= vw - VIEWPORT_MARGIN };
  };

  const order: ('bottom' | 'top' | 'left' | 'right')[] =
    placement === 'top'
      ? ['top', 'bottom', 'left', 'right']
      : placement === 'left'
        ? ['left', 'bottom', 'top', 'right']
        : placement === 'right'
          ? ['right', 'bottom', 'top', 'left']
          : ['bottom', 'top', 'right', 'left'];

  for (const dir of order) {
    const res = tryPlace(dir);
    if (res.fits) {
      return { top: Math.round(res.top), left: Math.round(res.left) };
    }
  }

  // Fallback: clamp preferred placement into viewport
  const fallback = tryPlace(order[0]);
  return {
    top: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(maxTop, fallback.top))),
    left: Math.round(Math.max(VIEWPORT_MARGIN, Math.min(maxLeft, fallback.left))),
  };
}

export function OnboardingTour({
  open,
  steps,
  lang,
  hideKeyboardHint = false,
  onStepChange,
  onClose,
}: OnboardingTourProps) {
  const t = I18N[lang];
  const [index, setIndex] = useState(0);
  const [targetRect, setTargetRect] = useState<Rect | null>(null);
  const [cardPos, setCardPos] = useState<{ top: number; left: number } | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Reset to first step whenever tour opens
  useEffect(() => {
    if (open) {
      setIndex(0);
    }
  }, [open]);

  const safeIndex = Math.min(index, Math.max(0, steps.length - 1));
  const step = steps[safeIndex] ?? null;
  const isFirst = safeIndex === 0;
  const isLast = safeIndex >= steps.length - 1;

  // Notify parent when active step changes (e.g. to open right panel on the panel step)
  useEffect(() => {
    if (!open || !step) return;
    onStepChange?.(step, safeIndex);
  }, [open, step, safeIndex, onStepChange]);

  const measure = useCallback(() => {
    if (!open || !step) return;
    let rect: Rect | null = null;
    if (step.selector) {
      const el = document.querySelector<HTMLElement>(step.selector);
      if (el) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const pad = step.padding ?? 8;
          const top = Math.max(4, r.top - pad);
          const left = Math.max(4, r.left - pad);
          const right = Math.min(window.innerWidth - 4, r.right + pad);
          const bottom = Math.min(window.innerHeight - 4, r.bottom + pad);
          rect = {
            top,
            left,
            width: Math.max(16, right - left),
            height: Math.max(16, bottom - top),
          };
        }
      }
    }
    setTargetRect(rect);

    const cardEl = cardRef.current;
    const cardW = cardEl ? cardEl.offsetWidth : Math.min(370, window.innerWidth - VIEWPORT_MARGIN * 2);
    const cardH = cardEl ? cardEl.offsetHeight : 210;
    setCardPos(computeCardPosition(rect, cardW, cardH, step.placement));
  }, [open, step]);

  // Ensure target is scrolled into view (e.g. inside horizontally scrollable toolbar) and measure after layout
  useLayoutEffect(() => {
    if (!open || !step) return;
    if (step.selector) {
      const el = document.querySelector<HTMLElement>(step.selector);
      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    measure();
    const raf = requestAnimationFrame(measure);
    const timer = window.setTimeout(measure, 160);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(timer);
    };
  }, [open, step, measure, lang]);

  // Keep spotlight aligned on resize / scroll
  useEffect(() => {
    if (!open) return;
    const onUpdate = () => measure();
    window.addEventListener('resize', onUpdate);
    window.addEventListener('scroll', onUpdate, true);
    return () => {
      window.removeEventListener('resize', onUpdate);
      window.removeEventListener('scroll', onUpdate, true);
    };
  }, [open, measure]);

  // Keyboard navigation: Left / Right / Enter / Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose('skip');
      } else if (e.key === 'ArrowRight' || e.key === 'Enter') {
        e.preventDefault();
        if (isLast) onClose('done');
        else setIndex(i => Math.min(steps.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (!isFirst) setIndex(i => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, isFirst, isLast, steps.length, onClose]);

  if (!open || !step) return null;

  return (
    <div
      className="las-tour-root"
      role="dialog"
      aria-modal="true"
      aria-labelledby="las-tour-title"
      onPointerDown={e => e.stopPropagation()}
      onWheel={e => e.stopPropagation()}
    >
      {/* Click shield prevents accidental stage/button interaction during tour */}
      <div className={`las-tour-backdrop${targetRect ? ' has-spotlight' : ''}`} />

      {targetRect && (
        <div
          className="las-tour-spotlight"
          style={{
            top: targetRect.top,
            left: targetRect.left,
            width: targetRect.width,
            height: targetRect.height,
          }}
        />
      )}

      <div
        ref={cardRef}
        className="las-tour-card"
        style={
          cardPos
            ? { top: cardPos.top, left: cardPos.left }
            : { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }
        }
      >
        <div className="las-tour-head">
          <span className="las-tour-badge">{t.tourStepCounter(safeIndex + 1, steps.length)}</span>
          <div className="las-tour-dots" aria-hidden="true">
            {steps.map((s, i) => (
              <button
                key={s.id}
                type="button"
                className={`las-tour-dot${i === safeIndex ? ' active' : i < safeIndex ? ' done' : ''}`}
                onClick={() => setIndex(i)}
                tabIndex={-1}
              />
            ))}
          </div>
          <button
            type="button"
            className="las-tour-close"
            aria-label={t.tourSkip}
            title={t.tourSkip}
            onClick={() => onClose('skip')}
          >
            ✕
          </button>
        </div>

        <h3 id="las-tour-title" className="las-tour-title">{step.title}</h3>
        <p className="las-tour-desc">{step.description}</p>

        <div className="las-tour-foot">
          <button
            type="button"
            className="las-tour-skip"
            onClick={() => onClose('skip')}
          >
            {t.tourSkip}
          </button>
          <div className="las-tour-actions">
            {!isFirst && (
              <button
                type="button"
                className="las-tour-btn"
                onClick={() => setIndex(i => Math.max(0, i - 1))}
              >
                {t.tourPrev}
              </button>
            )}
            {isLast ? (
              <>
                <button
                  type="button"
                  className="las-tour-btn accent-outline"
                  onClick={() => onClose('open-harness')}
                >
                  {t.tourOpenHarness}
                </button>
                <button
                  type="button"
                  className="las-tour-btn primary"
                  onClick={() => onClose('done')}
                >
                  {t.tourDone}
                </button>
              </>
            ) : (
              <button
                type="button"
                className="las-tour-btn primary"
                onClick={() => setIndex(i => Math.min(steps.length - 1, i + 1))}
              >
                {t.tourNext}
              </button>
            )}
          </div>
        </div>
        {!hideKeyboardHint && <div className="las-tour-kbd-hint">{t.tourKeyboardHint}</div>}
      </div>
    </div>
  );
}
