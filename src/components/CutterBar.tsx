import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface CutterBarProps {
  enabled: boolean;
  idleLabel: string;
  hint: string;
  tearLabel: string;
  onTear: () => void;
}

const TEAR_THRESHOLD = 0.42;

/**
 * 金属锯齿切刀：点击整条切刀，或把左侧拨片向右轻滑过 42% 即可干脆撕下小票
 * NOTE: 拖动过程中直接写 GPU transform（translate3d）且零 React 重渲染，保证 120Hz+ 屏幕完全跟手
 */
export function CutterBar({ enabled, idleLabel, hint, tearLabel, onTear }: CutterBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const gripRef = useRef<HTMLSpanElement | null>(null);
  const fillRef = useRef<HTMLSpanElement | null>(null);
  const dragRef = useRef<{ startX: number; max: number; offset: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);

  const applyOffset = (px: number, max: number) => {
    if (gripRef.current) {
      gripRef.current.style.transform = `translate3d(${px}px, 0, 0)`;
    }
    if (fillRef.current) {
      const ratio = max > 0 ? Math.min(1, Math.max(0, px / max)) : 0;
      fillRef.current.style.transform = `scaleX(${ratio})`;
    }
  };

  useEffect(() => {
    if (!enabled) {
      dragRef.current = null;
      setDragging(false);
      applyOffset(0, 1);
    }
  }, [enabled]);

  const handleGripDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!enabled || !trackRef.current) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const max = Math.max(40, trackRef.current.clientWidth - 44);
    dragRef.current = { startX: event.clientX, max, offset: 0, moved: false };
    setDragging(true);
    applyOffset(0, max);
  };

  const handleGripMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = Math.min(drag.max, Math.max(0, event.clientX - drag.startX));
    if (delta > 3) drag.moved = true;
    drag.offset = delta;
    applyOffset(delta, drag.max);
  };

  const handleGripUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    applyOffset(0, 1);
    if (!drag) return;
    const passed = !drag.moved || drag.offset / drag.max >= TEAR_THRESHOLD;
    if (passed) onTear();
  };

  return (
    <div
      ref={trackRef}
      className={`cutter ${enabled ? 'is-ready' : ''} ${dragging ? 'is-dragging' : ''}`}
      role="button"
      tabIndex={enabled ? 0 : -1}
      aria-disabled={!enabled}
      aria-label={tearLabel}
      title={enabled ? hint : undefined}
      onClick={() => enabled && !dragging && onTear()}
      onKeyDown={(event) => {
        if (enabled && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          onTear();
        }
      }}
    >
      <span ref={fillRef} className="cutter__fill" aria-hidden="true" />
      <span
        ref={gripRef}
        className="cutter__grip"
        onPointerDown={handleGripDown}
        onPointerMove={handleGripMove}
        onPointerUp={handleGripUp}
        onPointerCancel={handleGripUp}
        onClick={(event) => event.stopPropagation()}
        aria-hidden="true"
      />
      <span className="cutter__label">
        {enabled ? (
          <>
            <span className="cutter__arrow" aria-hidden="true">→</span>
            {hint}
          </>
        ) : (
          idleLabel
        )}
      </span>
      <span className="cutter__teeth" aria-hidden="true" />
    </div>
  );
}
