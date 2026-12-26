"use client";

import { motion, useMotionValue, useReducedMotion, useSpring } from "motion/react";
import { useRef, type PointerEvent, type ReactNode } from "react";
import { useFinePointer } from "@/lib/use-fine-pointer";

// Decorative mouse-tracking uses a spring so the pull feels physical and never snaps.
const SPRING = { stiffness: 260, damping: 18, mass: 0.4 };

/**
 * Pulls its child a few pixels toward the mouse, then springs back on leave.
 * Only for the few marketing buttons on the home page, never for everyday controls.
 */
export default function Magnetic({ children, strength = 0.3, max = 10 }: { children: ReactNode; strength?: number; max?: number }) {
  const finePointer = useFinePointer();
  const reduceMotion = useReducedMotion();
  const enabled = finePointer && !reduceMotion;
  const boxRef = useRef<DOMRect | null>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const springX = useSpring(x, SPRING);
  const springY = useSpring(y, SPRING);

  const clamp = (value: number) => Math.max(-max, Math.min(max, value));

  // The box is read once on enter, not on every move, to avoid layout reads per frame.
  const onPointerEnter = (event: PointerEvent<HTMLSpanElement>) => {
    if (enabled) boxRef.current = event.currentTarget.getBoundingClientRect();
  };
  const onPointerMove = (event: PointerEvent<HTMLSpanElement>) => {
    const box = boxRef.current;
    if (!enabled || !box) return;
    x.set(clamp((event.clientX - (box.left + box.width / 2)) * strength));
    y.set(clamp((event.clientY - (box.top + box.height / 2)) * strength));
  };
  const reset = () => {
    boxRef.current = null;
    x.set(0);
    y.set(0);
  };

  return (
    <motion.span
      className="magnetic"
      style={enabled ? { x: springX, y: springY } : undefined}
      onPointerEnter={onPointerEnter}
      onPointerMove={onPointerMove}
      onPointerLeave={reset}
    >
      {children}
    </motion.span>
  );
}
