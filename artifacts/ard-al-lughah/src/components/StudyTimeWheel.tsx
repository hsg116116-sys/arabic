import { useCallback, useEffect, useRef, useState } from 'react';

export interface WheelOption<T extends string | number> {
  value: T;
  label: string;
}

interface WheelColumnProps<T extends string | number> {
  options: WheelOption<T>[];
  value: T;
  onChange: (value: T) => void;
  unitLabel?: string;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
}

const ITEM_STEP_PX = 42;
const CYLINDER_RADIUS = 112;
const ANGLE_STEP_RAD = 0.37;
const DEG_PER_STEP = 21;

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function WheelColumn<T extends string | number>({
  options,
  value,
  onChange,
  unitLabel,
  disabled = false,
  ariaLabel,
  className = '',
}: WheelColumnProps<T>) {
  const maxIndex = Math.max(0, options.length - 1);
  const selectedIndex = Math.max(
    0,
    options.findIndex((opt) => opt.value === value),
  );

  const colRef = useRef<HTMLDivElement | null>(null);
  const [floatIndex, setFloatIndex] = useState<number>(selectedIndex);
  const floatRef = useRef<number>(selectedIndex);
  const velocityRef = useRef<number>(0);
  const animFrameRef = useRef<number | null>(null);
  const draggingRef = useRef<boolean>(false);
  const lastYRef = useRef<number>(0);
  const lastTimeRef = useRef<number>(0);
  const movedRef = useRef<boolean>(false);
  const wheelTimerRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<T>(value);

  const stopAnimation = useCallback(() => {
    if (animFrameRef.current !== null) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
  }, []);

  const commitIndex = useCallback(
    (idx: number) => {
      const clamped = clamp(Math.round(idx), 0, maxIndex);
      const nextVal = options[clamped]?.value;
      if (nextVal !== undefined && nextVal !== lastEmittedRef.current) {
        lastEmittedRef.current = nextVal;
        onChange(nextVal);
      }
    },
    [maxIndex, onChange, options],
  );

  const animateToIndex = useCallback(
    (targetIdx: number) => {
      stopAnimation();
      const clampedTarget = clamp(targetIdx, 0, maxIndex);
      const tick = () => {
        const diff = clampedTarget - floatRef.current;
        if (Math.abs(diff) < 0.004) {
          floatRef.current = clampedTarget;
          setFloatIndex(clampedTarget);
          animFrameRef.current = null;
          commitIndex(clampedTarget);
          return;
        }
        floatRef.current += diff * 0.22;
        setFloatIndex(floatRef.current);
        animFrameRef.current = requestAnimationFrame(tick);
      };
      animFrameRef.current = requestAnimationFrame(tick);
    },
    [commitIndex, maxIndex, stopAnimation],
  );

  // Sync external value changes (e.g. quick preset buttons) smoothly
  useEffect(() => {
    lastEmittedRef.current = value;
    if (draggingRef.current) return;
    if (Math.abs(floatRef.current - selectedIndex) > 0.01) {
      animateToIndex(selectedIndex);
    }
  }, [animateToIndex, selectedIndex, value]);

  useEffect(() => {
    return () => {
      stopAnimation();
      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
      }
    };
  }, [stopAnimation]);

  const startMomentum = useCallback(() => {
    stopAnimation();
    const step = () => {
      velocityRef.current *= 0.91;
      let next = floatRef.current + velocityRef.current;

      if (next < 0) {
        next = 0;
        velocityRef.current = 0;
      } else if (next > maxIndex) {
        next = maxIndex;
        velocityRef.current = 0;
      }

      floatRef.current = next;
      setFloatIndex(next);

      if (Math.abs(velocityRef.current) < 0.018) {
        animateToIndex(Math.round(next));
        return;
      }
      animFrameRef.current = requestAnimationFrame(step);
    };
    animFrameRef.current = requestAnimationFrame(step);
  }, [animateToIndex, maxIndex, stopAnimation]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    stopAnimation();
    draggingRef.current = true;
    movedRef.current = false;
    lastYRef.current = e.clientY;
    lastTimeRef.current = performance.now();
    velocityRef.current = 0;
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current || disabled) return;
    const now = performance.now();
    const dy = e.clientY - lastYRef.current;
    if (Math.abs(dy) > 2) movedRef.current = true;

    const dt = Math.max(8, now - lastTimeRef.current);
    const deltaIndex = -dy / ITEM_STEP_PX;

    let next = floatRef.current + deltaIndex;
    // Soft rubber-band resistance past bounds
    if (next < 0) next = next * 0.35;
    if (next > maxIndex) next = maxIndex + (next - maxIndex) * 0.35;

    floatRef.current = next;
    setFloatIndex(next);

    const instantVelocity = (deltaIndex / dt) * 16;
    velocityRef.current = velocityRef.current * 0.55 + instantVelocity * 0.45;
    lastYRef.current = e.clientY;
    lastTimeRef.current = now;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    if (floatRef.current < 0 || floatRef.current > maxIndex) {
      animateToIndex(clamp(Math.round(floatRef.current), 0, maxIndex));
    } else if (Math.abs(velocityRef.current) > 0.04) {
      startMomentum();
    } else {
      animateToIndex(Math.round(floatRef.current));
    }
  };

  useEffect(() => {
    const el = colRef.current;
    if (!el) return;

    const onNativeWheel = (e: WheelEvent) => {
      if (disabled) return;
      e.preventDefault();
      e.stopPropagation();
      stopAnimation();
      const delta = clamp(e.deltaY / 90, -1.6, 1.6);
      const next = clamp(floatRef.current + delta, 0, maxIndex);
      floatRef.current = next;
      setFloatIndex(next);

      if (wheelTimerRef.current !== null) {
        window.clearTimeout(wheelTimerRef.current);
      }
      wheelTimerRef.current = window.setTimeout(() => {
        animateToIndex(Math.round(floatRef.current));
      }, 110);
    };

    el.addEventListener('wheel', onNativeWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', onNativeWheel);
    };
  }, [animateToIndex, disabled, maxIndex, stopAnimation]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      animateToIndex(selectedIndex - 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      animateToIndex(selectedIndex + 1);
    }
  };

  return (
    <div
      ref={colRef}
      className={`sp-wheel-col ${className}`}
      role="listbox"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <div className="sp-wheel-col__stage">
        {options.map((opt, idx) => {
          const d = idx - floatIndex;
          if (Math.abs(d) > 3.6) return null;

          const angleRad = d * ANGLE_STEP_RAD;
          const y = Math.sin(angleRad) * CYLINDER_RADIUS;
          const rotateX = -d * DEG_PER_STEP;
          const scale = Math.max(0.7, 1 - Math.abs(d) * 0.085);
          const opacity = Math.max(0, 1 - Math.abs(d) * 0.27);
          const isCenter = Math.abs(d) < 0.42;
          const unitOpacity = Math.max(0, 1 - Math.abs(d) * 2.4);

          return (
            <button
              key={String(opt.value)}
              type="button"
              tabIndex={-1}
              role="option"
              aria-selected={opt.value === value}
              disabled={disabled}
              className={`sp-wheel-item ${isCenter ? 'is-center' : ''}`}
              style={{
                transform: `translate3d(0, ${y.toFixed(2)}px, 0) rotateX(${rotateX.toFixed(2)}deg) scale(${scale.toFixed(3)})`,
                opacity: Number(opacity.toFixed(3)),
              }}
              onClick={() => {
                if (movedRef.current || disabled) return;
                animateToIndex(idx);
              }}
            >
              <span className="sp-wheel-item__val">{opt.label}</span>
              {unitLabel && unitOpacity > 0.02 && (
                <span
                  className="sp-wheel-item__unit"
                  style={{ opacity: Number(unitOpacity.toFixed(2)) }}
                >
                  {unitLabel}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const HOUR_OPTIONS: WheelOption<number>[] = Array.from({ length: 12 }, (_, i) => ({
  value: i + 1,
  label: String(i + 1),
}));

const MINUTE_OPTIONS: WheelOption<number>[] = Array.from({ length: 60 }, (_, i) => ({
  value: i,
  label: String(i).padStart(2, '0'),
}));

const PERIOD_OPTIONS: WheelOption<'ص' | 'م'>[] = [
  { value: 'ص', label: 'ص' },
  { value: 'م', label: 'م' },
];

export interface StudyTimeWheelProps {
  hour: number;
  minute: number;
  period: 'ص' | 'م';
  disabled?: boolean;
  onChange: (next: { hour: number; minute: number; period: 'ص' | 'م' }) => void;
}

export function StudyTimeWheel({
  hour,
  minute,
  period,
  disabled = false,
  onChange,
}: StudyTimeWheelProps) {
  return (
    <div className="sp-wheel-picker" dir="ltr" aria-label="أداة اختيار وقت الدراسة">
      <div className="sp-wheel-pill" aria-hidden="true" />
      <WheelColumn
        options={HOUR_OPTIONS}
        value={hour}
        unitLabel="ساعة"
        disabled={disabled}
        ariaLabel="الساعة"
        className="sp-wheel-col--hours"
        onChange={(nextHour) => onChange({ hour: nextHour, minute, period })}
      />
      <span className="sp-wheel-sep" aria-hidden="true">:</span>
      <WheelColumn
        options={MINUTE_OPTIONS}
        value={minute}
        unitLabel="دقيقة"
        disabled={disabled}
        ariaLabel="الدقيقة"
        className="sp-wheel-col--minutes"
        onChange={(nextMinute) => onChange({ hour, minute: nextMinute, period })}
      />
      <WheelColumn
        options={PERIOD_OPTIONS}
        value={period}
        disabled={disabled}
        ariaLabel="الفترة صباحاً أم مساءً"
        className="sp-wheel-col--period"
        onChange={(nextPeriod) => onChange({ hour, minute, period: nextPeriod })}
      />
    </div>
  );
}
