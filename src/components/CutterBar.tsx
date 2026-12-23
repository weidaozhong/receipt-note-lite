import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

interface CutterBarProps {
  enabled: boolean;
  idleLabel: string;
  hint: string;
  tearLabel: string;
  onTear: () => void;
}

const TEAR_THRESHOLD = 0.58;

/**
 * 金属锯齿切刀：点击整条切刀，或把左侧拨片向右滑过 58% 即可撕下小票
 */
export function CutterBar({ enabled, idleLabel, hint, tearLabel, onTear }: CutterBarProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ startX: number; max: number; moved: boolean } | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);

  const handleGripDown = (event: ReactPointerEvent<HTMLSpanElement>) => {
    if (!enabled || !trackRef.current) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    const max = trackRef.current.clientWidth - 46;
    dragRef.current = { startX: event.clientX, max, moved: false };
    setDragging(true);
  };

  const handleGripMove = (event: ReactPointerEvent<HTMLSpanElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = Math.min(drag.max, Math.max(0, event.clientX - drag.startX));
    if (delta > 3) drag.moved = true;
    setOffset(delta);
  };

  const handleGripUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!drag) return;
    const passed = !drag.moved || offset / drag.max >= TEAR_THRESHOLD;
    setOffset(0);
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
      <span
        className="cutter__grip"
        style={{ transform: `translateX(${offset}px)` }}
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
