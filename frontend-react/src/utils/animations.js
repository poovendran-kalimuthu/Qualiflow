import { useEffect, useLayoutEffect, useRef, useState } from 'react';

function prefersReducedMotion() {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Interruptible Number Counter using requestAnimationFrame ease-out cubic interpolation.
 */
export function AnimatedNumber({ value = 0, duration = 420, formatter }) {
  const numericTarget = Number.isFinite(Number(value)) ? Number(value) : 0;
  const [display, setDisplay] = useState(numericTarget);
  const prevRef = useRef(numericTarget);

  useEffect(() => {
    const startVal = prevRef.current;
    if (startVal === numericTarget || prefersReducedMotion()) {
      prevRef.current = numericTarget;
      setDisplay(numericTarget);
      return undefined;
    }

    let rafId = 0;
    const startTime = performance.now();

    function tick(now) {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - (1 - progress) ** 3;
      const current = startVal + (numericTarget - startVal) * eased;
      const rounded = Number.isInteger(numericTarget) ? Math.round(current) : current;
      prevRef.current = current;
      setDisplay(rounded);
      if (progress < 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        prevRef.current = numericTarget;
        setDisplay(numericTarget);
      }
    }

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [numericTarget, duration]);

  return formatter ? formatter(display) : display;
}

/**
 * Magnetic Button handler: gently pulls element toward cursor (max +-4px) and springs back.
 */
export function useMagneticButton(strength = 0.16, maxOffset = 4) {
  const [offset, setOffset] = useState({ x: 0, y: 0 });

  function onMouseMove(e) {
    if (prefersReducedMotion()) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - (rect.left + rect.width / 2)) * strength;
    const dy = (e.clientY - (rect.top + rect.height / 2)) * strength;
    setOffset({
      x: Math.max(-maxOffset, Math.min(maxOffset, dx)),
      y: Math.max(-maxOffset, Math.min(maxOffset, dy)),
    });
  }

  function onMouseLeave() {
    setOffset({ x: 0, y: 0 });
  }

  return {
    onMouseMove,
    onMouseLeave,
    style: {
      transform: `translate3d(${offset.x.toFixed(2)}px, ${offset.y.toFixed(2)}px, 0)`,
    },
  };
}

/**
 * Zero-rerender Mouse Spotlight tracker setting --spot-x / --spot-y CSS variables.
 */
export function getSpotlightHandlers() {
  return {
    onMouseMove(e) {
      if (prefersReducedMotion()) return;
      const el = e.currentTarget;
      const rect = el.getBoundingClientRect();
      el.style.setProperty('--spot-x', `${Math.round(e.clientX - rect.left)}px`);
      el.style.setProperty('--spot-y', `${Math.round(e.clientY - rect.top)}px`);
      el.style.setProperty('--spot-opacity', '1');
    },
    onMouseLeave(e) {
      e.currentTarget.style.setProperty('--spot-opacity', '0');
    },
  };
}

/**
 * Sliding Tab Indicator hook: glides indicator bar smoothly to active [aria-selected="true"] or .is-active tab.
 */
export function useSlidingTabIndicator(containerRef, activeKey) {
  const [indicator, setIndicator] = useState({ left: 0, top: 0, width: 0, ready: false });

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;

    function measure() {
      const activeBtn =
        el.querySelector('[aria-selected="true"]') || el.querySelector('.is-active');
      if (!activeBtn) {
        setIndicator((prev) => (prev.ready ? { ...prev, ready: false } : prev));
        return;
      }
      const nextLeft = activeBtn.offsetLeft;
      const nextTop = activeBtn.offsetTop + activeBtn.offsetHeight - 2;
      const nextWidth = activeBtn.offsetWidth;
      setIndicator((prev) => {
        if (
          prev.ready &&
          prev.left === nextLeft &&
          prev.top === nextTop &&
          prev.width === nextWidth
        ) {
          return prev;
        }
        return {
          left: nextLeft,
          top: nextTop,
          width: nextWidth,
          ready: true,
        };
      });
    }

    measure();
    const rafId = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure);

    let observer = null;
    if (typeof window.ResizeObserver === 'function') {
      observer = new window.ResizeObserver(measure);
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', measure);
      if (observer) observer.disconnect();
    };
  }, [containerRef, activeKey]);

  return indicator;
}

/**
 * FLIP Animated Sorting hook: smoothly animates list children when their order changes.
 */
export function useFlipListAnimation(containerRef, orderKey) {
  const prevBoxesRef = useRef(new Map());

  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container || prefersReducedMotion()) return;
    const children = Array.from(container.children);
    const nextBoxes = new Map();

    children.forEach((child, idx) => {
      const id = child.getAttribute('data-flip-id') || String(idx);
      const nextRect = child.getBoundingClientRect();
      nextBoxes.set(id, nextRect);

      const prevRect = prevBoxesRef.current.get(id);
      if (prevRect) {
        const dx = prevRect.left - nextRect.left;
        const dy = prevRect.top - nextRect.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          child.animate?.(
            [
              { transform: `translate3d(${dx}px, ${dy}px, 0)` },
              { transform: 'translate3d(0, 0, 0)' },
            ],
            {
              duration: 280,
              easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }
          );
        }
      }
    });

    prevBoxesRef.current = nextBoxes;
  }, [containerRef, orderKey]);
}
