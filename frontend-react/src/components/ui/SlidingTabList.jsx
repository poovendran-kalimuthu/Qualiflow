import React, { useRef } from 'react';
import { useSlidingTabIndicator } from '../../utils/animations';

/**
 * Shared underline tablist container with a smoothly gliding bottom indicator.
 */
export function SlidingTabList({
  activeKey,
  className = 'tm-view-tabs-bar',
  ariaLabel,
  style,
  children,
  ...rest
}) {
  const containerRef = useRef(null);
  const indicator = useSlidingTabIndicator(containerRef, activeKey);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`${className} has-sliding-indicator`.trim()}
      style={style}
      {...rest}
    >
      {children}
      <span
        className="tm-sliding-indicator"
        aria-hidden="true"
        style={{
          transform: `translate3d(${indicator.left}px, ${indicator.top}px, 0)`,
          width: `${indicator.width}px`,
          opacity: indicator.ready ? 1 : 0,
        }}
      />
    </div>
  );
}
