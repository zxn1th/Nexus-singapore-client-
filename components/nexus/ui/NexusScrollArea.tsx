"use client";
import { useEffect, useRef, useState } from "react";
import type { HTMLAttributes, ReactNode } from "react";

export interface NexusScrollAreaProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  maxHeight?: string | number;
  autoHide?: boolean;
}

export function NexusScrollArea({
  children,
  maxHeight,
  autoHide = true,
  className = "",
  style,
  ...props
}: NexusScrollAreaProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [thumbHeight, setThumbHeight] = useState(0);
  const [thumbTop, setThumbTop] = useState(0);
  const [isScrolling, setIsScrolling] = useState(false);
  const [isHovering, setIsHovering] = useState(false);
  const scrollTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const measure = () => {
    const el = containerRef.current;
    if (!el) return;
    const { clientHeight, scrollHeight, scrollTop } = el;
    if (scrollHeight <= clientHeight) {
      setThumbHeight(0);
      return;
    }
    const height = Math.max(24, (clientHeight / scrollHeight) * clientHeight);
    const top = (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - height);
    setThumbHeight(height);
    setThumbTop(top);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);

    return () => observer.disconnect();
  }, []);

  const handleScroll = () => {
    measure();
    if (autoHide) {
      setIsScrolling(true);
      if (scrollTimeout.current) clearTimeout(scrollTimeout.current);
      scrollTimeout.current = setTimeout(() => setIsScrolling(false), 800);
    }
  };

  return (
    <div
      className={`nexus-scroll-area-wrap ${className}`}
      onMouseEnter={() => setIsHovering(true)}
      onMouseLeave={() => setIsHovering(false)}
      style={{ maxHeight, ...style }}
    >
      <div
        ref={containerRef}
        className="nexus-scroll-viewport nexus-scroll-styled"
        onScroll={handleScroll}
        style={{ maxHeight }}
        {...props}
      >
        {children}
      </div>

      {thumbHeight > 0 && (
        <div
          className={`nexus-scroll-bar-track ${isScrolling || isHovering || !autoHide ? "visible" : ""}`}
          aria-hidden="true"
        >
          <div
            className="nexus-scroll-bar-thumb"
            style={{
              height: `${thumbHeight}px`,
              transform: `translateY(${thumbTop}px)`,
            }}
          />
        </div>
      )}
    </div>
  );
}
