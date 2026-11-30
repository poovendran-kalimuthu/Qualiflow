import { useEffect } from 'react';

/**
 * Prevents background page scrolling while a modal is open and compensates
 * for the scrollbar width to avoid horizontal layout shift.
 */
export function useScrollLock(locked) {
  useEffect(() => {
    if (!locked) return undefined;

    const scrollbarWidth = window.innerWidth - document.documentElement.clientWidth;
    const prevOverflow = document.body.style.overflow;
    const prevPaddingRight = document.body.style.paddingRight;

    document.body.style.overflow = 'hidden';
    if (scrollbarWidth > 0) {
      document.body.style.paddingRight = `${scrollbarWidth}px`;
    }

    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.style.paddingRight = prevPaddingRight;
    };
  }, [locked]);
}
