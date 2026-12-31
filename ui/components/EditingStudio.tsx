"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ChangeEvent, DragEvent, PointerEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Icon, { IconName } from "./Icon";
import { useToast } from "./ToastProvider";
import ColorWheel from "./ColorWheel";
import LayersPanel, { type LayerListItem } from "./LayersPanel";
import { cacheBusted, responseError } from "@/lib/api";
import { fontOptions } from "@/lib/fonts";
import { readGallery } from "@/lib/gallery";
import { markStickerSaved } from "@/lib/sticker-edits";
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
  exportBounds,
  ImageOverlay,
  LayerMeta,
  LayerStyle,
  layerStyle,
  MIN_STICKER_SIZE,
  Overlay,
  OverlayArt,
  overlayContains,
  overlaySize,
  paintMask,
  Point,
  prepareImageArt,
  prepareStickerArt,
  renderExport,
  renderPreview,
  ShapeKind,
  ShapeOverlay,
  SHAPE_KINDS,
  SHAPES,
  STICKER_LAYER_ID,
  StickerSource,
  stickerRect,
  TextAlign,
  TextOverlay,
} from "@/lib/sticker-editor";

type Tab = "style" | "adjust" | "effects" | "text" | "shapes" | "photos" | "layers" | "background" | "remove";
type CutMode = "none" | "eraser" | "restore" | "lasso-keep" | "lasso-erase";
type StretchHandle = "tl" | "tm" | "tr" | "ml" | "mr" | "bl" | "bm" | "br";

/** `group` marks the change being merged into one undo step (a slider drag, typing, a drag on the canvas). */
type HistoryState = {
  past: EditSettings[];
  present: EditSettings;
  future: EditSettings[];
  group: { key: string; at: number } | null;
};
type ImageSource = { url: string; name: string };
/** A loaded extra photo. `thumb` is a small data URL for the photo list. */
type PhotoAsset = { image: HTMLImageElement; name: string; thumb: string };

type Interaction =
  | { mode: "move"; id: string; pointerId: number; dx: number; dy: number }
  | { mode: "resize"; id: string; pointerId: number; startSize: number; startWidth: number; startHeight: number; startDistance: number }
  | { mode: "rotate"; id: string; pointerId: number }
  | { mode: "move-sticker"; pointerId: number; start: Bounds; startPoint: Point }
  | { mode: "stretch"; pointerId: number; handle: StretchHandle; start: Bounds; startPoint: Point }
  | { mode: "lasso"; pointerId: number; layerId: string | null }
  | { mode: "brush"; pointerId: number; last: Point; mask: HTMLCanvasElement; layerId: string | null };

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

const shapeOptions = SHAPE_KINDS.map((id) => ({ id, label: SHAPES[id].label }));

const cutModes: Array<{ id: Exclude<CutMode, "none">; label: string; help: string }> = [
  { id: "eraser", label: "Eraser brush", help: "Paint over any area to erase it. Change the brush size below, or press [ and ]." },
  { id: "restore", label: "Restore brush", help: "Paint over erased areas to bring them back. Change the brush size below, or press [ and ]." },
  { id: "lasso-keep", label: "Lasso: keep", help: "Draw around the part you want to keep. Everything outside the line is removed." },
  { id: "lasso-erase", label: "Lasso: erase", help: "Draw around a part you want to remove. Everything inside the line is erased." },
];

const tools: Array<{ id: Tab; label: string; icon: IconName; soon?: string }> = [
  { id: "text", label: "Text", icon: "i-text" },
  { id: "shapes", label: "Shapes", icon: "i-shapes" },
  { id: "photos", label: "Photos", icon: "i-gallery" },
  { id: "effects", label: "Effects", icon: "i-sparkle" },
  { id: "background", label: "Background", icon: "i-background" },
  { id: "remove", label: "Remove", icon: "i-eraser" },
  { id: "layers", label: "Layers", icon: "i-layers" },
];

function newId() {
  return Math.random().toString(36).slice(2, 10);
}

