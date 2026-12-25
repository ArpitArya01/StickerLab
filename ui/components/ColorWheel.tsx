"use client";

import { PointerEvent, useEffect, useId, useRef, useState } from "react";

type Hsv = { h: number; s: number; v: number };

function hexToHsv(hex: string): Hsv {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return { h: 0, s: 0, v: 1 };
  const n = parseInt(match[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: h * 60, s: max ? d / max : 0, v: max };
}

function hsvToHex({ h, s, v }: Hsv) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  const part = (x: number) => Math.round(x * 255).toString(16).padStart(2, "0");
  return `#${part(f(5))}${part(f(3))}${part(f(1))}`;
}

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

export default function ColorWheel({ label, value, onChange }: { label: string; value: string; onChange: (hex: string) => void }) {
  const uid = useId();
  const wheelRef = useRef<HTMLDivElement>(null);
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(value));
  const [hexText, setHexText] = useState(value);
  const dragging = useRef(false);
  const lastEmitted = useRef(value.toLowerCase());

  // Follow outside changes (for example picking a swatch) without fighting our own updates.
  useEffect(() => {
    if (value.toLowerCase() === lastEmitted.current) return;
    lastEmitted.current = value.toLowerCase();
    setHsv(hexToHsv(value));
    setHexText(value);
  }, [value]);

  const emit = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    lastEmitted.current = hex;
    setHexText(hex);
    onChange(hex);
  };

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    const rect = wheelRef.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const radius = rect.width / 2;
    const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360;
    // A dark starting colour (like the default near-black text) makes the whole wheel dark,
    // so a pick would stay near-black. Then jump to full brightness so the picked colour shows.
    emit({ h: hue, s: Math.min(1, Math.hypot(dx, dy) / radius), v: hsv.v < 0.2 ? 1 : hsv.v });
  };

  const angle = (hsv.h * Math.PI) / 180;
  const knobStyle = {
    left: `${50 + Math.cos(angle) * hsv.s * 50}%`,
    top: `${50 + Math.sin(angle) * hsv.s * 50}%`,
    background: hsvToHex(hsv),
  };
  const EyeDropper = typeof window !== "undefined" ? (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper : undefined;

  return (
    <div className="ed-wheel" role="group" aria-label={label}>
      <div className="ed-wheel-top">
        <div
          ref={wheelRef}
          className="ed-wheel-disc"
          onPointerDown={(event) => {
            dragging.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            pick(event);
          }}
          onPointerMove={(event) => dragging.current && pick(event)}
          onPointerUp={() => (dragging.current = false)}
          onPointerCancel={() => (dragging.current = false)}
        >
          <div className="ed-wheel-shade" style={{ opacity: 1 - hsv.v }} />
          <span className="ed-wheel-knob" style={knobStyle} />
        </div>
        {EyeDropper && (
          <button
            type="button"
            className="ed-chip ed-eyedropper"
            aria-label="Pick a color from the screen"
            title="Pick a color from the screen"
            onClick={() => {
              new EyeDropper()
                .open()
                .then((result) => {
                  const next = hexToHsv(result.sRGBHex);
                  emit(next);
                })
                .catch(() => undefined);
            }}
          >
            <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="m2 22 1-1h3l9-9" />
              <path d="M3 21v-3l9-9" />
              <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3z" />
            </svg>
          </button>
        )}
      </div>
      <label className="ed-sublabel" htmlFor={`${uid}-brightness`}>Brightness</label>
      <input
        id={`${uid}-brightness`}
        className="ed-wheel-brightness"
        type="range"
        min={0}
        max={100}
        value={Math.round(hsv.v * 100)}
        style={{ background: `linear-gradient(90deg, #000, ${hsvToHex({ ...hsv, v: 1 })})` }}
        onChange={(event) => emit({ ...hsv, v: Number(event.target.value) / 100 })}
      />
      <label className="ed-sublabel" htmlFor={`${uid}-hex`}>Hex</label>
      <input
        id={`${uid}-hex`}
        className="ed-input"
        value={hexText}
        maxLength={7}
        spellCheck={false}
        onChange={(event) => {
          const text = event.target.value;
          setHexText(text);
          if (/^#[0-9a-f]{6}$/i.test(text)) {
            const next = hexToHsv(text);
            setHsv(next);
            lastEmitted.current = text.toLowerCase();
            onChange(text.toLowerCase());
          }
        }}
      />
    </div>
  );
}
