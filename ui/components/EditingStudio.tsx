"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ChangeEvent, DragEvent, PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon, { IconName } from "./Icon";
import { useToast } from "./ToastProvider";
import { AiProgress, describeAiStage, removeBackgroundWithAi as runAiBackgroundRemoval } from "@/lib/background-ai";
import {
  applyLasso,
  applyMask,
  autoRemoveBackground,
  Bounds,
  Camera,
  combineAiMask,
  createWorkingMask,
  DEFAULT_SETTINGS,
  EditSettings,
  effectPresets,
  eraseSimilarArea,
  exportBounds,
  MIN_STICKER_SIZE,
  Overlay,
  overlayContains,
  overlaySize,
  paintMask,
  Point,
  prepareStickerArt,
  renderExport,
  renderPreview,
  ShapeKind,
  ShapeOverlay,
  SHAPE_KINDS,
  SHAPES,
  StickerSource,
  stickerRect,
  TextAlign,
  TextOverlay,
} from "@/lib/sticker-editor";

type Tab = "style" | "adjust" | "effects" | "text" | "shapes" | "background" | "remove";
type CutMode = "none" | "eraser" | "restore" | "wand" | "lasso-keep" | "lasso-erase";
type StretchHandle = "tl" | "tm" | "tr" | "ml" | "mr" | "bl" | "bm" | "br";

/** `group` marks the change being merged into one undo step (a slider drag, typing, a drag on the canvas). */
type HistoryState = {
  past: EditSettings[];
  present: EditSettings;
  future: EditSettings[];
  group: { key: string; at: number } | null;
};
type ImageSource = { url: string; name: string };

type Interaction =
  | { mode: "move"; id: string; pointerId: number; dx: number; dy: number }
  | { mode: "resize"; id: string; pointerId: number; startSize: number; startDistance: number }
  | { mode: "rotate"; id: string; pointerId: number }
  | { mode: "move-sticker"; pointerId: number; start: Bounds; startPoint: Point }
  | { mode: "stretch"; pointerId: number; handle: StretchHandle; start: Bounds; startPoint: Point }
  | { mode: "lasso"; pointerId: number }
  | { mode: "brush"; pointerId: number; last: Point; mask: HTMLCanvasElement };

const HISTORY_LIMIT = 100;
/** Zoom levels in percent of real pixels (100% = one sticker pixel per screen pixel). */
const ZOOM_STEPS = [5, 10, 25, 50, 75, 100, 150, 200, 300, 400, 600, 800, 1200, 1600];
const MIN_SCALE = ZOOM_STEPS[0] / 100;
const MAX_SCALE = ZOOM_STEPS[ZOOM_STEPS.length - 1] / 100;
const VIEW_ROTATE_STEP = 15;
const DEFAULT_CAMERA: Camera = { x: 0, y: 0, scale: 1, rotation: 0 };

