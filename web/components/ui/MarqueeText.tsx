"use client";

import { useEffect, useRef, useState } from "react";

interface MarqueeTextProps {
  children: string;
  className?: string;
}

/**
 * A single line of text that never breaks the layout: when it fits it is just text, when it does not it
 * slides sideways (to the end and back) so the whole name can be read. People who asked their system for
 * less motion get a plain truncated line with the full text as a tooltip.
 */
export function MarqueeText({ children, className }: MarqueeTextProps) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [distance, setDistance] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setReduced(window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  useEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      const overflow = inner.current.scrollWidth - box.current.clientWidth;
      setDistance(overflow > 1 ? Math.ceil(overflow) : 0);
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [children]);

  const sliding = distance > 0 && !reduced;
  return (
    <span
      ref={box}
      title={distance > 0 ? children : undefined}
      className={["block min-w-0 overflow-hidden whitespace-nowrap", reduced ? "truncate" : "", className].filter(Boolean).join(" ")}
    >
      <span
        ref={inner}
        className={sliding ? "marquee-run inline-block" : "inline-block"}
        style={sliding ? ({ "--marquee-distance": `-${distance}px`, "--marquee-duration": `${Math.max(4, distance / 22 + 3)}s` } as React.CSSProperties) : undefined}
      >
        {children}
      </span>
    </span>
  );
}