/** Small PNG data URL used by layer and photo lists. */
function thumbnailFor(image: HTMLImageElement, max = 160) {
  const scale = Math.min(1, max / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

/** Independent copy of a mask, so two layers never share one canvas. */
function cloneCanvas(source: HTMLCanvasElement) {
  const canvas = document.createElement("canvas");
  canvas.width = source.width;
  canvas.height = source.height;
  canvas.getContext("2d")?.drawImage(source, 0, 0);
  return canvas;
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

/** A generated sticker that Save can overwrite on the server: /outputs/<job id>/StickerLab_Sticker_NN.png */
const SAVABLE_STICKER = /^\/outputs\/([0-9a-fA-F-]{32,36})\/(StickerLab_Sticker_\d{2}\.png)$/;

/** Where Back and Save return to: the page that opened the editor, else the sticker's pack. */
function returnPath(from: string | null, stickerPath: string | null) {
  const safeFrom = from && from.startsWith("/") && !from.startsWith("//") && !from.startsWith("/editing") ? from : null;
  // The Creation Studio keeps its results only in page state. If this tab opened the
  // editor directly (a refresh or a new tab), that state is gone, so use the gallery.
  const openedHere = (() => {
    const entry = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    try {
      return entry ? new URL(entry.name).pathname === "/editing" : false;
    } catch {
      return false;
    }
  })();
  if (safeFrom && !(openedHere && safeFrom.startsWith("/create"))) return safeFrom;
  const pack = stickerPath ? readGallery().find((item) => item.stickers.some((s) => s.image_url.split("?")[0] === stickerPath)) : null;
  return pack ? `/gallery?pack=${encodeURIComponent(pack.id)}` : "/gallery";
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

type EditingStudioProps = {
  /** When this sticker was last saved, so the editor loads the new PNG instead of a cached one. */
  editVersion?: number;
  /** Called when the user leaves with Back or Save, so the next visit starts fresh. */
  onLeave?: () => void;
};

export default function EditingStudio({ editVersion, onLeave }: EditingStudioProps) {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { showToast } = useToast();

  const [uploadedSource, setUploadedSource] = useState<ImageSource | null>(null);
  /** A ?src= link the user removed; it must not load again until the URL changes. */
  const [dismissedSrc, setDismissedSrc] = useState<string | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [stickerThumb, setStickerThumb] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryState>({ past: [], present: DEFAULT_SETTINGS, future: [], group: null });
  const [masks, setMasks] = useState<Record<string, HTMLCanvasElement>>({});
  /** Extra photos added to the canvas, by asset id. Kept outside undo; layers refer to them by id. */
  const [assets, setAssets] = useState<Record<string, PhotoAsset>>({});
  const [tab, setTab] = useState<Tab>("style");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stickerSelected, setStickerSelected] = useState(true);
  const [cutMode, setCutMode] = useState<CutMode>("none");
  const [tolerance, setTolerance] = useState(DEFAULT_TOLERANCE);
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [brushSize, setBrushSize] = useState(30);
  const [brushCursor, setBrushCursor] = useState<Point | null>(null);
  /** The mask being painted by the current brush stroke; a new object per segment triggers a redraw. */
  // layerId is set when the stroke is on a photo layer instead of the main sticker.
  const [liveMask, setLiveMask] = useState<{ canvas: HTMLCanvasElement; layerId: string | null } | null>(null);
  // Which layer the Remove tab tools work on: a photo layer id, or null for the main sticker.
  const [cutLayerId, setCutLayerId] = useState<string | null>(null);
  // Layer the Style, Adjust and Effects tabs edit: an overlay id or the sticker.
  const [layerTargetId, setLayerTargetId] = useState<string>(STICKER_LAYER_ID);
  const [lastSelectionKey, setLastSelectionKey] = useState("");
  /** View only: which part of the scene is shown, how big and how turned. Never part of undo or export. */
  const [camera, setCamera] = useState<Camera>(DEFAULT_CAMERA);
  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  /** Corner handles keep the sticker's proportions unless this is off (Shift flips it). */
  const [keepProportions, setKeepProportions] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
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
  const photoInputRef = useRef<HTMLInputElement>(null);
  /** Extra files picked together with the first one; added as photos once it loads. */
  const pendingPhotosRef = useRef<File[]>([]);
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
  const selectedPhoto = selected?.kind === "image" ? selected : null;
  // The Style, Adjust and Effects tabs follow the selected layer; the selector can override it.
  const targetSelectionKey = selectedId ?? (stickerSelected ? STICKER_LAYER_ID : "");
  const [lastTargetKey, setLastTargetKey] = useState("");
  if (targetSelectionKey !== lastTargetKey) {
    setLastTargetKey(targetSelectionKey);
    if (targetSelectionKey) setLayerTargetId(targetSelectionKey);
  }
  const targetOverlay = settings.overlays.find((overlay) => overlay.id === layerTargetId) ?? null;
  const currentMask = settings.maskId ? masks[settings.maskId] ?? null : null;

  // A generated sticker can be passed as ?src=/outputs/...; an upload replaces it.
  // Removing the image dismisses that link so it doesn't load again.
  const srcParam = searchParams.get("src");
  // The version only changes before the image has loaded (the first render after a page
  // load), so saving never reloads the image under the user's edits.
  const [loadedVersion, setLoadedVersion] = useState(editVersion);
  if (!image && editVersion !== loadedVersion) setLoadedVersion(editVersion);
  const paramSource = useMemo(() => {
    const found = srcParam && srcParam === dismissedSrc ? null : safeSourceFromParam(srcParam);
    return found && loadedVersion ? { ...found, url: cacheBusted(found.url, loadedVersion) } : found;
  }, [srcParam, dismissedSrc, loadedVersion]);
  const source = uploadedSource ?? paramSource;
  const paramError =
    srcParam && srcParam !== dismissedSrc && !paramSource && !uploadedSource ? "That sticker link is not valid. Upload a sticker instead." : null;
  // The generated sticker that Save replaces. An uploaded image can only be exported.
  const linkedPath = paramSource ? new URL(paramSource.url, "http://stickerlab.local").pathname : null;
  const savableMatch = !uploadedSource && linkedPath ? SAVABLE_STICKER.exec(linkedPath) : null;
  const hasEdits = history.past.length > 0 || settings.overlays.length > 0;
  /** The edits as they were at the last Save; Back only warns about changes made after it. */
  const [savedSettings, setSavedSettings] = useState<EditSettings | null>(null);
  const hasUnsavedEdits = hasEdits && settings !== savedSettings;

  // The sticker after background removal. During a brush stroke the live mask is shown.
  const sticker = useMemo<StickerSource | null>(() => {
    if (!image) return null;
    const mask = (liveMask && !liveMask.layerId ? liveMask.canvas : null) ?? currentMask;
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

  // Photo layers: their art (cut-out, size, border, adjustments) is rebuilt only when one
  // of those changes. Moving or rotating a photo reuses it.
  const imageLayers = settings.overlays.filter((overlay): overlay is ImageOverlay => overlay.kind === "image");
  // Picking a photo (or the sticker) anywhere also makes it the Remove tab target.
  // Clearing the selection (for example when a cut tool starts) keeps the target.
  const selectionKey = selectedPhoto ? selectedPhoto.id : stickerSelected ? STICKER_LAYER_ID : "";
  if (selectionKey !== lastSelectionKey) {
    setLastSelectionKey(selectionKey);
    if (selectionKey) setCutLayerId(selectionKey === STICKER_LAYER_ID ? null : selectionKey);
  }
  const cutPhoto = cutLayerId ? imageLayers.find((layer) => layer.id === cutLayerId) ?? null : null;
  const imageLayersKey = imageLayers
    .map((layer) => `${layer.id}:${layer.assetId}:${layer.maskId}:${JSON.stringify(layer.style ?? null)}:${Math.round(layer.width)}x${Math.round(layer.height)}`)
    .join("|");
  // Only a photo-layer stroke changes photo art; main-sticker strokes keep this null and stable.
  const livePhotoMask = liveMask?.layerId ? liveMask : null;
  const overlayArt = useMemo<OverlayArt>(
    () => {
      const map: OverlayArt = new Map();
      for (const layer of imageLayers) {
        const asset = assets[layer.assetId];
        if (!asset) continue;
        const mask = livePhotoMask?.layerId === layer.id ? livePhotoMask.canvas : layer.maskId ? masks[layer.maskId] : null;
        const source = mask ? applyMask(asset.image, mask) : asset.image;
        const built = prepareImageArt(source, layer.width, layer.height, layerStyle(layer));
        if (built) map.set(layer.id, built);
      }
      return map;
    },
    // imageLayersKey captures every layer field that changes the art.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      imageLayersKey,
      assets,
      masks,
      livePhotoMask,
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

  // Load the chosen text font so the canvas can draw it, then redraw.
  const selectedFont = selectedText?.font;
  useEffect(() => {
    if (!selectedFont || !("fonts" in document)) return;
    let cancelled = false;
    Promise.all([document.fonts.load(`500 48px ${selectedFont}`), document.fonts.load(`700 48px ${selectedFont}`)])
      .catch(() => undefined)
      .then(() => {
        if (!cancelled) setFontsVersion((version) => version + 1);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedFont]);

  // Decode the current source. A new image starts with no cut-out and its natural size.
  useEffect(() => {
    if (!source) return;
    let cancelled = false;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      if (cancelled) return;
      setImage(img);
      setStickerThumb(thumbnailFor(img));
      setLoadError(null);
      needsFitRef.current = true;
      // Masks of photo layers stay; the main sticker simply starts without a cut-out.
      setStickerSelected(true);
      setHistory((current) => ({
        past: [],
        present: {
          ...current.present,
          sticker: null,
          maskId: null,
          stickerLayer: { name: source.name || "Sticker", visible: true, locked: false, opacity: 1 },
        },
        future: [],
        group: null,
      }));
    };
    img.onerror = () => {
      if (cancelled) return;
      setImage(null);
      setStickerThumb(null);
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
    renderPreview(canvas, sticker, settings, art, camera, stageSize.width, stageSize.height, overlayArt);
  }, [sticker, settings, art, camera, stageSize, fontsVersion, overlayArt]);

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
    (id: string, patch: Partial<TextOverlay> | Partial<ShapeOverlay> | Partial<ImageOverlay>, coalesceKey?: string) => {
      update(
        (current) => ({
          overlays: current.overlays.map((overlay) => (overlay.id === id ? ({ ...overlay, ...patch } as Overlay) : overlay)),
        }),
        coalesceKey,
      );
    },
    [update],
  );

  const targetStyle: LayerStyle = targetOverlay
    ? layerStyle(targetOverlay)
    : {
        brightness: settings.brightness,
        contrast: settings.contrast,
        saturation: settings.saturation,
        effect: settings.effect,
        border: settings.border,
        borderSize: settings.borderSize,
        borderColor: settings.borderColor,
        shadow: settings.shadow,
        shadowBlur: settings.shadowBlur,
      };
  const updateTargetStyle = (patch: Partial<LayerStyle>, field: string) => {
    if (targetOverlay) {
      updateOverlay(targetOverlay.id, { style: { ...layerStyle(targetOverlay), ...patch } }, `style-${targetOverlay.id}-${field}`);
    } else {
      update(patch, field);
    }
  };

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
        if (!selected?.locked) removeOverlay(selectedId);
        return;
      }
      if (!event.key.startsWith("Arrow") || (!selectedId && !stickerSelected)) return;
      if (selectedId ? selected?.locked : settings.stickerLayer.locked) return;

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
  }, [undo, redo, selectedId, selected, settings.stickerLayer.locked, stickerSelected, image, removeOverlay, update, cutMode, fullscreen, toggleFullscreen]);

  /** Loads a picked file into an image element, plus a small thumbnail for the photo list. */
  const loadImageFile = (file: File) =>
    new Promise<{ image: HTMLImageElement; name: string; thumb: string }>((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.decoding = "async";
      img.onload = () => {
        const scale = Math.min(1, 160 / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        const thumb = canvas.toDataURL("image/png");
        // The decoded image stays drawable after its blob URL is released.
        URL.revokeObjectURL(url);
        resolve({ image: img, name: file.name, thumb });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error(`Could not read ${file.name}`));
      };
      img.src = url;
    });

  /**
   * Adds pictures as photo layers, sized to about 45% of the sticker and fanned out a
   * little so they don't stack exactly on top of each other.
   */
  const addPhotos = async (files: File[], base: Bounds, keepTab = false) => {
    const loaded = await Promise.all(files.map((file) => loadImageFile(file).catch(() => null)));
    const good = loaded.filter((item): item is { image: HTMLImageElement; name: string; thumb: string } => Boolean(item));
    if (!good.length) {
      showToast("Could not read those pictures. Try PNG, JPG or WEBP files.");
      return;
    }
    const newAssets: Record<string, PhotoAsset> = {};
    const layers: ImageOverlay[] = good.map(({ image: photo, name, thumb }, index) => {
      const assetId = newId();
      newAssets[assetId] = { image: photo, name, thumb };
      const target = Math.max(base.width, base.height) * 0.45;
      const scale = Math.min(target / photo.naturalWidth, target / photo.naturalHeight);
      const step = Math.round(Math.max(base.width, base.height) * 0.06);
      return {
        id: newId(),
        kind: "image",
        x: base.x + base.width * 0.72 + index * step,
        y: base.y + base.height * 0.62 + index * step,
        rotation: 0,
        width: Math.max(24, Math.round(photo.naturalWidth * scale)),
        height: Math.max(24, Math.round(photo.naturalHeight * scale)),
        assetId,
        maskId: null,
        name,
        visible: true,
        locked: false,
        opacity: 1,
        // Keep the look the photo had while photos used the sticker's settings.
        style: {
          brightness: settings.brightness,
          contrast: settings.contrast,
          saturation: settings.saturation,
          effect: settings.effect,
          border: settings.border,
          borderSize: settings.borderSize,
          borderColor: settings.borderColor,
          shadow: settings.shadow,
          shadowBlur: settings.shadowBlur,
        },
      };
    });
    setAssets((current) => ({ ...current, ...newAssets }));
    update((current) => ({ overlays: [...current.overlays, ...layers] }));
    setSelectedId(layers[layers.length - 1].id);
    setStickerSelected(false);
    if (!keepTab) openTab("photos");
    showToast(layers.length === 1 ? "Photo added. Drag it to place it." : `${layers.length} photos added.`);
  };

  /** Picked or dropped files: the first becomes the sticker if there is none yet; the rest are photos. */
  const openFiles = (list: File[], mode: "auto" | "replace" = "auto", keepTab = false) => {
    const valid = list.filter((file) => ACCEPTED_TYPES.includes(file.type));
    if (valid.length < list.length) showToast("Some files were skipped. Use PNG, JPG or WEBP images.");
    if (!valid.length) return;
    if (!image || mode === "replace") {
      pendingPhotosRef.current = mode === "replace" ? [] : valid.slice(1);
      setUploadedSource({ url: URL.createObjectURL(valid[0]), name: valid[0].name });
      return;
    }
    if (rect) void addPhotos(valid, rect, keepTab);
  };

  const onFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    // With a sticker loaded, this input is "Replace sticker"; without one it opens many.
    openFiles(Array.from(event.target.files ?? []), image ? "replace" : "auto");
    event.target.value = "";
  };

  const onPhotoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    openFiles(Array.from(event.target.files ?? []), "auto", tab === "layers");
    event.target.value = "";
  };

  const selectLayer = (id: string) => {
    if (id === STICKER_LAYER_ID) {
      setSelectedId(null);
      setStickerSelected(Boolean(image));
      return;
    }
    setSelectedId(id);
    setStickerSelected(false);
  };

  /** Shared layer-panel fields (name, visibility, lock, opacity). */
  const patchLayerMeta = useCallback(
    (id: string, patch: Partial<LayerMeta>, coalesceKey?: string) => {
      if (id === STICKER_LAYER_ID) {
        update((current) => ({ stickerLayer: { ...current.stickerLayer, ...patch } }), coalesceKey);
        return;
      }
      update(
        (current) => ({
          overlays: current.overlays.map((overlay) => (overlay.id === id ? ({ ...overlay, ...patch } as Overlay) : overlay)),
        }),
        coalesceKey,
      );
    },
    [update],
  );

  const renameLayer = (id: string, name: string) => patchLayerMeta(id, { name });

  const toggleLayerVisible = (id: string) => {
    if (id === STICKER_LAYER_ID) {
      update((current) => ({ stickerLayer: { ...current.stickerLayer, visible: !current.stickerLayer.visible } }));
      return;
    }
    update((current) => ({
      overlays: current.overlays.map((overlay) =>
        overlay.id === id ? ({ ...overlay, visible: !overlay.visible } as Overlay) : overlay,
      ),
    }));
  };

  const toggleLayerLocked = (id: string) => {
    if (id === STICKER_LAYER_ID) {
      update((current) => ({ stickerLayer: { ...current.stickerLayer, locked: !current.stickerLayer.locked } }));
      return;
    }
    update((current) => ({
      overlays: current.overlays.map((overlay) =>
        overlay.id === id ? ({ ...overlay, locked: !overlay.locked } as Overlay) : overlay,
      ),
    }));
  };

  const setLayerOpacity = (id: string, opacity: number) => {
    patchLayerMeta(id, { opacity: Math.min(1, Math.max(0, opacity)) }, `opacity-${id}`);
  };

  /** Moves a layer one step forward (on top) or backward in the drawing order. */
  const moveLayer = (id: string, direction: 1 | -1) => {
    if (id === STICKER_LAYER_ID) return;
    update((current) => {
      const index = current.overlays.findIndex((overlay) => overlay.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.overlays.length) return {};
      const overlays = [...current.overlays];
      [overlays[index], overlays[target]] = [overlays[target], overlays[index]];
      return { overlays };
    });
  };

  /**
   * Drops one overlay at another row's position. The stack is stored
   * bottom-first; the main sticker is fixed below every overlay.
   */
  const reorderLayer = (sourceId: string, targetId: string) => {
    if (sourceId === STICKER_LAYER_ID || sourceId === targetId) return;
    update((current) => {
      const from = current.overlays.findIndex((overlay) => overlay.id === sourceId);
      if (from < 0) return {};
      const target = targetId === STICKER_LAYER_ID ? 0 : current.overlays.findIndex((overlay) => overlay.id === targetId);
      if (target < 0) return {};
      const overlays = [...current.overlays];
      const [moved] = overlays.splice(from, 1);
      overlays.splice(target, 0, moved);
      return { overlays };
    });
  };

  // Files picked together with the first picture join as photos once it has loaded.
  useEffect(() => {
    if (!image || !pendingPhotosRef.current.length) return;
    const files = pendingPhotosRef.current;
    pendingPhotosRef.current = [];
    void addPhotos(files, { x: 0, y: 0, width: image.naturalWidth, height: image.naturalHeight });
    // addPhotos only needs the latest image; it is recreated each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image]);

  /** Removes the image and every edit, back to the empty "Drop a sticker here" canvas. */
  const removeImage = () => {
    if (working) return;
    if (hasEdits && !window.confirm("Remove this image? Your edits to it will be lost.")) return;
    interactionRef.current = null;
    setUploadedSource(null);
    setImage(null);
    setStickerThumb(null);
    setLoadError(null);
    setMasks({});
    setAssets({});
    pendingPhotosRef.current = [];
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

  /** Copies a layer's settings, offset slightly so the copy is visible. */
  const duplicateLayer = (id: string) => {
    if (id === STICKER_LAYER_ID) {
      if (!image || !rect) return;
      const base = settings.stickerLayer;
      const assetId = newId();
      setAssets((current) => ({
        ...current,
        [assetId]: { image, name: base.name, thumb: stickerThumb ?? "" },
      }));
      let maskId: string | null = null;
      if (currentMask) {
        const copyMaskId = newId();
        maskId = copyMaskId;
        setMasks((current) => ({ ...current, [copyMaskId]: cloneCanvas(currentMask) }));
      }
      const copy: ImageOverlay = {
        id: newId(),
        kind: "image",
        name: `${base.name} copy`,
        visible: base.visible,
        locked: base.locked,
        opacity: base.opacity,
        x: rect.x + rect.width / 2 + 12,
        y: rect.y + rect.height / 2 + 12,
        rotation: 0,
        width: rect.width,
        height: rect.height,
        assetId,
        maskId,
      };
      update((current) => ({ overlays: [...current.overlays, copy] }));
      setSelectedId(copy.id);
      setStickerSelected(false);
      return;
    }

    const index = settings.overlays.findIndex((overlay) => overlay.id === id);
    const layer = settings.overlays[index];
    if (!layer) return;
    let copy = {
      ...layer,
      id: newId(),
      name: `${layer.name} copy`,
      x: layer.x + 12,
      y: layer.y + 12,
    } as Overlay;
    if (copy.kind === "image" && copy.maskId) {
      const originalMask = masks[copy.maskId];
      if (originalMask) {
        const maskId = newId();
        setMasks((current) => ({ ...current, [maskId]: cloneCanvas(originalMask) }));
        copy = { ...copy, maskId };
      }
    }
    update((current) => {
      const at = current.overlays.findIndex((overlay) => overlay.id === id);
      const overlays = [...current.overlays];
      overlays.splice(at < 0 ? overlays.length : at + 1, 0, copy);
      return { overlays };
    });
    setSelectedId(copy.id);
    setStickerSelected(false);
  };

  const deleteLayer = (id: string) => {
    if (id === STICKER_LAYER_ID) {
      removeImage();
      return;
    }
    const remaining = settings.overlays.filter((overlay) => overlay.id !== id);
    removeOverlay(id);
    const next = remaining[remaining.length - 1];
    if (next) {
      setSelectedId(next.id);
      setStickerSelected(false);
    } else {
      setSelectedId(null);
      setStickerSelected(true);
    }
  };

  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    // Dropping on an editor that already has a sticker adds the pictures as photos.
    openFiles(Array.from(event.dataTransfer.files ?? []));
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

  // Two-finger pinch on touch screens: zooms around the fingers and pans with them, 1:1.
  const touchPointsRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ ids: [number, number]; distance: number; mid: { x: number; y: number }; camera: Camera } | null>(null);

  const pinchGeometry = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    distance: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
    mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
  });

  const updatePinch = () => {
    const pinch = pinchRef.current;
    const stage = stageRef.current;
    if (!pinch || !stage) return;
    const a = touchPointsRef.current.get(pinch.ids[0]);
    const b = touchPointsRef.current.get(pinch.ids[1]);
    if (!a || !b) return;
    const { distance, mid } = pinchGeometry(a, b);
    const start = pinch.camera;
    const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, start.scale * (distance / pinch.distance)));
    const box = stage.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    // The scene point that was under the fingers' midpoint stays under it.
    const before = rotateVector(pinch.mid.x - centre.x, pinch.mid.y - centre.y, -start.rotation);
    const after = rotateVector(mid.x - centre.x, mid.y - centre.y, -start.rotation);
    setCamera({
      ...start,
      scale,
      x: start.x + before.x / start.scale - after.x / scale,
      y: start.y + before.y / start.scale - after.y / scale,
    });
  };

  // Panning and pinching run in the capture phase so they win over the canvas tools underneath.
  const onStagePointerDownCapture = (event: PointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (stage && image && event.pointerType === "touch") {
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const points = [...touchPointsRef.current.entries()];
      if (points.length === 2) {
        event.preventDefault();
        event.stopPropagation();
        // The first finger may have started a tool. Drop it: a brush stroke or lasso is discarded.
        interactionRef.current = null;
        endChangeGroup();
        setLiveMask(null);
        setLassoPoints([]);
        if (panRef.current) {
          panRef.current = null;
          setPanning(false);
        }
        const [[idA, a], [idB, b]] = points;
        pinchRef.current = { ids: [idA, idB], ...pinchGeometry(a, b), camera };
        for (const id of [idA, idB]) {
          try {
            stage.setPointerCapture(id);
          } catch {
            // The pointer may already be gone.
          }
        }
        return;
      }
      if (points.length > 2) {
        event.stopPropagation();
        return;
      }
    }
    if (!stage || !image || !(panReady || event.button === 1)) return;
    event.preventDefault();
    event.stopPropagation();
    panRef.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, camera };
    stage.setPointerCapture(event.pointerId);
    setPanning(true);
  };

  const onStagePointerMoveCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch" && touchPointsRef.current.has(event.pointerId)) {
      touchPointsRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      if (pinchRef.current) {
        event.stopPropagation();
        if (pinchRef.current.ids.includes(event.pointerId)) updatePinch();
        return;
      }
    }
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.stopPropagation();
    const start = pan.camera;
    const local = rotateVector(event.clientX - pan.x, event.clientY - pan.y, -start.rotation);
    setCamera({ ...start, x: start.x - local.x / start.scale, y: start.y - local.y / start.scale });
  };

  const onStagePointerUpCapture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") {
      touchPointsRef.current.delete(event.pointerId);
      const pinch = pinchRef.current;
      if (pinch) {
        event.stopPropagation();
        // Lifting either finger ends the pinch. The other finger does nothing until it lifts too.
        if (pinch.ids.includes(event.pointerId)) pinchRef.current = null;
        if (stageRef.current?.hasPointerCapture(event.pointerId)) stageRef.current.releasePointerCapture(event.pointerId);
        return;
      }
      if (touchPointsRef.current.size > 0 && !interactionRef.current && !panRef.current) {
        // A finger left over from a finished pinch.
        event.stopPropagation();
        return;
      }
    }
    const pan = panRef.current;
    if (!pan || pan.pointerId !== event.pointerId) return;
    event.stopPropagation();
    panRef.current = null;
    setPanning(false);
    if (stageRef.current?.hasPointerCapture(event.pointerId)) stageRef.current.releasePointerCapture(event.pointerId);
  };

  const chooseTool = (id: (typeof tools)[number]["id"]) => {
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

  const addText = (openPanel = true) => {
    if (!rect) {
      showToast("Add a sticker before adding text.");
      return;
    }
    const position = nextPosition();
    const overlay: TextOverlay = {
      id: newId(),
      kind: "text",
      name: "Text",
      visible: true,
      locked: false,
      opacity: 1,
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
    if (openPanel) {
      openTab("text");
      requestAnimationFrame(() => {
        textInputRef.current?.focus();
        textInputRef.current?.select();
      });
    }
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
      name: SHAPES[shape].label,
      visible: true,
      locked: false,
      opacity: 1,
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
  const runCutout = (
    operation: () => HTMLCanvasElement | null,
    emptyMessage: string,
    apply: (mask: HTMLCanvasElement) => void = commitMask,
  ) => {
    setWorking(true);
    window.setTimeout(() => {
      try {
        const result = operation();
        if (result) apply(result);
        else showToast(emptyMessage);
      } catch {
        showToast("Could not edit this image's pixels. Try uploading it again.");
      } finally {
        setWorking(false);
      }
    }, 20);
  };

  /** Stores a cut-out mask for a photo layer (undoable, like the sticker's). */
  const commitPhotoMask = (layerId: string, mask: HTMLCanvasElement) => {
    const id = newId();
    setMasks((current) => ({ ...current, [id]: mask }));
    updateOverlay(layerId, { maskId: id });
  };

  const ensureStickerEditable = () => {
    if (!settings.stickerLayer.visible) {
      showToast("Show the sticker layer first.");
      return false;
    }
    if (settings.stickerLayer.locked) {
      showToast("Unlock the sticker layer first.");
      return false;
    }
    return true;
  };

  const removeWholeBackground = () => {
    if (!image || !ensureStickerEditable()) return;
    runCutout(
      () => autoRemoveBackground(image, currentMask, tolerance),
      "No plain background found around the edges. Try a higher tolerance, or use the lasso.",
    );
  };

  const removePhotoPlainBackground = (layer: ImageOverlay) => {
    if (layer.locked) {
      showToast("Unlock this photo layer first.");
      return;
    }
    const asset = assets[layer.assetId];
    if (!asset) return;
    const mask = layer.maskId ? masks[layer.maskId] ?? null : null;
    runCutout(
      () => autoRemoveBackground(asset.image, mask, tolerance),
      "No plain background found around this photo's edges. Try the AI remover.",
      (result) => commitPhotoMask(layer.id, result),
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

  /**
   * AI cut-out, using the model files served by this app. Works on the sticker, or on a
   * photo layer when one is passed.
   */
  const removeBackgroundWithAI = async (layer?: ImageOverlay) => {
    const target = layer ? assets[layer.assetId]?.image : image;
    if (!target || working) return;
    if (layer) {
      if (layer.locked) {
        showToast("Unlock this photo layer first.");
        return;
      }
    } else if (!ensureStickerEditable()) {
      return;
    }
    const maskBefore = layer ? (layer.maskId ? masks[layer.maskId] ?? null : null) : currentMask;
    setWorking(true);
    setAiProgress({ stage: "starting", fraction: 0 });
    try {
      const photo = await imageAsPng(target);
      const cutout = await runAiBackgroundRemoval(photo, setAiProgress);
      const bitmap = await createImageBitmap(cutout);
      const mask = combineAiMask(bitmap, target, maskBefore);
      bitmap.close();
      if (layer) commitPhotoMask(layer.id, mask);
      else commitMask(mask);
      showToast(
        layer
          ? "Background removed from the photo with AI."
          : "Background removed with AI. Use the eraser or restore brush to tidy the edges.",
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // Keep the full error in the console; the toast shows its message so the real cause is visible.
      console.error("AI background removal failed:", error);
      showToast(
        /failed to fetch|network|404/i.test(message)
          ? `The AI model could not be loaded: ${message}`
          : `The AI background remover could not process this image: ${message}`,
      );
    } finally {
      setWorking(false);
      setAiProgress(null);
    }
  };

  /** Scene point → photo-layer space: centred on the photo and un-rotated, still in scene units. */
  const toPhotoLocal = (layer: ImageOverlay, point: Point): Point => rotateVector(point.x - layer.x, point.y - layer.y, -layer.rotation);
  const photoLocalRect = (layer: ImageOverlay): Bounds => ({ x: -layer.width / 2, y: -layer.height / 2, width: layer.width, height: layer.height });
  /** Scene point → pixel of a photo layer's original image. */
  const toPhotoPixel = (layer: ImageOverlay, photoImage: HTMLImageElement, point: Point): Point => {
    const local = toPhotoLocal(layer, point);
    return {
      x: ((local.x + layer.width / 2) * photoImage.naturalWidth) / layer.width,
      y: ((local.y + layer.height / 2) * photoImage.naturalHeight) / layer.height,
    };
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
      if (!overlay.visible || overlay.locked) continue;
      if (overlayContains(overlay, x, y)) return overlay;
    }
    return null;
  };

  const insideSticker = (point: Point) =>
    Boolean(
      settings.stickerLayer.visible &&
        !settings.stickerLayer.locked &&
        rect &&
        point.x >= rect.x &&
        point.x <= rect.x + rect.width &&
        point.y >= rect.y &&
        point.y <= rect.y + rect.height,
    );

  const beginInteraction = (interaction: Interaction, element: Element, pointerId: number) => {
    interactionRef.current = interaction;
    element.setPointerCapture(pointerId);
  };

  const onCanvasPointerDown = (event: PointerEvent<HTMLCanvasElement>) => {
    if (event.button !== 0 || !image || !rect) return;
    const point = toScenePoint(event.clientX, event.clientY);
    event.preventDefault();

    if (cutMode !== "none" && cutPhoto) {
      const photoImage = assets[cutPhoto.assetId]?.image;
      if (!photoImage) return;
      if (!cutPhoto.visible || cutPhoto.locked) {
        showToast(cutPhoto.locked ? "Unlock this photo layer to cut it." : "Show this photo layer to cut it.");
        return;
      }
      if (cutMode === "eraser" || cutMode === "restore") {
        const local = toPhotoLocal(cutPhoto, point);
        const mask = createWorkingMask(photoImage, cutPhoto.maskId ? masks[cutPhoto.maskId] ?? null : null);
        paintMask(mask, photoImage, photoLocalRect(cutPhoto), local, local, brushSize, cutMode === "eraser" ? "erase" : "restore");
        setLiveMask({ canvas: mask, layerId: cutPhoto.id });
        beginInteraction({ mode: "brush", pointerId: event.pointerId, last: local, mask, layerId: cutPhoto.id }, event.currentTarget, event.pointerId);
        return;
      }
      setLassoPoints([point]);
      beginInteraction({ mode: "lasso", pointerId: event.pointerId, layerId: cutPhoto.id }, event.currentTarget, event.pointerId);
      return;
    }

    if (cutMode !== "none" && (!settings.stickerLayer.visible || settings.stickerLayer.locked)) {
      showToast(settings.stickerLayer.locked ? "Unlock the sticker layer to cut it." : "Show the sticker layer to cut it.");
      return;
    }

    if (cutMode === "eraser" || cutMode === "restore") {
      const mask = createWorkingMask(image, currentMask);
      paintMask(mask, image, rect, point, point, brushSize, cutMode === "eraser" ? "erase" : "restore");
      setLiveMask({ canvas: mask, layerId: null });
      beginInteraction({ mode: "brush", pointerId: event.pointerId, last: point, mask, layerId: null }, event.currentTarget, event.pointerId);
      return;
    }
    if (cutMode === "lasso-keep" || cutMode === "lasso-erase") {
      setLassoPoints([point]);
      beginInteraction({ mode: "lasso", pointerId: event.pointerId, layerId: null }, event.currentTarget, event.pointerId);
      return;
    }

    const hit = hitTest(point.x, point.y);
    if (hit) {
      setSelectedId(hit.id);
      setStickerSelected(false);
      openTab(hit.kind === "text" ? "text" : hit.kind === "image" ? "photos" : "shapes");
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
    if (!selected || selected.locked) return;
    event.preventDefault();
    event.stopPropagation();
    if (mode === "resize") {
      const point = toScenePoint(event.clientX, event.clientY);
      const startDistance = Math.max(1, Math.hypot(point.x - selected.x, point.y - selected.y));
      beginInteraction(
        {
          mode,
          id: selected.id,
          pointerId: event.pointerId,
          startSize: selected.kind === "image" ? 0 : selected.size,
          startWidth: selected.kind === "image" ? selected.width : 0,
          startHeight: selected.kind === "image" ? selected.height : 0,
          startDistance,
        },
        event.currentTarget,
        event.pointerId,
      );
    } else {
      beginInteraction({ mode, id: selected.id, pointerId: event.pointerId }, event.currentTarget, event.pointerId);
    }
  };

  const startStretch = (event: PointerEvent<HTMLSpanElement>, handle: StretchHandle) => {
    if (!rect || settings.stickerLayer.locked || !settings.stickerLayer.visible) return;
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
      const mode = cutMode === "restore" ? "restore" : "erase";
      if (interaction.layerId) {
        const layer = imageLayers.find((item) => item.id === interaction.layerId);
        const photoImage = layer ? assets[layer.assetId]?.image : undefined;
        if (!layer || !photoImage) return;
        const local = toPhotoLocal(layer, point);
        paintMask(interaction.mask, photoImage, photoLocalRect(layer), interaction.last, local, brushSize, mode);
        interaction.last = local;
        setLiveMask({ canvas: interaction.mask, layerId: layer.id });
        return;
      }
      if (!image || !rect) return;
      paintMask(interaction.mask, image, rect, interaction.last, point, brushSize, mode);
      interaction.last = point;
      setLiveMask({ canvas: interaction.mask, layerId: null });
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
      if (overlay.kind === "image") {
        // Photos scale evenly, keeping their shape.
        const factor = Math.max(16 / interaction.startWidth, Math.min(8000 / interaction.startWidth, distance / interaction.startDistance));
        updateOverlay(
          interaction.id,
          { width: Math.round(interaction.startWidth * factor), height: Math.round(interaction.startHeight * factor) },
          key,
        );
        return;
      }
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
      if (interaction.layerId) commitPhotoMask(interaction.layerId, interaction.mask);
      else commitMask(interaction.mask);
      setLiveMask(null);
      return;
    }
    if (interaction.mode === "lasso" && interaction.layerId) {
      const layer = imageLayers.find((item) => item.id === interaction.layerId);
      const photoImage = layer ? assets[layer.assetId]?.image : undefined;
      const scenePoints = lassoPoints;
      setLassoPoints([]);
      if (!layer || !photoImage) return;
      const points = scenePoints.map((point) => toPhotoPixel(layer, photoImage, point));
      if (points.length < 3) {
        showToast("Draw a loop around the area, then let go.");
        return;
      }
      const mode = cutMode === "lasso-keep" ? "keep" : "erase";
      const photoMask = layer.maskId ? masks[layer.maskId] ?? null : null;
      runCutout(
        () => applyLasso(photoImage, photoMask, points, mode),
        "Draw a bigger loop around the area.",
        (mask) => commitPhotoMask(layer.id, mask),
      );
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

  /** Draws the finished sticker, exactly as Export would save it. */
  const renderStickerBlob = () =>
    new Promise<Blob>((resolve, reject) => {
      const canvas = sticker ? renderExport(sticker, settings, overlayArt) : null;
      if (!canvas) {
        reject(new Error("Canvas unavailable"));
        return;
      }
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Empty image"))), "image/png");
    });

  const exportSticker = async () => {
    if (!sticker) {
      showToast("Add a sticker before exporting.");
      return;
    }
    setExporting(true);
    try {
      const blob = await renderStickerBlob();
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
    } catch {
      showToast("Could not export this sticker. Please try again.");
    } finally {
      setExporting(false);
    }
  };

  const leaveEditor = () => {
    onLeave?.();
    router.push(returnPath(searchParams.get("from"), linkedPath));
  };

  const goBack = () => {
    if (saving) return;
    if (hasUnsavedEdits && !window.confirm("Leave without saving? Your edits will be lost.")) return;
    leaveEditor();
  };

  /** Replaces the generated sticker with the edited one. The user stays in the editor. */
  const saveSticker = async () => {
    if (!sticker || !savableMatch || !linkedPath || saving) return;
    setSaving(true);
    let message = "Could not save this sticker. Please try again.";
    try {
      const blob = await renderStickerBlob();
      const [, jobId, fileName] = savableMatch;
      const response = await fetch(`/api/stickers/${encodeURIComponent(jobId)}/${encodeURIComponent(fileName)}`, {
        method: "PUT",
        headers: { "Content-Type": "image/png" },
        body: blob,
      });
      if (!response.ok) {
        message = await responseError(response, message);
        throw new Error(message);
      }
      markStickerSaved(linkedPath);
      setSavedSettings(settings);
      showToast("Sticker saved.");
    } catch {
      showToast(message);
    } finally {
      setSaving(false);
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
  if (selected && selected.visible && screenScale) {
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
  const showStretchHandles = Boolean(
    stickerSelected && !selected && cutMode === "none" && settings.stickerLayer.visible && !settings.stickerLayer.locked,
  );
  const activeTool = tools.some((tool) => tool.id === tab) ? tab : null;
  /** Shortcuts to this layer's own Adjust, Effects and Style controls. */
  const lookLinks = (id: string, kind: "photo" | "text" | "shape") => (
    <div className="ed-section">
      <span className="ed-label">Look and finish</span>
      <p className="ed-note">This {kind} has its own brightness, filter and shadow{kind === "photo" ? ", border" : ""}. Other layers are not changed.</p>
      <div className="ed-segmented ed-align">
        <button type="button" onClick={() => { setLayerTargetId(id); openTab("adjust"); }}>Adjust</button>
        <button type="button" onClick={() => { setLayerTargetId(id); openTab("effects"); }}>Effects</button>
        <button type="button" onClick={() => { setLayerTargetId(id); openTab("style"); }}>{kind === "photo" ? "Border & shadow" : "Shadow"}</button>
      </div>
    </div>
  );

  const layerCount = (kind: Overlay["kind"]) => settings.overlays.filter((overlay) => overlay.kind === kind).length;
  const stretched = Boolean(settings.sticker && image && (settings.sticker.width !== image.naturalWidth || settings.sticker.height !== image.naturalHeight));
  const activeCutMode = cutModes.find((mode) => mode.id === cutMode);

  // Top-first rows for the Layers panel; the main sticker is the fixed bottom row.
  const layerItems = useMemo<LayerListItem[]>(() => {
    if (!image) return [];
    const rows: LayerListItem[] = [...settings.overlays].reverse().map((overlay) => ({
      id: overlay.id,
      kind: overlay.kind,
      name: overlay.name,
      visible: overlay.visible,
      locked: overlay.locked,
      opacity: overlay.opacity,
      thumbnail: overlay.kind === "image" ? assets[overlay.assetId]?.thumb : undefined,
    }));
    rows.push({
      id: STICKER_LAYER_ID,
      kind: "sticker",
      name: settings.stickerLayer.name,
      visible: settings.stickerLayer.visible,
      locked: settings.stickerLayer.locked,
      opacity: settings.stickerLayer.opacity,
      thumbnail: stickerThumb ?? undefined,
    });
    return rows;
  }, [image, settings.overlays, settings.stickerLayer, assets, stickerThumb]);
  const selectedLayerId = stickerSelected && !selectedId ? STICKER_LAYER_ID : selectedId;

  let hint = "Click the sticker and drag to move it. Corner handles resize it evenly, side handles stretch it. Mouse wheel zooms.";
  if (cutMode !== "none" && activeCutMode) hint = `${activeCutMode.help} Tip: mouse wheel zooms, Space + drag moves the view, R rotates the view.`;
  else if (selected) hint = "Drag to move, corners to resize, the top dot to rotate. Arrow keys nudge, Delete removes, Esc deselects.";
  if (panReady) hint = "Drag to move around the workspace. Release Space or turn off the hand tool to keep editing.";

  return (
    <main className="page-content edit-page" ref={editorRef}>
      <input ref={fileInputRef} type="file" accept={ACCEPTED_TYPES.join(",")} multiple={!image} hidden onChange={onFileChange} />
      <input ref={photoInputRef} type="file" accept={ACCEPTED_TYPES.join(",")} multiple hidden onChange={onPhotoFileChange} />

      <div className="ed-layout">
        {/* Left: intro + tools */}
        <aside className="ed-card ed-tools">
          {(paramSource || searchParams.get("from")) && (
            <button type="button" className="back-link ed-back" disabled={saving} onClick={goBack}>
              <Icon name="i-back" />
              Back to stickers
            </button>
          )}
          <p className="ed-kicker"><Icon name="i-sparkle" /> Editing Studio</p>
          <h1>Edit your sticker</h1>
          <p className="ed-intro">
            {savableMatch
              ? "Add text, shapes, borders and effects, then save to replace this sticker."
              : "Add text, shapes, borders and effects, then export a PNG."}
          </p>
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
                {(() => {
                  if (tool.id === "layers") {
                    const count = image ? settings.overlays.length + 1 : 0;
                    return count > 0 ? <span className="ed-count">{count}</span> : null;
                  }
                  const kind = tool.id === "text" ? "text" : tool.id === "shapes" ? "shape" : tool.id === "photos" ? "image" : null;
                  const count = kind ? layerCount(kind) : 0;
                  return count > 0 ? <span className="ed-count">{count}</span> : null;
                })()}
              </button>
            ))}
          </nav>
          <div className="ed-tools-footer">
            <button type="button" className="button button-secondary ed-upload" onClick={() => fileInputRef.current?.click()}>
              <Icon name="i-upload" />
              {image ? "Replace sticker" : "Upload sticker"}
            </button>
            {image && (
              <button type="button" className="button button-secondary ed-upload" onClick={() => photoInputRef.current?.click()}>
                <Icon name="i-gallery" />
                Add photos
              </button>
            )}
            {image && (
              <button type="button" className="text-link ed-remove-link" disabled={working} onClick={removeImage}>
                <Icon name="i-close" /> Remove image
              </button>
            )}
            <Link className="ed-create-link" href="/create">or create a new pack</Link>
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
                {stickerBox && settings.stickerLayer.visible && (
                  <span className={`ed-sticker-box${showStretchHandles ? " is-active" : ""}`} style={stickerBox}>
                    {cutMode === "none" && !panReady && !settings.stickerLayer.locked && (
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
                    {selected && !selected.locked && (
                      <>
                        <button
                          type="button"
                          className="ed-remove-image ed-remove-layer"
                          aria-label="Delete layer"
                          title="Delete (Del)"
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={() => removeOverlay(selected.id)}
                        >
                          <Icon name="i-close" />
                        </button>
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
                      </>
                    )}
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
                <span>or click to upload a PNG, JPG or WEBP. Pick several to add the rest as photos.</span>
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
            {tab === "layers" && (
              <LayersPanel
                items={layerItems}
                selectedId={selectedLayerId}
                hasImage={Boolean(image)}
                onSelect={selectLayer}
                onAddText={() => addText(false)}
                onAddPhoto={() => photoInputRef.current?.click()}
                onRename={renameLayer}
                onToggleVisible={toggleLayerVisible}
                onToggleLocked={toggleLayerLocked}
                onSetOpacity={setLayerOpacity}
                onMove={moveLayer}
                onReorder={reorderLayer}
                onDuplicate={duplicateLayer}
                onDelete={deleteLayer}
              />
            )}

            {(tab === "style" || tab === "adjust" || tab === "effects") && (
              <div className="ed-section">
                <label className="ed-sublabel" htmlFor={`ed-${tab}-target`}>Apply to layer</label>
                <select
                  id={`ed-${tab}-target`}
                  className="ed-input"
                  value={targetOverlay?.id ?? STICKER_LAYER_ID}
                  onChange={(event) => {
                    setLayerTargetId(event.target.value);
                    selectLayer(event.target.value);
                  }}
                >
                  <option value={STICKER_LAYER_ID}>Main sticker</option>
                  {[...settings.overlays].reverse().map((overlay) => (
                    <option key={overlay.id} value={overlay.id}>
                      {overlay.kind === "image" ? "Photo" : overlay.kind === "text" ? "Text" : "Shape"}: {overlay.name}
                    </option>
                  ))}
                </select>
                <small className="ed-field-hint">Changes on this tab affect only this layer.</small>
              </div>
            )}

            {tab === "style" && (
              <>
                {!targetOverlay && (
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
                )}

                {(!targetOverlay || targetOverlay.kind === "image") && (
                  <div className="ed-section">
                    <Toggle id="ed-border" label="Border" checked={targetStyle.border} onChange={(border) => updateTargetStyle({ border }, "border")} />
                    <Slider
                      id="ed-border-size"
                      label="Border size"
                      value={targetStyle.borderSize}
                      min={1}
                      max={20}
                      unit="px"
                      disabled={!targetStyle.border}
                      onChange={(borderSize) => updateTargetStyle({ borderSize }, "borderSize")}
                    />
                    <Swatches
                      label="Border color"
                      value={targetStyle.borderColor}
                      options={borderSwatches}
                      small
                      disabled={!targetStyle.border}
                      onChange={(borderColor) => updateTargetStyle({ borderColor }, "borderColor")}
                    />
                  </div>
                )}

                <div className="ed-section">
                  <Toggle id="ed-shadow" label="Shadow" checked={targetStyle.shadow} onChange={(shadow) => updateTargetStyle({ shadow }, "shadow")} />
                  <Slider
                    id="ed-shadow-blur"
                    label="Shadow blur"
                    value={targetStyle.shadowBlur}
                    min={1}
                    max={30}
                    unit="px"
                    disabled={!targetStyle.shadow}
                    onChange={(shadowBlur) => updateTargetStyle({ shadowBlur }, "shadowBlur")}
                  />
                </div>

                <div className="ed-section">
                  <span className="ed-label">Background</span>
                  <p className="ed-note">The background is behind every layer, so it is shared.</p>
                  <Swatches label="Background color" value={settings.background} options={backgroundSwatches} onChange={(background) => update({ background })} />
                </div>
              </>
            )}

            {tab === "adjust" && (
              <div className="ed-section">
                <Slider id="ed-brightness" label="Brightness" value={targetStyle.brightness} min={50} max={150} unit="%" onChange={(brightness) => updateTargetStyle({ brightness }, "brightness")} />
                <Slider id="ed-contrast" label="Contrast" value={targetStyle.contrast} min={50} max={150} unit="%" onChange={(contrast) => updateTargetStyle({ contrast }, "contrast")} />
                <Slider id="ed-saturation" label="Saturation" value={targetStyle.saturation} min={0} max={200} unit="%" onChange={(saturation) => updateTargetStyle({ saturation }, "saturation")} />
                <button
                  type="button"
                  className="text-link ed-reset"
                  disabled={targetStyle.brightness === 100 && targetStyle.contrast === 100 && targetStyle.saturation === 100 && targetStyle.effect === "none"}
                  onClick={() => updateTargetStyle({ brightness: 100, contrast: 100, saturation: 100, effect: "none" }, "brightness")}
                >
                  Reset look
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
                      aria-checked={targetStyle.effect === preset.id}
                      className={`ed-effect${targetStyle.effect === preset.id ? " selected" : ""}`}
                      onClick={() => updateTargetStyle({ effect: preset.id }, "effect")}
                    >
                      <span className="ed-effect-thumb" style={{ filter: preset.filter || undefined }}>
                        {targetOverlay?.kind === "image" && assets[targetOverlay.assetId] ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={assets[targetOverlay.assetId].thumb} alt="" />
                        ) : !targetOverlay && source && image ? (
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
                  <label className="ed-sublabel ed-gap" htmlFor="ed-remove-target">Remove background from</label>
                  <select
                    id="ed-remove-target"
                    className="ed-input"
                    value={cutPhoto?.id ?? STICKER_LAYER_ID}
                    disabled={working}
                    onChange={(event) => {
                      const id = event.target.value;
                      setCutLayerId(id === STICKER_LAYER_ID ? null : id);
                      selectLayer(id);
                    }}
                  >
                    <option value={STICKER_LAYER_ID}>Main sticker</option>
                    {settings.overlays
                      .filter((overlay): overlay is ImageOverlay => overlay.kind === "image")
                      .map((photo) => (
                        <option key={photo.id} value={photo.id}>Photo: {photo.name}</option>
                      ))}
                  </select>
                  <button
                    type="button"
                    className="button button-primary ed-full"
                    disabled={(!image && !cutPhoto) || working}
                    aria-busy={working && Boolean(aiProgress)}
                    onClick={() => void removeBackgroundWithAI(cutPhoto ?? undefined)}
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
                    disabled={(!image && !cutPhoto) || working}
                    aria-busy={working && !aiProgress}
                    onClick={() => (cutPhoto ? removePhotoPlainBackground(cutPhoto) : removeWholeBackground())}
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
                  <small className="ed-field-hint">Higher removes more colours similar to the background.</small>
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
                  <p className="ed-note">{activeCutMode ? activeCutMode.help : `Pick a tool, then click or draw on ${cutPhoto ? "the photo" : "the sticker"}. Press Esc to stop.`}</p>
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
                    disabled={cutPhoto ? !cutPhoto.maskId : !settings.maskId}
                    onClick={() => (cutPhoto ? updateOverlay(cutPhoto.id, { maskId: null }) : update({ maskId: null }))}
                  >
                    {cutPhoto ? "Restore the whole photo" : "Restore original background"}
                  </button>
                </div>
              </>
            )}

            {tab === "text" && (
              <>
                <div className="ed-section">
                  <div className="ed-row">
                    <span className="ed-label">Text</span>
                    <button type="button" className="button button-secondary ed-add" disabled={!image} onClick={() => addText()}>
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
                      <span className="ed-sublabel ed-gap">Font</span>
                      <div className="ed-inline">
                        <span id="ed-text-font" className="ed-input ed-font-current" style={{ fontFamily: selectedText.font }}>
                          {fontOptions.find((font) => font.value === selectedText.font)?.label ?? "Custom"}
                        </span>                        <button
                          type="button"
                          className={`ed-chip${selectedText.bold ? " on" : ""}`}
                          aria-pressed={selectedText.bold}
                          aria-label="Bold"
                          onClick={() => updateOverlay(selectedText.id, { bold: !selectedText.bold })}
                        >
                          B
                        </button>
                      </div>
                      <div className="ed-font-list" role="listbox" aria-labelledby="ed-text-font" tabIndex={0}>
                        {fontOptions.map((font) => (
                          <button
                            key={font.value}
                            type="button"
                            role="option"
                            aria-selected={selectedText.font === font.value}
                            className={`ed-font-item${selectedText.font === font.value ? " on" : ""}`}
                            style={{ fontFamily: font.value }}
                            onClick={() => updateOverlay(selectedText.id, { font: font.value })}
                          >
                            {font.label}
                          </button>
                        ))}
                      </div>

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
                      <ColorWheel label="Text color wheel" value={selectedText.color} onChange={(color) => updateOverlay(selectedText.id, { color })} />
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

                    {lookLinks(selectedText.id, "text")}

                    <div className="ed-section">
                      <button type="button" className="text-link ed-delete" onClick={() => removeOverlay(selectedText.id)}>
                        Delete text
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            {tab === "photos" && (
              <>
                <div className="ed-section">
                  <div className="ed-row">
                    <span className="ed-label">Photos</span>
                    <button type="button" className="button button-secondary ed-add" disabled={!image} onClick={() => photoInputRef.current?.click()}>
                      + Add photos
                    </button>
                  </div>
                  <p className="ed-note">
                    {image
                      ? "Add more pictures on top of the sticker. You can pick several at once, or drop them on the canvas."
                      : "Upload a sticker first. You can pick several pictures: the first becomes the sticker and the rest become photos."}
                  </p>
                  {imageLayers.length > 0 && (
                    <div className="ed-photo-list" role="listbox" aria-label="Photos on the canvas">
                      {imageLayers.map((layer) => {
                        const asset = assets[layer.assetId];
                        return (
                          <button
                            key={layer.id}
                            type="button"
                            role="option"
                            aria-selected={selectedId === layer.id}
                            className={`ed-photo-item${selectedId === layer.id ? " selected" : ""}`}
                            title={layer.name}
                            onClick={() => {
                              setSelectedId(layer.id);
                              setStickerSelected(false);
                            }}
                          >
                            {asset ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img src={asset.thumb} alt="" />
                            ) : null}
                            <span>{layer.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                {selectedPhoto && (
                  <>
                    <div className="ed-section">
                      <span className="ed-label">Size and angle</span>
                      {(() => {
                        const natural = assets[selectedPhoto.assetId]?.image.naturalWidth ?? selectedPhoto.width;
                        const percent = Math.round((selectedPhoto.width / natural) * 100);
                        return (
                          <Slider
                            id="ed-photo-size"
                            label="Size"
                            value={Math.min(300, Math.max(5, percent))}
                            min={5}
                            max={300}
                            unit="%"
                            onChange={(value) => {
                              const ratio = selectedPhoto.height / selectedPhoto.width;
                              const width = Math.max(16, Math.round((natural * value) / 100));
                              updateOverlay(selectedPhoto.id, { width, height: Math.max(16, Math.round(width * ratio)) }, `size-${selectedPhoto.id}`);
                            }}
                          />
                        );
                      })()}
                      <Slider
                        id="ed-photo-rotation"
                        label="Rotation"
                        value={selectedPhoto.rotation}
                        min={-180}
                        max={180}
                        unit="°"
                        onChange={(rotation) => updateOverlay(selectedPhoto.id, { rotation }, `rotate-${selectedPhoto.id}`)}
                      />
                      <span className="ed-sublabel ed-gap">Order</span>
                      <div className="ed-segmented ed-align">
                        <button
                          type="button"
                          disabled={settings.overlays[settings.overlays.length - 1]?.id === selectedPhoto.id}
                          onClick={() => moveLayer(selectedPhoto.id, 1)}
                        >
                          Bring forward
                        </button>
                        <button
                          type="button"
                          disabled={settings.overlays[0]?.id === selectedPhoto.id}
                          onClick={() => moveLayer(selectedPhoto.id, -1)}
                        >
                          Send backward
                        </button>
                      </div>
                    </div>

                    {lookLinks(selectedPhoto.id, "photo")}

                    <div className="ed-section">
                      <span className="ed-label">Background</span>
                      <button
                        type="button"
                        className="button button-primary ed-full"
                        disabled={working}
                        aria-busy={working && Boolean(aiProgress)}
                        onClick={() => void removeBackgroundWithAI(selectedPhoto)}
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
                      <button
                        type="button"
                        className="button button-secondary ed-full"
                        disabled={working}
                        onClick={() => removePhotoPlainBackground(selectedPhoto)}
                      >
                        Remove plain background
                      </button>
                      <button
                        type="button"
                        className="text-link ed-reset"
                        disabled={!selectedPhoto.maskId}
                        onClick={() => updateOverlay(selectedPhoto.id, { maskId: null })}
                      >
                        Restore the whole photo
                      </button>
                      <small className="ed-field-hint">To erase or lasso parts of this photo, open Remove; it works on this photo.</small>
                    </div>

                    <div className="ed-section">
                      <button type="button" className="text-link ed-delete" onClick={() => removeOverlay(selectedPhoto.id)}>
                        Delete photo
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
                      <ColorWheel label="Shape color wheel" value={selectedShape.color} onChange={(color) => updateOverlay(selectedShape.id, { color })} />
                    </div>

                    {lookLinks(selectedShape.id, "shape")}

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
            {savableMatch && (
              <button type="button" className="button button-primary ed-export" disabled={!image || saving || working} aria-busy={saving} onClick={() => void saveSticker()}>
                {saving ? "Saving…" : "Save sticker"}
                <Icon name="i-check" />
              </button>
            )}
            <button
              type="button"
              className={`button ${savableMatch ? "button-secondary" : "button-primary"} ed-export`}
              disabled={!image || exporting}
              aria-busy={exporting}
              onClick={() => void exportSticker()}
            >
              {exporting ? "Exporting…" : savableMatch ? "Download PNG" : "Export sticker"}
              <Icon name="i-download" />
            </button>
          </div>
        </aside>
      </div>
    </main>
  );
}
