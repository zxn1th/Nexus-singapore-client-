"use client";
import { useEffect, useRef, useState } from "react";
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { X } from "lucide-react";

export function NexusMark({ size = 28 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M7 23V9l18 14V9M7 9l9 7 9-7M7 23l9-7 9 7" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" /><circle cx="16" cy="16" r="2.3" fill="currentColor" /></svg>;
}
export function Control({ children, variant = "secondary", className = "", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" }) {
  return <button className={`control ${variant} ${className}`} {...props}>{children}</button>;
}
export function IconControl({ children, label, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return <button className={`icon-control ${props.className ?? ""}`} {...props} aria-label={label}>{children}</button>;
}
export function useFocusLayer(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const focusables = () => Array.from(el?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),textarea:not([disabled]),[tabindex="0"],a[href]') ?? []).filter(item => item.offsetParent !== null);
    const timer = setTimeout(() => focusables()[0]?.focus(), 50);
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeRef.current(); }
      if (event.key === "Tab") {
        const items = focusables(); if (!items.length) return;
        const first = items[0], last = items[items.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    el?.addEventListener("keydown", key);
    return () => { clearTimeout(timer); el?.removeEventListener("keydown", key); previous?.focus(); };
  }, [open]);
  return ref;
}
export function Layer({ title, eyebrow, children, onClose, className = "" }: { title: string; eyebrow?: string; children: ReactNode; onClose: () => void; className?: string }) {
  const ref = useFocusLayer(true, onClose);
  const scroll=useRef<HTMLDivElement>(null),timer=useRef<ReturnType<typeof setTimeout>|null>(null),[thumb,setThumb]=useState({size:100,top:0}),[scrolling,setScrolling]=useState(false);
  const measure=()=>{const el=scroll.current;if(el)setThumb({size:Math.min(100,el.clientHeight/el.scrollHeight*100),top:el.scrollTop/el.scrollHeight*100});};
  useEffect(()=>{const el=scroll.current;const observer=new ResizeObserver(measure);if(el){observer.observe(el);if(el.firstElementChild)observer.observe(el.firstElementChild);}measure();return()=>{observer.disconnect();if(timer.current)clearTimeout(timer.current);};},[]);
  return <div ref={ref} className={`context-panel ${className}`} role="dialog" aria-label={title}>
    <div className="panel-heading"><div>{eyebrow && <p className="eyebrow">{eyebrow}</p>}<h2>{title}</h2></div><IconControl label="Close panel" onClick={onClose}><X size={17} /></IconControl></div>
    <div ref={scroll} className="panel-scroll" onScroll={()=>{measure();setScrolling(true);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setScrolling(false),900);}}><div className="panel-content">{children}</div></div>{thumb.size<100&&<span className={`context-scroll-indicator ${scrolling?"visible":""}`} aria-hidden="true"><i style={{height:`${thumb.size}%`,top:`${thumb.top}%`}}/></span>}
  </div>;
}
export function Switch({ checked, label, onChange }: { checked: boolean; label: string; onChange: () => void }) {
  return <button className={`nexus-switch ${checked ? "on" : ""}`} role="switch" aria-checked={checked} aria-label={label} onClick={onChange}><span /></button>;
}
