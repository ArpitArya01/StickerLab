"use client";

import { motion, useReducedMotion } from "motion/react";
import type { CSSProperties } from "react";
import { useFinePointer } from "@/lib/use-fine-pointer";

// The hero shows what StickerLab actually makes: one 3×3 sheet cut into 9 stickers.
const sheet = ["🐼", "🌵", "😺", "🐸", "👻", "🐳", "🐥", "🍕", "🦊"];
const tilts = [-8, 5, -3, 6, -6, 3, -4, 7, -5];

/**
 * With a mouse, each sticker can be peeled off the sheet and dragged around.
 * On release it springs back to its cut line, carrying the release velocity.
 * On touch screens dragging is off so the sheet never blocks page scrolling.
 */
export default function HeroSheet() {
  const finePointer = useFinePointer();
  const reduceMotion = useReducedMotion();

  return (
    <div className="hero-sheet" role="img" aria-label="A sheet of 9 example stickers">
      {sheet.map((emoji, index) => (
        // The dashed cut line stays on the sheet; only the sticker inside it peels off.
        <span className="sheet-sticker" key={emoji} style={{ "--i": index, "--tilt": `${tilts[index]}deg` } as CSSProperties}>
          <motion.span
            className={`sheet-peel${finePointer ? " is-draggable" : ""}`}
            drag={finePointer}
            dragSnapToOrigin
            dragElastic={0.35}
            dragTransition={{ bounceStiffness: 420, bounceDamping: 22 }}
            whileHover={finePointer && !reduceMotion ? { scale: 1.08, y: -3 } : undefined}
            whileDrag={{ scale: 1.16 }}
            transition={{ type: "spring", duration: 0.35, bounce: 0.25 }}
          >
            <span className="die-cut">{emoji}</span>
          </motion.span>
        </span>
      ))}
    </div>
  );
}
