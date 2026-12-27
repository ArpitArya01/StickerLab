"use client";

/* The photo is a local object URL; next/image would add nothing. */
/* eslint-disable @next/next/no-img-element */

import { PointerEvent, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import Icon from "../Icon";
import { fitSize } from "@/lib/image-prep";

type Point = { x: number; y: number };
/** One brush stroke, in the photo's own pixels. */
type Stroke = { size: number; points: Point[] };

export type MaskPainterHandle = {
  /** Black PNG at the photo's size, with every stroke in pure white. */
  exportMask: () => Promise<Blob | null>;
};

type Props = {
  src: string;
  disabled?: boolean;
  onStrokesChange: (count: number) => void;
  ref?: React.Ref<MaskPainterHandle>;
};

const MIN_BRUSH = 5;
const MAX_BRUSH = 200;
const MAX_UNDO = 30;
const MASK_MAX_SIDE = 2048; // the Object Remover's photo size on the server
const STROKE_COLOR = "#e5484d"; // shown at 50% through the canvas opacity

function drawStroke(context: CanvasRenderingContext2D, stroke: Stroke, color: string) {
  const [first, ...rest] = stroke.points;
  if (!first) return;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineWidth = stroke.size;
  context.lineCap = "round";
  context.lineJoin = "round";
  if (!rest.length) {
    context.beginPath();
    context.arc(first.x, first.y, stroke.size / 2, 0, Math.PI * 2);
    context.fill();
    return;
  }
  context.beginPath();
  context.moveTo(first.x, first.y);
  rest.forEach((point) => context.lineTo(point.x, point.y));
  context.stroke();
}

/** Paint over what should be removed. Strokes can be undone; the mask is made at full photo size. */
export default function MaskPainter({ src, disabled, onStrokesChange, ref }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokeRef = useRef<{ pointerId: number; stroke: Stroke } | null>(null);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [brush, setBrush] = useState(40);
  const [cursor, setCursor] = useState<Point | null>(null);

  useEffect(() => {
    onStrokesChange(strokes.length);
  }, [strokes.length, onStrokesChange]);

  const redraw = useCallback((list: Stroke[]) => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    list.forEach((stroke) => drawStroke(context, stroke, STROKE_COLOR));
  }, []);

  useEffect(() => {
    redraw(strokes);
  }, [strokes, size, redraw]);

  // [ and ] change the brush size, unless the user is typing.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      if (event.key === "[") setBrush((value) => Math.max(MIN_BRUSH, value - 5));
      if (event.key === "]") setBrush((value) => Math.min(MAX_BRUSH, value + 5));
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  useImperativeHandle(ref, () => ({
    exportMask: () =>
      new Promise((resolve) => {
        if (!size) {
          resolve(null);
          return;
        }
        const canvas = document.createElement("canvas");
        canvas.width = size.width;
        canvas.height = size.height;
        const context = canvas.getContext("2d");
        if (!context) {
          resolve(null);
          return;
        }
        context.fillStyle = "#000";
        context.fillRect(0, 0, size.width, size.height);
        strokes.forEach((stroke) => drawStroke(context, stroke, "#fff"));
        canvas.toBlob(resolve, "image/png");
      }),
  }), [size, strokes]);

  /** Screen px → photo px. */
  const scale = () => {
    const rect = canvasRef.current?.getBoundingClientRect();
    return rect && size ? size.width / rect.width : 1;
  };

  const toPhoto = (event: PointerEvent<HTMLCanvasElement>): Point => {
    const rect = event.currentTarget.getBoundingClientRect();
    const factor = scale();
    return { x: (event.clientX - rect.left) * factor, y: (event.clientY - rect.top) * factor };
  };

  const onPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (disabled || !size || (event.pointerType === "mouse" && event.button !== 0)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const stroke = { size: brush * scale(), points: [toPhoto(event)] };
    strokeRef.current = { pointerId: event.pointerId, stroke };
    const context = canvasRef.current?.getContext("2d");
    if (context) drawStroke(context, stroke, STROKE_COLOR);
  };

  const onPointerMove = (event: PointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setCursor({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    const active = strokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const previous = active.stroke.points[active.stroke.points.length - 1];
    const point = toPhoto(event);
    active.stroke.points.push(point);
    // Draw only the new segment while painting; the full redraw happens when the stroke ends.
    const context = canvasRef.current?.getContext("2d");
    if (context) drawStroke(context, { size: active.stroke.size, points: [previous, point] }, STROKE_COLOR);
  };

  const finishStroke = (event: PointerEvent<HTMLCanvasElement>) => {
    const active = strokeRef.current;
    if (!active || active.pointerId !== event.pointerId) return;
    strokeRef.current = null;
    setStrokes((current) => [...current, active.stroke].slice(-MAX_UNDO));
  };

  return (
    <div className="mask-painter">
      <div className="mask-stage">
        <img
          src={src}
          alt="Your photo. Paint over what you want to remove."
          onLoad={(event) => {
            // The server shrinks the photo to 2048 px, so a bigger mask adds nothing. Capping it
            // also keeps the canvas under Safari's size limit for large phone photos.
            const { naturalWidth, naturalHeight } = event.currentTarget;
            setSize(fitSize(naturalWidth, naturalHeight, MASK_MAX_SIDE));
          }}
          draggable={false}
        />
        {size && (
          <canvas
            ref={canvasRef}
            width={size.width}
            height={size.height}
            className={disabled ? "is-disabled" : undefined}
            aria-hidden="true"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onPointerLeave={() => setCursor(null)}
          />
        )}
        {cursor && !disabled && (
          <span className="mask-cursor" style={{ left: cursor.x, top: cursor.y, width: brush, height: brush }} aria-hidden="true" />
        )}
      </div>
      <div className="mask-tools">
        <label className="mask-brush">
          <span>Brush</span>
          <input
            type="range"
            min={MIN_BRUSH}
            max={MAX_BRUSH}
            value={brush}
            disabled={disabled}
            onChange={(event) => setBrush(Number(event.target.value))}
            aria-label="Brush size"
          />
          <b>{brush} px</b>
        </label>
        <button type="button" className="text-link" disabled={disabled || !strokes.length} onClick={() => setStrokes((current) => current.slice(0, -1))}>
          <Icon name="i-undo" /> Undo
        </button>
        <button type="button" className="text-link" disabled={disabled || !strokes.length} onClick={() => setStrokes([])}>
          Clear
        </button>
      </div>
      <small className="tool-hint">Paint over what you want to remove. Press [ and ] to change the brush size.</small>
    </div>
  );
}