/** Rotates a vector by `degrees` (screen direction: positive is clockwise). */
function rotateVector(x: number, y: number, degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

function wrapDegrees(degrees: number) {
  let value = degrees % 360;
  if (value > 180) value -= 360;
  if (value <= -180) value += 360;
  return value;
}
const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const STRETCH_HANDLES: StretchHandle[] = ["tl", "tm", "tr", "ml", "mr", "bl", "bm", "br"];
const MIN_BRUSH = 2;
/** Works well for plain white or solid backgrounds without eating into the sticker. */
const DEFAULT_TOLERANCE = 20;
const MAX_BRUSH = 200;

const backgroundSwatches = [
  { value: "transparent", label: "Transparent" },
  { value: "#ffffff", label: "White" },
  { value: "#1f1b2b", label: "Black" },
  { value: "#2f6fe4", label: "Blue" },
  { value: "#8f7cf0", label: "Purple" },
  { value: "#c9c3f5", label: "Lavender" },
  { value: "#f6a43c", label: "Orange" },
];

const borderSwatches = [
  { value: "#ffffff", label: "White" },
  { value: "#1f1b2b", label: "Black" },
  { value: "#6747d9", label: "Purple" },
  { value: "#f6a43c", label: "Orange" },
];

const paintSwatches = [
  { value: "#ffffff", label: "White" },
  { value: "#1f1b2b", label: "Black" },
  { value: "#e5484d", label: "Red" },
  { value: "#f6a43c", label: "Orange" },
  { value: "#f5d90a", label: "Yellow" },
  { value: "#30a46c", label: "Green" },
  { value: "#2f6fe4", label: "Blue" },
  { value: "#6747d9", label: "Purple" },
  { value: "#e93d82", label: "Pink" },
];

const fontOptions = [
  { label: "DM Sans", value: '"DM Sans", sans-serif' },
  { label: "Space Grotesk", value: '"Space Grotesk", sans-serif' },
  { label: "Impact", value: 'Impact, "Arial Black", sans-serif' },
  { label: "Comic", value: '"Comic Sans MS", "Comic Neue", cursive' },
  { label: "Georgia", value: "Georgia, serif" },
];

const shapeOptions = SHAPE_KINDS.map((id) => ({ id, label: SHAPES[id].label }));

const cutModes: Array<{ id: Exclude<CutMode, "none">; label: string; help: string }> = [
  { id: "eraser", label: "Eraser brush", help: "Paint over any area to erase it. Change the brush size below, or press [ and ]." },
  { id: "restore", label: "Restore brush", help: "Paint over erased areas to bring them back. Change the brush size below, or press [ and ]." },
  { id: "wand", label: "Magic eraser", help: "Click an area on the sticker to erase it and similar connected colours." },
  { id: "lasso-keep", label: "Lasso: keep", help: "Draw around the part you want to keep. Everything outside the line is removed." },
  { id: "lasso-erase", label: "Lasso: erase", help: "Draw around a part you want to remove. Everything inside the line is erased." },
];

const tools: Array<{ id: Tab | "layers"; label: string; icon: IconName; soon?: string }> = [
  { id: "text", label: "Text", icon: "i-text" },
  { id: "shapes", label: "Shapes", icon: "i-shapes" },
  { id: "effects", label: "Effects", icon: "i-sparkle" },
  { id: "background", label: "Background", icon: "i-background" },
  { id: "remove", label: "Remove", icon: "i-eraser" },
  { id: "layers", label: "Layers", icon: "i-layers", soon: "Layers are not available in this demo yet." },
];

function newId() {
  return Math.random().toString(36).slice(2, 10);
}

/** New rectangle after dragging a stretch handle. The opposite side stays put. */
function stretchRect(start: Bounds, handle: StretchHandle, dx: number, dy: number, keepRatio: boolean): Bounds {
  const vertical = handle[0];
  const horizontal = handle[1];
  let width = start.width;
  let height = start.height;
  if (horizontal === "l") width = start.width - dx;
  if (horizontal === "r") width = start.width + dx;
  if (vertical === "t") height = start.height - dy;
  if (vertical === "b") height = start.height + dy;
  width = Math.max(MIN_STICKER_SIZE, width);
  height = Math.max(MIN_STICKER_SIZE, height);

  if (keepRatio) {
    const scale =
      horizontal === "m" ? height / start.height : vertical === "m" ? width / start.width : Math.max(width / start.width, height / start.height);
    width = Math.max(MIN_STICKER_SIZE, start.width * scale);
    height = Math.max(MIN_STICKER_SIZE, start.height * scale);
  }

  let x = start.x;
  let y = start.y;
  if (horizontal === "l") x = start.x + start.width - width;
  else if (horizontal === "m" && keepRatio) x = start.x + (start.width - width) / 2;
  if (vertical === "t") y = start.y + start.height - height;
  else if (vertical === "m" && keepRatio) y = start.y + (start.height - height) / 2;
  return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
}

/** Only allow sticker images served by this app's own /outputs route. */
function safeSourceFromParam(value: string | null): ImageSource | null {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return null;
  try {
    const url = new URL(value, "http://stickerlab.local");
    if (url.origin !== "http://stickerlab.local" || !url.pathname.startsWith("/outputs/")) return null;
    const name = url.pathname.split("/").pop() || "sticker.png";
    return { url: url.pathname + url.search, name };
  } catch {
    return null;
  }
}

function Toggle({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <div className="ed-row">
      <label className="ed-label" htmlFor={id}>{label}</label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        className={`ed-switch${checked ? " on" : ""}`}
        onClick={() => onChange(!checked)}
      >
        <span />
      </button>
    </div>
  );
}

function Slider({
  id,
  label,
  value,
  min,
  max,
  unit,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  unit: string;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const percent = ((value - min) / (max - min)) * 100;
  return (
    <div className={`ed-slider${disabled ? " is-disabled" : ""}`}>
      <label className="ed-sublabel" htmlFor={id}>{label}</label>
      <div className="ed-slider-row">
        <input
          id={id}
          type="range"
          min={min}
          max={max}
          value={value}
          disabled={disabled}
          style={{ "--fill": `${percent}%` } as React.CSSProperties}
          onChange={(event) => onChange(Number(event.target.value))}
        />
        <output htmlFor={id}>{value}{unit}</output>
      </div>
    </div>
  );
}

function Swatches({
  label,
  value,
  options,
  small,
  disabled,
  onChange,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  small?: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div className={`ed-swatches${small ? " small" : ""}${disabled ? " is-disabled" : ""}`} role="radiogroup" aria-label={label}>
      {options.map((swatch) => (
        <button
          key={swatch.value}
          type="button"
          role="radio"
          aria-checked={value === swatch.value}
          aria-label={swatch.label}
          title={swatch.label}
          disabled={disabled}
          className={`ed-swatch${swatch.value === "transparent" ? " transparent" : ""}${value === swatch.value ? " selected" : ""}`}
          style={swatch.value === "transparent" ? undefined : { background: swatch.value }}
          onClick={() => onChange(swatch.value)}
        />
      ))}
    </div>
  );
}

function ShapeIcon({ shape }: { shape: ShapeKind }) {
  return (
    <svg className="ed-shape-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={SHAPES[shape].path} />
    </svg>
  );
}

export default function EditingStudio() {
  const searchParams = useSearchParams();
  const { showToast } = useToast();

  const [uploadedSource, setUploadedSource] = useState<ImageSource | null>(null);
  /** A ?src= link the user removed; it must not load again until the URL changes. */
  const [dismissedSrc, setDismissedSrc] = useState<string | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryState>({ past: [], present: DEFAULT_SETTINGS, future: [], group: null });
  const [masks, setMasks] = useState<Record<string, HTMLCanvasElement>>({});
  const [tab, setTab] = useState<Tab>("style");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stickerSelected, setStickerSelected] = useState(true);
  const [cutMode, setCutMode] = useState<CutMode>("none");
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [brushSize, setBrushSize] = useState(30);
  const [brushCursor, setBrushCursor] = useState<Point | null>(null);
  /** The mask being painted by the current brush stroke; a new object per segment triggers a redraw. */
  const [liveMask, setLiveMask] = useState<{ canvas: HTMLCanvasElement } | null>(null);
  /** View only: which part of the scene is shown, how big and how turned. Never part of undo or export. */
  const [camera, setCamera] = useState<Camera>(DEFAULT_CAMERA);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  /** Corner handles keep the sticker's proportions unless this is off (Shift flips it). */
  const [keepProportions, setKeepProportions] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [working, setWorking] = useState(false);
  const [aiProgress, setAiProgress] = useState<AiProgress | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [handTool, setHandTool] = useState(false);
  const [spaceHeld, setSpaceHeld] = useState(false);
  const [panning, setPanning] = useState(false);
  const [fontsVersion, setFontsVersion] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textInputRef = useRef<HTMLTextAreaElement>(null);
  const interactionRef = useRef<Interaction | null>(null);
  const editorRef = useRef<HTMLElement>(null);
  const panRef = useRef<{ pointerId: number; x: number; y: number; camera: Camera } | null>(null);
  /** Set when a new image loads, so the view fits it once the stage is measured. */
  const needsFitRef = useRef(true);

  const settings = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;
  const selected = settings.overlays.find((overlay) => overlay.id === selectedId) ?? null;
  const selectedText = selected?.kind === "text" ? selected : null;
  const selectedShape = selected?.kind === "shape" ? selected : null;
  const currentMask = settings.maskId ? masks[settings.maskId] ?? null : null;

  // A generated sticker can be passed as ?src=/outputs/...; an upload replaces it.
  // Removing the image dismisses that link so it doesn't load again.
  const srcParam = searchParams.get("src");
  const paramSource = useMemo(
    () => (srcParam && srcParam === dismissedSrc ? null : safeSourceFromParam(srcParam)),
    [srcParam, dismissedSrc],
  );
  const source = uploadedSource ?? paramSource;
  const paramError =
    srcParam && srcParam !== dismissedSrc && !paramSource && !uploadedSource ? "That sticker link is not valid. Upload a sticker instead." : null;

  // The sticker after background removal. During a brush stroke the live mask is shown.
  const sticker = useMemo<StickerSource | null>(() => {
    if (!image) return null;
    const mask = liveMask?.canvas ?? currentMask;
    return {
      source: mask ? applyMask(image, mask) : image,
      width: image.naturalWidth,
      height: image.naturalHeight,
    };
  }, [image, currentMask, liveMask]);

  // Sticker art (adjustments, stretch, border) is rebuilt only when those change,
  // so panning, zooming and moving text stay smooth.
  const art = useMemo(
    () => (sticker ? prepareStickerArt(sticker, settings) : null),
    // Only the settings that change the art itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      sticker,
      settings.sticker,
      settings.border,
      settings.borderSize,
      settings.borderColor,
      settings.shadow,
      settings.shadowBlur,
      settings.brightness,
      settings.contrast,
      settings.saturation,
      settings.effect,
    ],
  );
  const rect = sticker ? stickerRect(sticker, settings) : null;

  // Canvas only uses web fonts once they are loaded, so load them and redraw.
  useEffect(() => {
    if (!("fonts" in document)) return;
    let cancelled = false;
    Promise.all([
      document.fonts.load('500 48px "DM Sans"'),
      document.fonts.load('700 48px "DM Sans"'),
      document.fonts.load('500 48px "Space Grotesk"'),
      document.fonts.load('700 48px "Space Grotesk"'),
    ])
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setFontsVersion((version) => version + 1);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Decode the current source. A new image starts with no cut-out and its natural size.
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      setImage(img);
      setLoadError(null);
      needsFitRef.current = true;
      setMasks({});
      setStickerSelected(true);
      setHistory((current) => ({ past: [], present: { ...current.present, sticker: null, maskId: null }, future: [], group: null }));
    };
    img.onerror = () => {
      if (cancelled) return;
      setImage(null);
      setLoadError("Could not load this image. Try another PNG, JPG or WEBP file.");
    };
    img.src = source.url;
    return () => {
      cancelled = true;
    };
  }, [source]);

  // Release object URLs created for uploads.
  useEffect(() => {
    if (!uploadedSource) return;
    const url = uploadedSource.url;
    return () => URL.revokeObjectURL(url);
  }, [uploadedSource]);

  // Track the stage size; the preview canvas always covers the whole stage.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const measure = () =>
      setStageSize((size) =>
        size.width === stage.clientWidth && size.height === stage.clientHeight ? size : { width: stage.clientWidth, height: stage.clientHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [image]);

  /** Fit the sticker (plus its text and shapes) on screen, straight. */
  const fitView = useCallback(() => {
    if (!sticker || !stageSize.width || !stageSize.height) return;
    const area = exportBounds(sticker, settings);
    const scale = Math.min((stageSize.width - 80) / area.width, (stageSize.height - 80) / area.height, 4);
    setCamera({
      x: area.x + area.width / 2,
      y: area.y + area.height / 2,
      scale: Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale)),
      rotation: 0,
    });
  }, [sticker, settings, stageSize]);

  // A new image starts fitted. After that, edits never move or resize the view.
  useEffect(() => {
    if (!needsFitRef.current || !sticker || !stageSize.width) return;
    needsFitRef.current = false;
    fitView();
  }, [sticker, stageSize, fitView]);

  // Redraw whenever the sticker, a setting, the view or the stage size changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !sticker || !stageSize.width) return;
    renderPreview(canvas, sticker, settings, art, camera, stageSize.width, stageSize.height);
  }, [sticker, settings, art, camera, stageSize, fontsVersion]);

  /**
   * Apply a change. Rapid changes with the same coalesceKey (slider drags, typing,
   * dragging on the canvas) form one undo step.
   */
  const update = useCallback(
    (patch: Partial<EditSettings> | ((current: EditSettings) => Partial<EditSettings>), coalesceKey?: string) => {
      const now = Date.now();
      setHistory((current) => {
        const changes = typeof patch === "function" ? patch(current.present) : patch;
        const changed = (Object.keys(changes) as Array<keyof EditSettings>).some(
          (key) => JSON.stringify(changes[key]) !== JSON.stringify(current.present[key]),
        );
        // Ignore changes that don't change anything, so they never become empty undo steps.
        if (!changed) return current;
        const group = current.group;
        // A canvas drag is always one step; slider drags and typing merge while they keep going.
        const coalesce = Boolean(
          coalesceKey && group && group.key === coalesceKey && (interactionRef.current || now - group.at < 700),
        );
        return {
          past: coalesce ? current.past : [...current.past, current.present].slice(-HISTORY_LIMIT),
          present: { ...current.present, ...changes },
          future: [],
          group: coalesceKey ? { key: coalesceKey, at: now } : null,
        };
      });
    },
    [],
  );

  /** Ends the current group, so the next change becomes its own undo step. */
  const endChangeGroup = useCallback(() => {
    setHistory((current) => (current.group ? { ...current, group: null } : current));
  }, []);

  const updateOverlay = useCallback(
    (id: string, patch: Partial<TextOverlay> | Partial<ShapeOverlay>, coalesceKey?: string) => {
      update(
        (current) => ({
          overlays: current.overlays.map((overlay) => (overlay.id === id ? ({ ...overlay, ...patch } as Overlay) : overlay)),
        }),
        coalesceKey,
      );
    },
    [update],
  );

  const removeOverlay = useCallback(
    (id: string) => {
      update((current) => ({ overlays: current.overlays.filter((overlay) => overlay.id !== id) }));
      setSelectedId(null);
    },
    [update],
  );

  /** Store a new cut-out mask and make it the current one (undoable). */
  const commitMask = useCallback(
    (mask: HTMLCanvasElement) => {
      const id = newId();
      setMasks((current) => ({ ...current, [id]: mask }));
      update({ maskId: id });
    },
    [update],
  );

  const undo = useCallback(() => {
    if (interactionRef.current) return;
    setHistory((current) => {
      if (!current.past.length) return current;
      return {
        past: current.past.slice(0, -1),
        present: current.past[current.past.length - 1],
        future: [current.present, ...current.future],
        group: null,
      };
    });
  }, []);

  const redo = useCallback(() => {
    if (interactionRef.current) return;
    setHistory((current) => {
      if (!current.future.length) return current;
      return {
        past: [...current.past, current.present].slice(-HISTORY_LIMIT),
        present: current.future[0],
        future: current.future.slice(1),
        group: null,
      };
    });
  }, []);

  const openTab = useCallback((next: Tab) => {
    setTab(next);
    if (next !== "remove") setCutMode("none");
  }, []);

  /**
   * Full screen: the editor covers the whole window (CSS), and the browser also goes
   * full screen when it allows it. If the browser refuses, the CSS mode still works.
   */
  const toggleFullscreen = useCallback(() => {
    const next = !fullscreen;
    setFullscreen(next);
    if (next && document.fullscreenEnabled && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => undefined);
    } else if (!next && document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    }
  }, [fullscreen]);

  useEffect(() => {
    document.body.classList.toggle("editor-fullscreen", fullscreen);
    return () => document.body.classList.remove("editor-fullscreen");
  }, [fullscreen]);

  // Leaving browser full screen (Esc or F11) also leaves the editor's full screen.
  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setFullscreen(false);
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => {
      document.removeEventListener("fullscreenchange", onChange);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditor = Boolean(target && (target === document.body || editorRef.current?.contains(target)));

      // Undo/redo use the editor's history everywhere in the editor, including the text box,
      // so Ctrl+Z never falls through to the browser's own (broken for React) input undo.
      if ((event.ctrlKey || event.metaKey) && inEditor) {
        const key = event.key.toLowerCase();
        if (key === "z" && !event.shiftKey) {
          event.preventDefault();
          undo();
        } else if ((key === "z" && event.shiftKey) || key === "y") {
          event.preventDefault();
          redo();
        }
        return;
      }

      const typing = Boolean(
        target && (target.tagName === "TEXTAREA" || target.tagName === "SELECT" || (target.tagName === "INPUT" && (target as HTMLInputElement).type !== "range")),
      );
      if (typing || event.ctrlKey || event.metaKey) return;

      if ((cutMode === "eraser" || cutMode === "restore") && (event.key === "[" || event.key === "]")) {
        event.preventDefault();
        setBrushSize((size) => Math.min(MAX_BRUSH, Math.max(MIN_BRUSH, size + (event.key === "]" ? 5 : -5))));
        return;
      }

      if (event.key === "Escape") {
        // Esc first cancels a tool or selection; with nothing left to cancel it leaves full screen.
        if (cutMode === "none" && !selectedId && fullscreen) {
          toggleFullscreen();
          return;
        }
        setCutMode("none");
        setSelectedId(null);
        setStickerSelected(false);
        return;
      }
      if (event.key === "f" && image && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        toggleFullscreen();
        return;
      }
      if ((event.key === "r" || event.key === "R") && image && !event.altKey) {
        event.preventDefault();
        const step = event.shiftKey ? -VIEW_ROTATE_STEP : VIEW_ROTATE_STEP;
        setCamera((current) => ({ ...current, rotation: wrapDegrees(current.rotation + step) }));
        return;
      }
      if (event.key === "h" && image && !event.altKey && !event.shiftKey) {
        event.preventDefault();
        setHandTool((value) => !value);
        return;
      }
      if (!event.key.startsWith("Arrow") && event.key !== "Delete" && event.key !== "Backspace") return;
      if (target?.tagName === "INPUT") return;

      if (selectedId && (event.key === "Delete" || event.key === "Backspace")) {
        event.preventDefault();
        removeOverlay(selectedId);
        return;
      }
      if (!event.key.startsWith("Arrow") || (!selectedId && !stickerSelected)) return;

      event.preventDefault();
      const step = event.shiftKey ? 10 : 2;
      const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
      const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
      if (selectedId) {
        update(
          (current) => ({
            overlays: current.overlays.map((overlay) =>
              overlay.id === selectedId ? { ...overlay, x: overlay.x + dx, y: overlay.y + dy } : overlay,
            ),
          }),
          `move-${selectedId}`,
        );
      } else if (image) {
        update((current) => {
          const start = current.sticker ?? { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight };
          return { sticker: { ...start, x: start.x + dx, y: start.y + dy } };
        }, "move-sticker");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [undo, redo, selectedId, stickerSelected, image, removeOverlay, update, cutMode, fullscreen, toggleFullscreen]);

  const openFile = (file: File | undefined) => {
    if (!file) return;
    if (!ACCEPTED_TYPES.includes(file.type)) {
      showToast("Please choose a PNG, JPG or WEBP image.");
      return;
    }
    setUploadedSource({ url: URL.createObjectURL(file), name: file.name });
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    openFile(event.target.files?.[0]);
    event.target.value = "";
  };

  /** Removes the image and every edit, back to the empty "Drop a sticker here" canvas. */
  const removeImage = () => {
    if (working) return;
    const hasEdits = history.past.length > 0 || settings.overlays.length > 0;
    if (hasEdits && !window.confirm("Remove this image? Your edits to it will be lost.")) return;
    interactionRef.current = null;
    setUploadedSource(null);
    setImage(null);
    setLoadError(null);
    setMasks({});
    setLiveMask(null);
    setSelectedId(null);
    setStickerSelected(true);
    setCutMode("none");
    setLassoPoints([]);
    setBrushCursor(null);
    setHistory({ past: [], present: DEFAULT_SETTINGS, future: [], group: null });
    needsFitRef.current = true;
    if (srcParam) {
      setDismissedSrc(srcParam);
      // Drop ?src= from the address bar so a refresh doesn't bring the image back.
      // Next.js keeps useSearchParams in sync with the native history API.
      window.history.replaceState(null, "", "/editing");
    }
    showToast("Image removed. Upload or drop a new one.");
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    openFile(event.dataTransfer.files?.[0]);
  };

  /**
   * Zoom the view, keeping the scene point under (clientX, clientY) in place. Without a
   * point it zooms around the middle of the stage.
   */
  const zoomTo = useCallback((next: number | ((current: number) => number), clientX?: number, clientY?: number) => {
    const stage = stageRef.current;
    let offset = { x: 0, y: 0 };
    if (stage && clientX !== undefined && clientY !== undefined) {
      const box = stage.getBoundingClientRect();
      offset = { x: clientX - (box.left + box.width / 2), y: clientY - (box.top + box.height / 2) };
    }
    setCamera((current) => {
      const value = typeof next === "function" ? next(current.scale) : next;
      const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, value));
      // The scene point under the cursor stays put: move the centre by the difference.
      const local = rotateVector(offset.x, offset.y, -current.rotation);
      const shift = 1 / current.scale - 1 / scale;
      return { ...current, scale, x: current.x + local.x * shift, y: current.y + local.y * shift };
    });
  }, []);

  const changeZoom = (direction: 1 | -1) => {
    zoomTo((current) => {
      const percent = current * 100;
      if (direction > 0) return (ZOOM_STEPS.find((step) => step > percent + 0.5) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1]) / 100;
      return ([...ZOOM_STEPS].reverse().find((step) => step < percent - 0.5) ?? ZOOM_STEPS[0]) / 100;
    });
  };

  /** Turns the view around the middle of the screen. The sticker itself never rotates. */
  const rotateView = useCallback((degrees: number) => {
    setCamera((current) => ({ ...current, rotation: wrapDegrees(current.rotation + degrees) }));
  }, []);

  // The mouse wheel only zooms (around the cursor) — it never scrolls or moves the view.
  // Moving the view is done by dragging: Space + drag, the hand tool or the middle button.
  // React's wheel handler is passive, so this is a native listener that can stop the page scrolling.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !image) return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? stage.clientHeight : 1;
      const delta = (event.deltaY || event.deltaX) * unit;
      // Trackpad pinch sends small Ctrl + wheel steps, so it gets a stronger factor.
      const factor = Math.exp(-delta * (event.ctrlKey ? 0.01 : 0.0015));
      zoomTo((current) => current * factor, event.clientX, event.clientY);
    };
    stage.addEventListener("wheel", onWheel, { passive: false });
    return () => stage.removeEventListener("wheel", onWheel);
  }, [image, zoomTo]);

  // Hold Space to pan with the mouse, like in Photoshop.
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const element = target as HTMLElement | null;
      return Boolean(element && (element.tagName === "TEXTAREA" || element.tagName === "SELECT" || element.tagName === "INPUT" || element.isContentEditable));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Space" || isTyping(event.target)) return;
      event.preventDefault();
      setSpaceHeld(true);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") setSpaceHeld(false);
    };
    const onBlur = () => setSpaceHeld(false);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  const panReady = handTool || spaceHeld;

  // Panning runs in the capture phase so it wins over the canvas tools underneath.
  const onStagePointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage || !image || !(panReady || event.button === 1)) return;
    event.preventDefault();
    event.stopPropagation();
    panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, camera };
    stage.setPointerCapture(event.pointerId);
    setPanning(true);
  };

  const onStagePointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const start = pan.camera;
    const local = rotateVector(event.clientX - pan.x, event.clientY - pan.y, -start.rotation);
    setCamera({ ...start, x: start.x - local.x / start.scale, y: start.y - local.y / start.scale });
  };

  const onStagePointerUpCapture = (event: PointerEvent<HTMLDivElement>) => {
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.stopPropagation();
    panRef.current = null;
    setPanning(false);
    if (stageRef.current?.hasPointerCapture(event.pointerId)) stageRef.current.releasePointerCapture(event.pointerId);
  };

  const chooseTool = (id: (typeof tools)[number]["id"]) => {
    if (id === "layers") return;
    openTab(id);
    if (id === "text" && selected?.kind !== "text") setSelectedId(null);
    if (id === "shapes" && selected?.kind !== "shape") setSelectedId(null);
  };

  /** Place new layers near the sticker's centre, nudged so repeated adds don't stack exactly. */
  const nextPosition = () => {
    if (!rect) return { x: 0, y: 0 };
    const offset = (settings.overlays.length % 5) * Math.round(rect.width * 0.04);
    return { x: rect.x + rect.width / 2 + offset, y: rect.y + rect.height / 2 + offset };
  };

  const addText = () => {
    if (!rect) {
      showToast("Add a sticker before adding text.");
      return;
    }
    const position = nextPosition();
    const overlay: TextOverlay = {
      id: newId(),
      kind: "text",
      x: position.x,
      y: Math.min(rect.y + rect.height * 0.85, position.y + rect.height * 0.3),
      rotation: 0,
      text: "Your text",
      font: fontOptions[0].value,
      size: Math.max(16, Math.round(rect.width * 0.11)),
      color: "#1f1b2b",
      bold: true,
      align: "center",
      outline: true,
      outlineColor: "#ffffff",
    };
    update((current) => ({ overlays: [...current.overlays, overlay] }));
    setSelectedId(overlay.id);
    openTab("text");
    requestAnimationFrame(() => {
      textInputRef.current?.focus();
      textInputRef.current?.select();
    });
  };

  const addShape = (shape: ShapeKind) => {
    if (!rect) {
      showToast("Add a sticker before adding shapes.");
      return;
    }
    const position = nextPosition();
    const overlay: ShapeOverlay = {
      id: newId(),
      kind: "shape",
      x: position.x,
      y: position.y,
      rotation: 0,
      shape,
      size: Math.max(24, Math.round(Math.min(rect.width, rect.height) * 0.22)),
      color: "#f5d90a",
      filled: true,
    };
    update((current) => ({ overlays: [...current.overlays, overlay] }));
    setSelectedId(overlay.id);
    openTab("shapes");
  };

  /* ---------- Background removal ---------- */

  /** Runs a slow pixel operation after the "working" state has painted. */
  const runCutout = (operation: () => HTMLCanvasElement | null, emptyMessage: string) => {
    setWorking(true);
    window.setTimeout(() => {
      try {
        const result = operation();
        if (result) commitMask(result);
        else showToast(emptyMessage);
      } catch {
        showToast("Could not edit this image's pixels. Try uploading it again.");
      } finally {
        setWorking(false);
      }
    }, 20);
  };

  const removeWholeBackground = () => {
    if (!image) return;
    runCutout(
      () => autoRemoveBackground(image, currentMask, tolerance),
      "No plain background found around the edges. Try a higher tolerance, or use the lasso.",
    );
  };

  /** The photo as a PNG, sent to the in-browser AI model. Nothing leaves the device. */
  const imageAsPng = (source: HTMLImageElement) =>
    new Promise<Blob>((resolve, reject) => {
      const canvas = document.createElement("canvas");
      canvas.width = source.naturalWidth;
      canvas.height = source.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Canvas unavailable"));
        return;
      }
      ctx.drawImage(source, 0, 0);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not read this image."))), "image/png");
    });

  /** AI cut-out, using the model files served by this app. */
  const removeBackgroundWithAI = async () => {
    if (!image || working) return;
    const maskBefore = currentMask;
    setWorking(true);
    setAiProgress({ stage: "starting", fraction: 0 });
    try {
      const photo = await imageAsPng(image);
      const cutout = await runAiBackgroundRemoval(photo, setAiProgress);
      const bitmap = await createImageBitmap(cutout);
      commitMask(combineAiMask(bitmap, image, maskBefore));
      bitmap.close();
      showToast("Background removed with AI. Use the eraser or restore brush to tidy the edges.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      showToast(
        /fetch|network|load|404/i.test(message)
          ? "The AI model could not be loaded. In the ui folder run: npm run models:download"
          : `The AI background remover could not process this image. ${message}`,
      );
    } finally {
      setWorking(false);
      setAiProgress(null);
    }
  };

  /** Scene point → pixel of the original image, taking move and stretch into account. */
  const toImagePixel = (point: Point): Point | null => {
    if (!image || !rect) return null;
    return {
      x: ((point.x - rect.x) * image.naturalWidth) / rect.width,
      y: ((point.y - rect.y) * image.naturalHeight) / rect.height,
    };
  };

  /* ---------- Canvas interaction ---------- */

  const maxTextSize = Math.max(120, Math.round(Math.max(rect?.width ?? 512, rect?.height ?? 512) * 0.6));
  const maxShapeSize = Math.max(120, Math.round(Math.max(rect?.width ?? 512, rect?.height ?? 512) * 1.2));

  /** Convert a screen position to scene coordinates through the camera. */
  const toScenePoint = (clientX: number, clientY: number): Point => {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const box = stage.getBoundingClientRect();
    const local = rotateVector(clientX - (box.left + box.width / 2), clientY - (box.top + box.height / 2), -camera.rotation);
    return { x: camera.x + local.x / camera.scale, y: camera.y + local.y / camera.scale };
  };

  const hitTest = (x: number, y: number) => {
    for (let index = settings.overlays.length - 1; index >= 0; index -= 1) {
      const overlay = settings.overlays[index];
      if (overlayContains(overlay, x, y)) return overlay;
    }
    return null;
  };

  const insideSticker = (point: Point) =>
    Boolean(rect && point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height);

  const beginInteraction = (interaction: Interaction, element: Element, pointerId: number) => {
    interactionRef.current = interaction;
    element.setPointerCapture(pointerId);
  };

  const onCanvasPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !image || !rect) return;
    const point = toScenePoint(event.clientX, event.clientY);
    event.preventDefault();

    if (cutMode === "eraser" || cutMode === "restore") {
      const mask = createWorkingMask(image, currentMask);
      paintMask(mask, image, rect, point, point, brushSize, cutMode === "eraser" ? "erase" : "restore");
      setLiveMask({ canvas: mask });
      beginInteraction({ mode: "brush", pointerId: event.pointerId, last: point, mask }, event.currentTarget, event.pointerId);
      return;
    }
    if (cutMode === "wand") {
      const pixel = toImagePixel(point);
      if (!pixel) return;
      runCutout(() => eraseSimilarArea(image, currentMask, tolerance, pixel), "Click on the sticker itself to erase an area.");
      return;
    }
    if (cutMode === "lasso-keep" || cutMode === "lasso-erase") {
      setLassoPoints([point]);
      beginInteraction({ mode: "lasso", pointerId: event.pointerId }, event.currentTarget, event.pointerId);
      return;
    }

    const hit = hitTest(point.x, point.y);
    if (hit) {
      setSelectedId(hit.id);
      setStickerSelected(false);
      openTab(hit.kind === "text" ? "text" : "shapes");
      beginInteraction({ mode: "move", id: hit.id, pointerId: event.pointerId, dx: point.x - hit.x, dy: point.y - hit.y }, event.currentTarget, event.pointerId);
      return;
    }
    setSelectedId(null);
    if (insideSticker(point)) {
      setStickerSelected(true);
      beginInteraction({ mode: "move-sticker", pointerId: event.pointerId, start: rect, startPoint: point }, event.currentTarget, event.pointerId);
    } else {
      setStickerSelected(false);
    }
  };

  const startLayerHandle = (event: PointerEvent<HTMLSpanElement>, mode: "resize" | "rotate") => {
    if (!selected) return;
    event.preventDefault();
    event.stopPropagation();
    if (mode === "resize") {
      const point = toScenePoint(event.clientX, event.clientY);
      const startDistance = Math.max(1, Math.hypot(point.x - selected.x, point.y - selected.y));
      beginInteraction({ mode, id: selected.id, pointerId: event.pointerId, startSize: selected.size, startDistance }, event.currentTarget, event.pointerId);
    } else {
      beginInteraction({ mode, id: selected.id, pointerId: event.pointerId }, event.currentTarget, event.pointerId);
    }
  };

  const startStretch = (event: PointerEvent<HTMLSpanElement>, handle: StretchHandle) => {
    if (!rect) return;
    event.preventDefault();
    event.stopPropagation();
    const point = toScenePoint(event.clientX, event.clientY);
    beginInteraction({ mode: "stretch", pointerId: event.pointerId, handle, start: rect, startPoint: point }, event.currentTarget, event.pointerId);
  };

  // Pointer moves from the canvas and the handles bubble up to this wrapper.
  const onWorkspacePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const point = toScenePoint(event.clientX, event.clientY);
    const interaction = interactionRef.current;
    if (cutMode === "eraser" || cutMode === "restore") setBrushCursor(point);
    if (!interaction || interaction.pointerId !== event.pointerId) {
      if (event.target === canvasRef.current && canvasRef.current) {
        const cursor =
          cutMode === "eraser" || cutMode === "restore"
            ? "none"
            : cutMode !== "none"
              ? "crosshair"
              : hitTest(point.x, point.y) || insideSticker(point)
                ? "move"
                : "default";
        canvasRef.current.style.cursor = cursor;
      }
      return;
    }

    if (interaction.mode === "brush") {
      if (!image || !rect) return;
      paintMask(interaction.mask, image, rect, interaction.last, point, brushSize, cutMode === "restore" ? "restore" : "erase");
      interaction.last = point;
      setLiveMask({ canvas: interaction.mask });
      return;
    }
    if (interaction.mode === "lasso") {
      setLassoPoints((points) => {
        const last = points[points.length - 1];
        return last && Math.hypot(point.x - last.x, point.y - last.y) < 2 ? points : [...points, point];
      });
      return;
    }
    if (interaction.mode === "move-sticker") {
      const start = interaction.start;
      const next = { ...start, x: Math.round(start.x + point.x - interaction.startPoint.x), y: Math.round(start.y + point.y - interaction.startPoint.y) };
      // A click without real movement must not create an undo step.
      if (next.x === Math.round(start.x) && next.y === Math.round(start.y) && !settings.sticker) return;
      update({ sticker: next }, "move-sticker");
      return;
    }
    if (interaction.mode === "stretch") {
      // Corners keep the proportions by default (no Shift needed); edges stretch one way.
      // Shift flips that, for anyone who wants it.
      const corner = interaction.handle[0] !== "m" && interaction.handle[1] !== "m";
      const keepRatio = corner ? keepProportions !== event.shiftKey : event.shiftKey;
      const next = stretchRect(
        interaction.start,
        interaction.handle,
        point.x - interaction.startPoint.x,
        point.y - interaction.startPoint.y,
        keepRatio,
      );
      const start = interaction.start;
      if (!settings.sticker && next.x === start.x && next.y === start.y && next.width === start.width && next.height === start.height) return;
      update({ sticker: next }, "stretch-sticker");
      return;
    }

    const overlay = settings.overlays.find((item) => item.id === interaction.id);
    if (!overlay) return;
    const key = `${interaction.mode}-${interaction.id}`;
    if (interaction.mode === "move") {
      // No limits: text and shapes can go anywhere on the workspace.
      updateOverlay(interaction.id, { x: point.x - interaction.dx, y: point.y - interaction.dy }, key);
    } else if (interaction.mode === "resize") {
      const distance = Math.hypot(point.x - overlay.x, point.y - overlay.y);
      const max = overlay.kind === "text" ? maxTextSize : maxShapeSize;
      const size = Math.round(Math.min(max, Math.max(8, (interaction.startSize * distance) / interaction.startDistance)));
      updateOverlay(interaction.id, { size }, key);
    } else {
      // The rotate handle sits above the box, so pointing straight up means 0°.
      let rotation = (Math.atan2(point.y - overlay.y, point.x - overlay.x) * 180) / Math.PI + 90;
      if (rotation > 180) rotation -= 360;
      rotation = event.shiftKey ? Math.round(rotation / 15) * 15 : Math.round(rotation);
      if (Math.abs(rotation) <= 3) rotation = 0;
      updateOverlay(interaction.id, { rotation }, key);
    }
  };

  const endInteraction = (event: PointerEvent<HTMLDivElement>) => {
    const interaction = interactionRef.current;
    if (!interaction || interaction.pointerId !== event.pointerId) return;
    interactionRef.current = null;
    endChangeGroup();
    const target = event.target as Element;
    if (target.hasPointerCapture?.(event.pointerId)) target.releasePointerCapture(event.pointerId);

    if (interaction.mode === "brush") {
      // The whole stroke becomes one undo step.
      commitMask(interaction.mask);
      setLiveMask(null);
      return;
    }
    if (interaction.mode === "lasso" && image) {
      const points = lassoPoints.map(toImagePixel).filter((point): point is Point => Boolean(point));
      setLassoPoints([]);
      if (points.length < 3) {
        showToast("Draw a loop around the area, then let go.");
        return;
      }
      const mode = cutMode === "lasso-keep" ? "keep" : "erase";
      runCutout(() => applyLasso(image, currentMask, points, mode), "Draw a bigger loop around the area.");
    }
  };

  const onCanvasDoubleClick = () => {
    if (selected?.kind === "text") requestAnimationFrame(() => textInputRef.current?.select());
  };

  const exportSticker = () => {
    if (!sticker) {
      showToast("Add a sticker before exporting.");
      return;
    }
    setExporting(true);
    try {
      const canvas = renderExport(sticker, settings);
      if (!canvas) throw new Error("Canvas unavailable");
      canvas.toBlob((blob) => {
        setExporting(false);
        if (!blob) {
          showToast("Could not export this sticker. Please try again.");
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const baseName = (source?.name || "sticker").replace(/\.[^.]+$/, "");
        link.href = url;
        link.download = `StickerLab_${baseName}_edited.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        showToast("Sticker exported as PNG.");
      }, "image/png");
    } catch {
      setExporting(false);
      showToast("Could not export this sticker. Please try again.");
    }
  };

  /* ---------- Screen geometry ---------- */

  // Editing overlays live in a layer centred on the stage and rotated with the view,
  // so their positions are simply (scene point − camera centre) × zoom.
  const screenScale = camera.scale;
  const zoomPercent = Math.round(camera.scale * 100);
  const toScreen = (value: number, axis: "x" | "y") => (value - camera[axis]) * screenScale;

  let exportBox: React.CSSProperties | null = null;
  if (sticker && screenScale) {
    const area = exportBounds(sticker, settings);
    exportBox = { left: toScreen(area.x, "x"), top: toScreen(area.y, "y"), width: area.width * screenScale, height: area.height * screenScale };
  }

  let stickerBox: React.CSSProperties | null = null;
  if (rect && screenScale) {
    stickerBox = { left: toScreen(rect.x, "x"), top: toScreen(rect.y, "y"), width: rect.width * screenScale, height: rect.height * screenScale };
  }

  let selectionBox: React.CSSProperties | null = null;
  if (selected && screenScale) {
    const size = overlaySize(selected);
    const padding = 6;
    const width = size.width * screenScale + padding * 2;
    const height = size.height * screenScale + padding * 2;
    selectionBox = {
      left: toScreen(selected.x, "x") - width / 2,
      top: toScreen(selected.y, "y") - height / 2,
      width,
      height,
      transform: selected.rotation ? `rotate(${selected.rotation}deg)` : undefined,
    };
  }

  const lassoPath = lassoPoints.map((point) => `${toScreen(point.x, "x").toFixed(1)},${toScreen(point.y, "y").toFixed(1)}`).join(" ");
  const showStretchHandles = Boolean(stickerSelected && !selected && cutMode === "none");
  const activeTool = tab === "text" || tab === "shapes" || tab === "effects" || tab === "background" || tab === "remove" ? tab : null;
  const layerCount = (kind: Overlay["kind"]) => settings.overlays.filter((overlay) => overlay.kind === kind).length;
  const stretched = Boolean(settings.sticker && image && (settings.sticker.width !== image.naturalWidth || settings.sticker.height !== image.naturalHeight));
  const activeCutMode = cutModes.find((mode) => mode.id === cutMode);

  let hint = "Click the sticker and drag to move it. Corner handles resize it evenly, side handles stretch it. Mouse wheel zooms.";
  if (cutMode !== "none" && activeCutMode) hint = `${activeCutMode.help} Tip: mouse wheel zooms, Space + drag moves the view, R rotates the view.`;
  else if (selected) hint = "Drag to move, corners to resize, the top dot to rotate. Arrow keys nudge, Delete removes, Esc deselects.";
  if (panReady) hint = "Drag to move around the workspace. Release Space or turn off the hand tool to keep editing.";

  return (
    <main className="page-content edit-page" ref={editorRef}>
      <input ref={fileInputRef} type="file" accept={ACCEPTED_TYPES.join(",")} hidden onChange={onFileChange} />

      <div className="ed-layout">
        {/* Left: intro + tools */}
        <aside className="ed-card ed-tools">
          <p className="ed-kicker"><Icon name="i-sparkle" /> Editing Studio</p>
          <h1>Edit Your Sticker</h1>
          <p className="ed-intro">Add text, effects and make it truly yours.</p>
          <nav className="ed-tool-list" aria-label="Editing tools">
            {tools.map((tool) => (
              <button
                key={tool.id}
                type="button"
                className={`ed-tool${activeTool === tool.id ? " active" : ""}`}
                aria-pressed={tool.soon ? undefined : activeTool === tool.id}
                data-soon={tool.soon}
                onClick={tool.soon ? undefined : () => chooseTool(tool.id)}
              >
                <Icon name={tool.icon} />
                {tool.label}
                {(tool.id === "text" || tool.id === "shapes") && layerCount(tool.id === "text" ? "text" : "shape") > 0 ? (
                  <span className="ed-count">{layerCount(tool.id === "text" ? "text" : "shape")}</span>
                ) : null}
              </button>
            ))}
          </nav>
          <div className="ed-tools-footer">
            <button type="button" className="button button-secondary ed-upload" onClick={() => fileInputRef.current?.click()}>
              <Icon name="i-upload" />
              {image ? "Replace sticker" : "Upload sticker"}
            </button>
            {image && (
              <button type="button" className="text-link ed-remove-link" disabled={working} onClick={removeImage}>
                <Icon name="i-close" /> Remove image
              </button>
            )}
            <Link className="ed-create-link" href="/create">or create a new pack <span>→</span></Link>
          </div>
        </aside>

        {/* Centre: toolbar + canvas */}
        <section className="ed-card ed-canvas-card" aria-label="Canvas">
          <div className="ed-toolbar">
            <div className="ed-tool-group">
              <button type="button" className="ed-icon-btn" aria-label="Undo (Ctrl+Z)" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}>
                <Icon name="i-undo" />
              </button>
              <button type="button" className="ed-icon-btn" aria-label="Redo (Ctrl+Shift+Z)" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}>
                <Icon name="i-redo" />
              </button>
            </div>
            <div className="ed-tool-group ed-zoom">
              <button type="button" className="ed-icon-btn" aria-label="Zoom out" title="Zoom out (mouse wheel)" disabled={!image || camera.scale <= MIN_SCALE} onClick={() => changeZoom(-1)}>
                <Icon name="i-zoom-out" />
              </button>
              <button type="button" className="ed-value-btn" title="Actual pixels (100%)" disabled={!image || zoomPercent === 100} onClick={() => zoomTo(1)} aria-live="polite">
                {zoomPercent}%
              </button>
              <button type="button" className="ed-icon-btn" aria-label="Zoom in" title="Zoom in (mouse wheel)" disabled={!image || camera.scale >= MAX_SCALE} onClick={() => changeZoom(1)}>
                <Icon name="i-zoom-in" />
              </button>
            </div>
            <div className="ed-tool-group ed-zoom">
              <button type="button" className="ed-icon-btn" aria-label="Rotate view left" title="Rotate view left (Shift+R). Only the view turns; the sticker stays the same." disabled={!image} onClick={() => rotateView(-VIEW_ROTATE_STEP)}>
                <Icon name="i-rotate-left" />
              </button>
              <button type="button" className="ed-value-btn" title="Straighten the view" disabled={!image || camera.rotation === 0} onClick={() => setCamera((current) => ({ ...current, rotation: 0 }))} aria-live="polite">
                {camera.rotation}°
              </button>
              <button type="button" className="ed-icon-btn" aria-label="Rotate view right" title="Rotate view right (R). Only the view turns; the sticker stays the same." disabled={!image} onClick={() => rotateView(VIEW_ROTATE_STEP)}>
                <Icon name="i-rotate-right" />
              </button>
            </div>
            <div className="ed-tool-group">
              <button
                type="button"
                className={`ed-icon-btn${handTool ? " on" : ""}`}
                aria-label="Hand tool"
                aria-pressed={handTool}
                title="Hand tool: drag to move around (or hold Space)"
                disabled={!image}
                onClick={() => setHandTool((value) => !value)}
              >
                <Icon name="i-hand" />
              </button>
              <button type="button" className="ed-icon-btn" aria-label="Fit to screen" title="Fit to screen (resets zoom and view rotation)" disabled={!image} onClick={fitView}>
                <Icon name="i-fit" />
              </button>
              <button
                type="button"
                className={`ed-icon-btn${fullscreen ? " on" : ""}`}
                aria-label={fullscreen ? "Exit full screen" : "Full screen"}
                aria-pressed={fullscreen}
                title={fullscreen ? "Exit full screen (Esc)" : "Full screen (F)"}
                onClick={toggleFullscreen}
              >
                <Icon name={fullscreen ? "i-collapse" : "i-expand"} />
              </button>
            </div>
          </div>

          <div
            ref={stageRef}
            className={`ed-stage${dragOver ? " drag-over" : ""}${panReady ? " pan-ready" : ""}${panning ? " is-panning" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={onDrop}
            onPointerDownCapture={onStagePointerDownCapture}
            onPointerMoveCapture={onStagePointerMoveCapture}
            onPointerUpCapture={onStagePointerUpCapture}
            onPointerCancelCapture={onStagePointerUpCapture}
          >
            {image ? (
              // The canvas covers the whole stage: everywhere you can see is workspace.
              <div
                className={`ed-viewport${cutMode !== "none" ? " is-cutting" : ""}`}
                onPointerMove={onWorkspacePointerMove}
                onPointerUp={endInteraction}
                onPointerCancel={endInteraction}
                onPointerLeave={() => setBrushCursor(null)}
              >
                <canvas
                  ref={canvasRef}
                  role="img"
                  aria-label="Sticker preview with your edits"
                  onPointerDown={onCanvasPointerDown}
                  onDoubleClick={onCanvasDoubleClick}
                />
                {/* Editing marks: centred on the stage and turned with the view. */}
                <div className="ed-layer" style={{ transform: camera.rotation ? `rotate(${camera.rotation}deg)` : undefined }}>
                {exportBox && <span className="ed-export-box" style={exportBox} aria-hidden="true" />}
                {stickerBox && (
                  <span className={`ed-sticker-box${showStretchHandles ? " is-active" : ""}`} style={stickerBox}>
                    {cutMode === "none" && !panReady && (
                      <button
                        type="button"
                        className="ed-remove-image"
                        aria-label="Remove image"
                        title="Remove image"
                        disabled={working}
                        onPointerDown={(event) => event.stopPropagation()}
                        onClick={removeImage}
                      >
                        <Icon name="i-close" />
                      </button>
                    )}
                    {showStretchHandles &&
                      STRETCH_HANDLES.map((handle) => (
                        <span
                          key={handle}
                          className={`ed-handle ${handle}`}
                          role="presentation"
                          title={handle[0] !== "m" && handle[1] !== "m" ? "Drag to resize evenly" : "Drag to stretch this side"}
                          onPointerDown={(event) => startStretch(event, handle)}
                        />
                      ))}
                  </span>
                )}
                {selectionBox && (
                  <span className="ed-layer-box" style={selectionBox}>
                    <span
                      className="ed-rotate-handle"
                      role="presentation"
                      title="Drag to rotate"
                      onPointerDown={(event) => startLayerHandle(event, "rotate")}
                    />
                    {["tl", "tr", "bl", "br"].map((corner) => (
                      <span
                        key={corner}
                        className={`ed-resize-handle ${corner}`}
                        role="presentation"
                        title="Drag to resize"
                        onPointerDown={(event) => startLayerHandle(event, "resize")}
                      />
                    ))}
                  </span>
                )}
                {lassoPoints.length > 1 && (
                  <svg className="ed-lasso" width="1" height="1" aria-hidden="true">
                    <polygon points={lassoPath} />
                  </svg>
                )}
                {brushCursor && (cutMode === "eraser" || cutMode === "restore") && (
                  <span
                    className={`ed-brush-cursor${cutMode === "restore" ? " is-restore" : ""}`}
                    style={{
                      left: toScreen(brushCursor.x, "x"),
                      top: toScreen(brushCursor.y, "y"),
                      width: Math.max(4, brushSize * screenScale),
                      height: Math.max(4, brushSize * screenScale),
                    }}
                    aria-hidden="true"
                  />
                )}
                </div>
                {working && <span className="ed-working">Working…</span>}
              </div>
            ) : (
              <button type="button" className="ed-empty" onClick={() => fileInputRef.current?.click()}>
                <span className="upload-icon"><Icon name="i-upload" /></span>
                <b>Drop a sticker here</b>
                <span>or click to upload a PNG, JPG or WEBP</span>
                {loadError || paramError ? <small className="ed-error">{loadError || paramError}</small> : <small>Transparent PNGs give the cleanest border.</small>}
              </button>
            )}
          </div>
          {image && <p className="ed-hint">{hint}</p>}
        </section>

        {/* Right: properties */}
        <aside className="ed-card ed-panel">
          <div className="ed-tabs" role="tablist" aria-label="Sticker properties">
            {(["style", "adjust", "effects"] as Tab[]).map((id) => (
              <button
                key={id}
                id={`ed-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls="ed-panel-body"
                className={`ed-tab${tab === id ? " active" : ""}`}
                onClick={() => openTab(id)}
              >
                {id[0].toUpperCase() + id.slice(1)}
              </button>
            ))}
          </div>

          <div className="ed-panel-body" id="ed-panel-body" role="tabpanel">
            {tab === "style" && (
              <>
                <div className="ed-section">
                  <div className="ed-row">
                    <span className="ed-label">Sticker size</span>
                    <span className="ed-dimensions">{rect ? `${rect.width} × ${rect.height}px` : "—"}</span>
                  </div>
                  <p className="ed-note">Click the sticker, then drag a corner to resize it or a side to stretch it. No key needs to be held.</p>
                  <div className="ed-gap">
                    <Toggle id="ed-keep-proportions" label="Keep proportions on corners" checked={keepProportions} onChange={setKeepProportions} />
                  </div>
                  <button
                    type="button"
                    className="text-link ed-reset"
                    disabled={!settings.sticker}
                    onClick={() => update({ sticker: null })}
                  >
                    {stretched ? "Reset size and position" : "Reset position"}
                  </button>
                </div>

                <div className="ed-section">
                  <Toggle id="ed-border" label="Border" checked={settings.border} onChange={(border) => update({ border })} />
                  <Slider
                    id="ed-border-size"
                    label="Border Size"
                    value={settings.borderSize}
                    min={1}
                    max={20}
                    unit="px"
                    disabled={!settings.border}
                    onChange={(borderSize) => update({ borderSize }, "borderSize")}
                  />
                  <Swatches
                    label="Border color"
                    value={settings.borderColor}
                    options={borderSwatches}
                    small
                    disabled={!settings.border}
                    onChange={(borderColor) => update({ borderColor })}
                  />
                </div>

                <div className="ed-section">
                  <Toggle id="ed-shadow" label="Shadow" checked={settings.shadow} onChange={(shadow) => update({ shadow })} />
                  <Slider
                    id="ed-shadow-blur"
                    label="Shadow Blur"
                    value={settings.shadowBlur}
                    min={1}
                    max={30}
                    unit="px"
                    disabled={!settings.shadow}
                    onChange={(shadowBlur) => update({ shadowBlur }, "shadowBlur")}
                  />
                </div>

                <div className="ed-section">
                  <span className="ed-label">Background</span>
                  <Swatches label="Background color" value={settings.background} options={backgroundSwatches} onChange={(background) => update({ background })} />
                </div>
              </>
            )}

            {tab === "adjust" && (
              <div className="ed-section">
                <Slider id="ed-brightness" label="Brightness" value={settings.brightness} min={50} max={150} unit="%" onChange={(brightness) => update({ brightness }, "brightness")} />
                <Slider id="ed-contrast" label="Contrast" value={settings.contrast} min={50} max={150} unit="%" onChange={(contrast) => update({ contrast }, "contrast")} />
                <Slider id="ed-saturation" label="Saturation" value={settings.saturation} min={0} max={200} unit="%" onChange={(saturation) => update({ saturation }, "saturation")} />
                <button
                  type="button"
                  className="text-link ed-reset"
                  disabled={settings.brightness === 100 && settings.contrast === 100 && settings.saturation === 100}
                  onClick={() => update({ brightness: 100, contrast: 100, saturation: 100 })}
                >
                  Reset adjustments
                </button>
              </div>
            )}

            {tab === "effects" && (
              <div className="ed-section">
                <span className="ed-label">Filters</span>
                <div className="ed-effects" role="radiogroup" aria-label="Effect preset">
                  {effectPresets.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={settings.effect === preset.id}
                      className={`ed-effect${settings.effect === preset.id ? " selected" : ""}`}
                      onClick={() => update({ effect: preset.id })}
                    >
                      <span className="ed-effect-thumb" style={{ filter: preset.filter || undefined }}>
                        {source && image ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={source.url} alt="" />
                        ) : (
                          <i aria-hidden="true">🐱</i>
                        )}
                      </span>
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {tab === "background" && (
              <div className="ed-section">
                <span className="ed-label">Background color</span>
                <p className="ed-note">Fills the area behind the sticker in the exported PNG. Transparent keeps it see-through.</p>
                <Swatches label="Background color" value={settings.background} options={backgroundSwatches} onChange={(background) => update({ background })} />
                <button type="button" className="text-link ed-reset" onClick={() => openTab("remove")}>
                  Want to erase the image&apos;s own background? Open Remove →
                </button>
              </div>
            )}

            {tab === "remove" && (
              <>
                <div className="ed-section">
                  <span className="ed-label">AI background remover</span>
                  <p className="ed-note">
                    Finds the subject with AI and removes everything else. It runs in your browser, so the photo is not uploaded. The model is included with StickerLab, with no API key or third-party download.
                  </p>
                  <button
                    type="button"
                    className="button button-primary ed-full"
                    disabled={!image || working}
                    onClick={() => void removeBackgroundWithAI()}
                  >
                    {working && aiProgress ? "Removing…" : "Remove background with AI"}
                  </button>
                  {aiProgress && (
                    <div className="ed-ai-progress" role="status" aria-live="polite">
                      <span>{describeAiStage(aiProgress.stage)}</span>
                      <div className="ed-ai-track">
                        <div style={{ width: `${Math.round(aiProgress.fraction * 100)}%` }} />
                      </div>
                    </div>
                  )}
                </div>

                <div className="ed-section">
                  <span className="ed-label">Quick colour remover</span>
                  <p className="ed-note">No AI: erases the plain area around the sticker that matches the border colour.</p>
                  <button
                    type="button"
                    className="button button-secondary ed-full"
                    disabled={!image || working}
                    onClick={removeWholeBackground}
                  >
                    {working && !aiProgress ? "Working…" : "Remove plain background"}
                  </button>
                  <Slider
                    id="ed-tolerance"
                    label={`Tolerance (default ${DEFAULT_TOLERANCE})`}
                    value={tolerance}
                    min={1}
                    max={100}
                    unit=""
                    onChange={setTolerance}
                  />
                  <small className="ed-field-hint">Higher removes more colours similar to the background. Also used by the magic eraser.</small>
                  <button
                    type="button"
                    className="text-link ed-reset"
                    disabled={tolerance === DEFAULT_TOLERANCE}
                    onClick={() => setTolerance(DEFAULT_TOLERANCE)}
                  >
                    Reset to default ({DEFAULT_TOLERANCE})
                  </button>
                </div>

                <div className="ed-section">
                  <span className="ed-label">Cut-out tools</span>
                  <div className="ed-cut-modes" role="radiogroup" aria-label="Cut-out tool">
                    {cutModes.map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        role="radio"
                        aria-checked={cutMode === mode.id}
                        disabled={!image}
                        className={`ed-cut-mode${cutMode === mode.id ? " on" : ""}`}
                        onClick={() => {
                          setCutMode((current) => (current === mode.id ? "none" : mode.id));
                          setSelectedId(null);
                        }}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                  <p className="ed-note">{activeCutMode ? activeCutMode.help : "Pick a tool, then click or draw on the sticker. Press Esc to stop."}</p>
                  {(cutMode === "eraser" || cutMode === "restore") && (
                    <Slider
                      id="ed-brush-size"
                      label="Brush size"
                      value={brushSize}
                      min={MIN_BRUSH}
                      max={MAX_BRUSH}
                      unit="px"
                      onChange={setBrushSize}
                    />
                  )}
                  <button
                    type="button"
                    className="text-link ed-reset"
                    disabled={!settings.maskId}
                    onClick={() => update({ maskId: null })}
                  >
                    Restore original background
                  </button>
                </div>
              </>
            )}

            {tab === "text" && (
              <>
                <div className="ed-section">
                  <div className="ed-row">
                    <span className="ed-label">Text</span>
                    <button type="button" className="button button-secondary ed-add" disabled={!image} onClick={addText}>
                      + Add text
                    </button>
                  </div>
                  {!image && <p className="ed-note">Upload a sticker first, then add text on top of it.</p>}
                  {image && !selectedText && <p className="ed-note">Add a new text layer, or click text on the canvas to edit it.</p>}
                </div>

                {selectedText && (
                  <>
                    <div className="ed-section">
                      <label className="ed-sublabel" htmlFor="ed-text-value">Content</label>
                      <textarea
                        ref={textInputRef}
                        id="ed-text-value"
                        className="ed-input ed-textarea"
                        rows={3}
                        maxLength={200}
                        value={selectedText.text}
                        onChange={(event) => updateOverlay(selectedText.id, { text: event.target.value }, `text-${selectedText.id}`)}
                      />
                      <small className="ed-field-hint">Press Enter for a new line.</small>
                      <label className="ed-sublabel ed-gap" htmlFor="ed-text-font">Font</label>
                      <div className="ed-inline">
                        <select
                          id="ed-text-font"
                          className="ed-input"
                          value={selectedText.font}
                          onChange={(event) => updateOverlay(selectedText.id, { font: event.target.value })}
                        >
                          {fontOptions.map((font) => (
                            <option key={font.value} value={font.value}>{font.label}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className={`ed-chip${selectedText.bold ? " on" : ""}`}
                          aria-pressed={selectedText.bold}
                          aria-label="Bold"
                          onClick={() => updateOverlay(selectedText.id, { bold: !selectedText.bold })}
                        >
                          B
                        </button>
                      </div>
                      <span className="ed-sublabel ed-gap">Alignment</span>
                      <div className="ed-segmented ed-align" role="radiogroup" aria-label="Text alignment">
                        {(["left", "center", "right"] as TextAlign[]).map((align) => (
                          <button
                            key={align}
                            type="button"
                            role="radio"
                            aria-checked={selectedText.align === align}
                            className={selectedText.align === align ? "on" : ""}
                            onClick={() => updateOverlay(selectedText.id, { align })}
                          >
                            {align[0].toUpperCase() + align.slice(1)}
                          </button>
                        ))}
                      </div>
                      <Slider
                        id="ed-text-size"
                        label="Size"
                        value={selectedText.size}
                        min={8}
                        max={Math.max(maxTextSize, selectedText.size)}
                        unit="px"
                        onChange={(size) => updateOverlay(selectedText.id, { size }, `size-${selectedText.id}`)}
                      />
                      <Slider
                        id="ed-text-rotation"
                        label="Rotation"
                        value={selectedText.rotation}
                        min={-180}
                        max={180}
                        unit="°"
                        onChange={(rotation) => updateOverlay(selectedText.id, { rotation }, `rotate-${selectedText.id}`)}
                      />
                    </div>

                    <div className="ed-section">
                      <span className="ed-label">Color</span>
                      <Swatches label="Text color" value={selectedText.color} options={paintSwatches} small onChange={(color) => updateOverlay(selectedText.id, { color })} />
                    </div>

                    <div className="ed-section">
                      <Toggle id="ed-text-outline" label="Outline" checked={selectedText.outline} onChange={(outline) => updateOverlay(selectedText.id, { outline })} />
                      <Swatches
                        label="Text outline color"
                        value={selectedText.outlineColor}
                        options={borderSwatches}
                        small
                        disabled={!selectedText.outline}
                        onChange={(outlineColor) => updateOverlay(selectedText.id, { outlineColor })}
                      />
                    </div>

                    <div className="ed-section">
                      <button type="button" className="text-link ed-delete" onClick={() => removeOverlay(selectedText.id)}>
                        Delete text
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            {tab === "shapes" && (
              <>
                <div className="ed-section">
                  <span className="ed-label">Add a shape</span>
                  <div className="ed-shape-grid">
                    {shapeOptions.map((shape) => (
                      <button
                        key={shape.id}
                        type="button"
                        className="ed-shape-btn"
                        disabled={!image}
                        aria-label={`Add ${shape.label.toLowerCase()}`}
                        title={shape.label}
                        onClick={() => addShape(shape.id)}
                      >
                        <ShapeIcon shape={shape.id} />
                      </button>
                    ))}
                  </div>
                  {!image && <p className="ed-note">Upload a sticker first, then add shapes on top of it.</p>}
                  {image && !selectedShape && <p className="ed-note">Click a shape to add it, or click one on the canvas to edit it.</p>}
                </div>

                {selectedShape && (
                  <>
                    <div className="ed-section">
                      <span className="ed-label">Shape</span>
                      <div className="ed-shape-grid compact" role="radiogroup" aria-label="Shape type">
                        {shapeOptions.map((shape) => (
                          <button
                            key={shape.id}
                            type="button"
                            role="radio"
                            aria-checked={selectedShape.shape === shape.id}
                            aria-label={shape.label}
                            title={shape.label}
                            className={`ed-shape-btn${selectedShape.shape === shape.id ? " selected" : ""}`}
                            onClick={() => updateOverlay(selectedShape.id, { shape: shape.id })}
                          >
                            <ShapeIcon shape={shape.id} />
                          </button>
                        ))}
                      </div>
                      <Slider
                        id="ed-shape-size"
                        label="Size"
                        value={selectedShape.size}
                        min={8}
                        max={Math.max(maxShapeSize, selectedShape.size)}
                        unit="px"
                        onChange={(size) => updateOverlay(selectedShape.id, { size }, `size-${selectedShape.id}`)}
                      />
                      <Slider
                        id="ed-shape-rotation"
                        label="Rotation"
                        value={selectedShape.rotation}
                        min={-180}
                        max={180}
                        unit="°"
                        onChange={(rotation) => updateOverlay(selectedShape.id, { rotation }, `rotate-${selectedShape.id}`)}
                      />
                    </div>

                    <div className="ed-section">
                      <div className="ed-row">
                        <span className="ed-label">Color</span>
                        <div className="ed-segmented" role="radiogroup" aria-label="Shape style">
                          <button
                            type="button"
                            role="radio"
                            aria-checked={selectedShape.filled}
                            className={selectedShape.filled ? "on" : ""}
                            onClick={() => updateOverlay(selectedShape.id, { filled: true })}
                          >
                            Fill
                          </button>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={!selectedShape.filled}
                            className={!selectedShape.filled ? "on" : ""}
                            onClick={() => updateOverlay(selectedShape.id, { filled: false })}
                          >
                            Outline
                          </button>
                        </div>
                      </div>
                      <Swatches label="Shape color" value={selectedShape.color} options={paintSwatches} small onChange={(color) => updateOverlay(selectedShape.id, { color })} />
                    </div>

                    <div className="ed-section">
                      <button type="button" className="text-link ed-delete" onClick={() => removeOverlay(selectedShape.id)}>
                        Delete shape
                      </button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>

          <div className="ed-panel-footer">
            <button type="button" className="button button-primary ed-export" disabled={!image || exporting} onClick={exportSticker}>
              {exporting ? "Exporting…" : "Export Sticker"}
              <Icon name="i-download" />
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}
