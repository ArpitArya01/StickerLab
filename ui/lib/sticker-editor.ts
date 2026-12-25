/**
 * Canvas helpers for the Editing Studio: scene geometry, rendering and background removal.
 *
 * Coordinates: "scene" pixels. The original image's top-left is (0, 0) and one scene pixel
 * equals one original image pixel. The sticker itself can be moved and stretched, so its
 * rectangle is stored separately from the image's natural size.
 */

export type EffectPreset =
  | "none"
  | "vivid"
  | "cool"
  | "vintage"
  | "sepia"
  | "grayscale"
  | "warm"
  | "fade"
  | "noir"
  | "dramatic"
  | "sunset"
  | "cyber";
export type TextAlign = "left" | "center" | "right";

export type Bounds = { x: number; y: number; width: number; height: number };
export type Point = { x: number; y: number };

/** Properties every stack entry shares, shown in the Layers panel. */
export type LayerMeta = {
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
};

/** Colour and finish for one layer. New layers inherit the sticker's look when added. */
export type LayerStyle = {
  brightness: number;
  contrast: number;
  saturation: number;
  effect: EffectPreset;
  border: boolean;
  borderSize: number;
  borderColor: string;
  shadow: boolean;
  shadowBlur: number;
};

export const DEFAULT_LAYER_STYLE: LayerStyle = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  effect: "none",
  border: false,
  borderSize: 4,
  borderColor: "#ffffff",
  shadow: false,
  shadowBlur: 8,
};

/** Overlay positions are the element's centre in scene pixels. Rotation is in degrees. */
export type TextOverlay = LayerMeta & {
  id: string;
  kind: "text";
  x: number;
  y: number;
  rotation: number;
  text: string;
  font: string;
  size: number;
  color: string;
  bold: boolean;
  align: TextAlign;
  outline: boolean;
  outlineColor: string;
  /** Per-layer colour and finish. */
  style?: LayerStyle;
};

export type ShapeOverlay = LayerMeta & {
  id: string;
  kind: "shape";
  x: number;
  y: number;
  rotation: number;
  shape: ShapeKind;
  size: number;
  color: string;
  filled: boolean;
  /** Per-layer colour and finish. Optional so older overlays keep the defaults. */
  style?: LayerStyle;
};

/**
 * An extra photo placed on the canvas. `assetId` points at the loaded image (kept outside
 * the undo history), `maskId` at its own cut-out mask. Width and height are in scene pixels.
 */
export type ImageOverlay = LayerMeta & {
  id: string;
  kind: "image";
  x: number;
  y: number;
  rotation: number;
  width: number;
  height: number;
  assetId: string;
  maskId: string | null;
  /** Per-layer colour and finish. */
  style?: LayerStyle;
};

export type Overlay = TextOverlay | ShapeOverlay | ImageOverlay;

/** Stable id for the main sticker row in the Layers panel. */
export const STICKER_LAYER_ID = "__sticker__";

export type EditSettings = {
  border: boolean;
  borderSize: number;
  borderColor: string;
  shadow: boolean;
  shadowBlur: number;
  background: string;
  brightness: number;
  contrast: number;
  saturation: number;
  effect: EffectPreset;
  overlays: Overlay[];
  /** Where the sticker is drawn. null means its natural size at (0, 0). */
  sticker: Bounds | null;
  /** Layer-panel state for the main sticker. */
  stickerLayer: LayerMeta;
  /** Key of the cut-out mask in the mask store. null means nothing removed. */
  maskId: string | null;
};

/** The sticker image after background removal, ready to draw. */
export type StickerSource = { source: CanvasImageSource; width: number; height: number };

export const DEFAULT_SETTINGS: EditSettings = {
  border: true,
  borderSize: 4,
  borderColor: "#ffffff",
  shadow: true,
  shadowBlur: 8,
  background: "transparent",
  brightness: 100,
  contrast: 100,
  saturation: 100,
  effect: "none",
  overlays: [],
  sticker: null,
  stickerLayer: { name: "Sticker", visible: true, locked: false, opacity: 1 },
  maskId: null,
};

export const effectPresets: Array<{ id: EffectPreset; label: string; filter: string }> = [
  { id: "none", label: "Original", filter: "" },
  { id: "vivid", label: "Vivid", filter: "saturate(1.6) contrast(1.08)" },
  { id: "cool", label: "Cool", filter: "hue-rotate(18deg) saturate(1.15)" },
  { id: "vintage", label: "Vintage", filter: "sepia(.35) contrast(1.1) saturate(.8)" },
  { id: "sepia", label: "Sepia", filter: "sepia(.85)" },
  { id: "grayscale", label: "Mono", filter: "grayscale(1)" },
  { id: "warm", label: "Warm", filter: "sepia(.25) saturate(1.35) hue-rotate(-12deg)" },
  { id: "fade", label: "Fade", filter: "contrast(.85) brightness(1.08) saturate(.75)" },
  { id: "noir", label: "Noir", filter: "grayscale(1) contrast(1.35) brightness(.95)" },
  { id: "dramatic", label: "Dramatic", filter: "contrast(1.3) saturate(1.25)" },
  { id: "sunset", label: "Sunset", filter: "sepia(.2) saturate(1.5) hue-rotate(-20deg)" },
  { id: "cyber", label: "Cyber", filter: "hue-rotate(40deg) saturate(1.5) contrast(1.1)" },
];

const LINE_HEIGHT = 1.2;
export const MIN_STICKER_SIZE = 16;

export function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

let measureContext: CanvasRenderingContext2D | null = null;
function getMeasureContext() {
  if (!measureContext) measureContext = document.createElement("canvas").getContext("2d");
  return measureContext;
}

export function stickerRect(source: { width: number; height: number }, settings: EditSettings): Bounds {
  return settings.sticker ?? { x: 0, y: 0, width: source.width, height: source.height };
}

export function layerStyle(overlay: Overlay): LayerStyle {
  return overlay.style ?? DEFAULT_LAYER_STYLE;
}

function filterString(look: Pick<LayerStyle, "brightness" | "contrast" | "saturation" | "effect">) {
  const parts: string[] = [];
  if (look.brightness !== 100) parts.push(`brightness(${look.brightness / 100})`);
  if (look.contrast !== 100) parts.push(`contrast(${look.contrast / 100})`);
  if (look.saturation !== 100) parts.push(`saturate(${look.saturation / 100})`);
  const preset = effectPresets.find((item) => item.id === look.effect);
  if (preset?.filter) parts.push(preset.filter);
  return parts.length ? parts.join(" ") : "none";
}

export function canvasPadding(settings: EditSettings) {
  const border = settings.border ? settings.borderSize : 0;
  const shadow = settings.shadow ? settings.shadowBlur * 2.5 : 0;
  return Math.ceil(border + shadow + 12);
}

/** Room for a photo layer's own border and shadow. */
export function layerPadding(style: LayerStyle) {
  const border = style.border ? style.borderSize : 0;
  const shadow = style.shadow ? style.shadowBlur * 2.5 : 0;
  return Math.ceil(border + shadow + 12);
}

/* ---------- Text and shape geometry ---------- */

export function textFont(overlay: TextOverlay) {
  return `${overlay.bold ? 700 : 500} ${overlay.size}px ${overlay.font}`;
}

function textOutlineWidth(overlay: TextOverlay) {
  return overlay.outline ? Math.max(2, overlay.size * 0.16) : 0;
}

function shapeStrokeWidth(overlay: ShapeOverlay) {
  return Math.max(3, overlay.size * 0.07);
}

function textLines(overlay: TextOverlay) {
  return (overlay.text || " ").split("\n");
}

function textLineWidths(overlay: TextOverlay) {
  const lines = textLines(overlay);
  const ctx = getMeasureContext();
  if (!ctx) return lines.map((line) => line.length * overlay.size * 0.6);
  ctx.font = textFont(overlay);
  return lines.map((line) => ctx.measureText(line || " ").width);
}

/** Unrotated width and height of an overlay. */
export function overlaySize(overlay: Overlay) {
  if (overlay.kind === "image") return { width: overlay.width, height: overlay.height };
  if (overlay.kind === "text") {
    const extra = textOutlineWidth(overlay);
    const widths = textLineWidths(overlay);
    return { width: Math.max(...widths) + extra, height: widths.length * overlay.size * LINE_HEIGHT + extra };
  }
  const size = overlay.size + (overlay.filled ? 0 : shapeStrokeWidth(overlay));
  return { width: size, height: size };
}

/** Axis-aligned box that contains the rotated overlay. */
function overlayAabb(overlay: Overlay): Bounds {
  const { width, height } = overlaySize(overlay);
  const angle = (overlay.rotation * Math.PI) / 180;
  const cos = Math.abs(Math.cos(angle));
  const sin = Math.abs(Math.sin(angle));
  const halfWidth = (width * cos + height * sin) / 2;
  const halfHeight = (width * sin + height * cos) / 2;
  return { x: overlay.x - halfWidth, y: overlay.y - halfHeight, width: halfWidth * 2, height: halfHeight * 2 };
}

export function overlayContains(overlay: Overlay, x: number, y: number) {
  const { width, height } = overlaySize(overlay);
  const angle = (-overlay.rotation * Math.PI) / 180;
  const dx = x - overlay.x;
  const dy = y - overlay.y;
  const localX = dx * Math.cos(angle) - dy * Math.sin(angle);
  const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
  return Math.abs(localX) <= width / 2 + 4 && Math.abs(localY) <= height / 2 + 4;
}

function unionBounds(boxes: Bounds[]): Bounds {
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The area that gets exported: the sticker plus any text or shapes. */
export function exportBounds(source: StickerSource, settings: EditSettings): Bounds {
  const pad = canvasPadding(settings);
  const rect = stickerRect(source, settings);
  const boxes = [
    // Keep the main sticker's box even when it is hidden, so the export keeps
    // the same dimensions; hiding a layer removes its pixels, not the canvas.
    { x: rect.x - pad, y: rect.y - pad, width: rect.width + pad * 2, height: rect.height + pad * 2 },
    ...settings.overlays.filter((overlay) => overlay.visible).map((overlay) => {
      const box = overlayAabb(overlay);
      // Each layer may have its own border and shadow, so leave room for its own padding.
      const own = layerPadding(layerStyle(overlay));
      const margin = overlay.kind === "image" ? Math.max(pad, own) : Math.max(4, own);
      return { x: box.x - margin, y: box.y - margin, width: box.width + margin * 2, height: box.height + margin * 2 };
    }),
  ];
  const area = unionBounds(boxes);
  const x = Math.floor(area.x);
  const y = Math.floor(area.y);
  return { x, y, width: Math.ceil(area.x + area.width) - x, height: Math.ceil(area.y + area.height) - y };
}

/* ---------- Shapes ---------- */

/** Regular polygon or star path in a 24×24 box. `inner` (0–1) turns it into a star. */
function polygonPath(points: number, radius: number, cx: number, cy: number, inner?: number) {
  const corners = inner ? points * 2 : points;
  const parts: string[] = [];
  for (let index = 0; index < corners; index += 1) {
    const r = inner && index % 2 === 1 ? radius * inner : radius;
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / corners;
    parts.push(`${(cx + Math.cos(angle) * r).toFixed(2)} ${(cy + Math.sin(angle) * r).toFixed(2)}`);
  }
  return `M${parts.join("L")}Z`;
}

/**
 * Every shape as an SVG path in a 24×24 box, drawn within 2–22. The same path draws the
 * panel icon and the shape on the canvas, so they always match.
 */
export const SHAPES = {
  square: { label: "Square", path: "M5 2h14a3 3 0 0 1 3 3v14a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3V5a3 3 0 0 1 3-3z" },
  circle: { label: "Circle", path: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20z" },
  triangle: { label: "Triangle", path: "M12 2.5 22 20.5H2z" },
  diamond: { label: "Diamond", path: "M12 2 22 12 12 22 2 12z" },
  pentagon: { label: "Pentagon", path: polygonPath(5, 10, 12, 12.8) },
  hexagon: { label: "Hexagon", path: polygonPath(6, 10, 12, 12) },
  octagon: { label: "Octagon", path: polygonPath(8, 10.4, 12, 12) },
  star: { label: "Star", path: polygonPath(5, 10, 12, 12.6, 0.45) },
  burst: { label: "Burst", path: polygonPath(12, 10, 12, 12, 0.72) },
  heart: { label: "Heart", path: "M12 21s-9.5-5.7-9.5-12.3A5.2 5.2 0 0 1 12 5.9a5.2 5.2 0 0 1 9.5 2.8C21.5 15.3 12 21 12 21z" },
  arrow: { label: "Arrow", path: "M2 9h11V3.5l9 8.5-9 8.5V15H2z" },
  bubble: { label: "Speech bubble", path: "M4.5 3h15A2.5 2.5 0 0 1 22 5.5v9a2.5 2.5 0 0 1-2.5 2.5H11l-5.5 4.5V17h-1A2.5 2.5 0 0 1 2 14.5v-9A2.5 2.5 0 0 1 4.5 3z" },
  lightning: { label: "Lightning", path: "M14.5 2 4 13.5h7L9.5 22 20 10h-7z" },
  moon: { label: "Moon", path: "M15 2.4A10 10 0 1 0 21.6 15 8 8 0 0 1 15 2.4z" },
  cross: { label: "Plus", path: "M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" },
  cloud: { label: "Cloud", path: "M6.5 19.5a4.5 4.5 0 0 1-.7-8.95A6.5 6.5 0 0 1 18.2 9a5.25 5.25 0 0 1-.45 10.5z" },
  shield: { label: "Shield", path: "M12 2 20.5 5.2v6.3c0 5-3.6 8.9-8.5 10.5-4.9-1.6-8.5-5.5-8.5-10.5V5.2z" },
  ring: { label: "Ring", path: "M12 2a10 10 0 1 1 0 20a10 10 0 1 1 0-20zM12 6.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 1 0 0-11z" },
  drop: { label: "Drop", path: "M12 2s7.5 8.2 7.5 12.6A7.5 7.5 0 0 1 4.5 14.6C4.5 10.2 12 2 12 2z" },
  flower: {
    label: "Flower",
    path: "M7 7a5 5 0 1 1 10 0a5 5 0 1 1-10 0zM12 12a5 5 0 1 1 10 0a5 5 0 1 1-10 0zM7 17a5 5 0 1 1 10 0a5 5 0 1 1-10 0zM2 12a5 5 0 1 1 10 0a5 5 0 1 1-10 0z",
  },
} as const;

export type ShapeKind = keyof typeof SHAPES;
export const SHAPE_KINDS = Object.keys(SHAPES) as ShapeKind[];

const shapePathCache = new Map<ShapeKind, Path2D>();
function shapePath(shape: ShapeKind) {
  let path = shapePathCache.get(shape);
  if (!path) {
    path = new Path2D(SHAPES[shape].path);
    shapePathCache.set(shape, path);
  }
  return path;
}

/* ---------- Drawing ---------- */

function drawShape(ctx: CanvasRenderingContext2D, overlay: ShapeOverlay) {
  // Paths span 20 units (2–22) around the point (12, 12).
  const scale = overlay.size / 20;
  ctx.scale(scale, scale);
  ctx.translate(-12, -12);
  const path = shapePath(overlay.shape);
  if (overlay.filled) {
    ctx.fillStyle = overlay.color;
    // Non-zero fill: overlapping parts (flower petals) merge, and the ring's inner circle
    // runs the other way so it stays a hole. SVG icons use the same rule.
    ctx.fill(path);
  } else {
    ctx.lineJoin = "round";
    ctx.lineWidth = shapeStrokeWidth(overlay) / scale;
    ctx.strokeStyle = overlay.color;
    ctx.stroke(path);
  }
}

/** Prepared photo layers, by overlay id. */
export type OverlayArt = Map<string, StickerArt>;

function applyShadow(ctx: CanvasRenderingContext2D, settings: EditSettings, pixelScale: number) {
  if (!settings.shadow || settings.shadowBlur <= 0) return;
  applyLayerShadow(ctx, settings.shadow, settings.shadowBlur, pixelScale);
}

function applyLayerShadow(ctx: CanvasRenderingContext2D, on: boolean, blur: number, pixelScale: number) {
  if (!on || blur <= 0) return;
  ctx.shadowColor = "rgba(36, 24, 64, 0.35)";
  ctx.shadowBlur = blur * pixelScale;
  ctx.shadowOffsetY = Math.round(blur / 2) * pixelScale;
}

function drawOverlay(
  ctx: CanvasRenderingContext2D,
  overlay: Overlay,
  settings: EditSettings,
  overlayArt: OverlayArt | undefined,
  pixelScale: number,
) {
  if (!overlay.visible) return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, overlay.opacity));
  ctx.translate(overlay.x, overlay.y);
  if (overlay.rotation) ctx.rotate((overlay.rotation * Math.PI) / 180);
  const style = layerStyle(overlay);
  if (overlay.kind === "image") {
    const art = overlayArt?.get(overlay.id);
    if (art) {
      // The shadow direction stays "down" on screen even when the photo is rotated.
      applyLayerShadow(ctx, style.shadow, style.shadowBlur, pixelScale);
      ctx.drawImage(art.canvas, -overlay.width / 2 - art.pad, -overlay.height / 2 - art.pad);
    }
  } else if (overlay.kind === "text") {
    ctx.filter = filterString(style);
    applyLayerShadow(ctx, style.shadow, style.shadowBlur, pixelScale);
    const lines = textLines(overlay);
    const widths = textLineWidths(overlay);
    const blockWidth = Math.max(...widths);
    const lineHeight = overlay.size * LINE_HEIGHT;
    const startY = (-lines.length * lineHeight) / 2 + lineHeight / 2;
    const x = overlay.align === "left" ? -blockWidth / 2 : overlay.align === "right" ? blockWidth / 2 : 0;
    ctx.font = textFont(overlay);
    ctx.textAlign = overlay.align;
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = textOutlineWidth(overlay);
    ctx.strokeStyle = overlay.outlineColor;
    ctx.fillStyle = overlay.color;
    // Draw every outline first so one line's outline never covers another line's fill.
    if (overlay.outline) lines.forEach((line, index) => ctx.strokeText(line, x, startY + index * lineHeight));
    lines.forEach((line, index) => ctx.fillText(line, x, startY + index * lineHeight));
  } else {
    ctx.filter = filterString(style);
    applyLayerShadow(ctx, style.shadow, style.shadowBlur, pixelScale);
    drawShape(ctx, overlay);
  }
  ctx.restore();
}

/** Sticker art (adjustments, stretch, border) on a canvas padded by `pad` on each side. */
function buildStickerArt(source: StickerSource, settings: EditSettings, pad: number) {
  const rect = stickerRect(source, settings);
  return buildArt(
    source.source,
    rect.width,
    rect.height,
    settings,
    { on: settings.border, size: settings.borderSize, color: settings.borderColor },
    pad,
  );
}

/** Any picture drawn at width×height with one layer's adjustments and border. */
function buildArt(
  source: CanvasImageSource,
  artWidth: number,
  artHeight: number,
  look: Pick<LayerStyle, "brightness" | "contrast" | "saturation" | "effect">,
  border: { on: boolean; size: number; color: string },
  pad: number,
) {
  const width = artWidth + pad * 2;
  const height = artHeight + pad * 2;

  const base = makeCanvas(width, height);
  const baseCtx = base.getContext("2d");
  if (!baseCtx) return null;
  baseCtx.filter = filterString(look);
  baseCtx.drawImage(source, pad, pad, artWidth, artHeight);
  baseCtx.filter = "none";

  if (!border.on || border.size <= 0) return base;

  // Solid silhouette of the sticker in the border colour.
  const tint = makeCanvas(width, height);
  const tintCtx = tint.getContext("2d");
  const outlined = makeCanvas(width, height);
  const outlinedCtx = outlined.getContext("2d");
  if (!tintCtx || !outlinedCtx) return base;
  tintCtx.drawImage(source, pad, pad, artWidth, artHeight);
  tintCtx.globalCompositeOperation = "source-in";
  tintCtx.fillStyle = border.color;
  tintCtx.fillRect(0, 0, width, height);

  // Stamp the silhouette around concentric rings to dilate it by borderSize.
  for (let radius = border.size; radius > 0; radius -= 2) {
    const steps = Math.min(72, Math.max(16, Math.ceil(radius * 6)));
    for (let step = 0; step < steps; step += 1) {
      const angle = (step / steps) * Math.PI * 2;
      outlinedCtx.drawImage(tint, Math.cos(angle) * radius, Math.sin(angle) * radius);
    }
  }
  outlinedCtx.drawImage(base, 0, 0);
  return outlined;
}

/** The sticker art with its padding, so it can be built once and drawn many times. */
export type StickerArt = { canvas: HTMLCanvasElement; pad: number };

/** Builds the sticker art. Pan and zoom reuse it, so only real edits rebuild it. */
export function prepareStickerArt(source: StickerSource, settings: EditSettings): StickerArt | null {
  const pad = canvasPadding(settings);
  const canvas = buildStickerArt(source, settings, pad);
  return canvas ? { canvas, pad } : null;
}

/** Builds a photo layer's art at its current size with that layer's own look and border. */
export function prepareImageArt(source: CanvasImageSource, width: number, height: number, style: LayerStyle): StickerArt | null {
  const pad = layerPadding(style);
  const canvas = buildArt(
    source,
    Math.max(1, Math.round(width)),
    Math.max(1, Math.round(height)),
    style,
    { on: style.border, size: style.borderSize, color: style.borderColor },
    pad,
  );
  return canvas ? { canvas, pad } : null;
}

/**
 * Draws the edited sticker in scene coordinates using the context's current transform.
 * `pixelScale` is screen pixels per scene pixel: canvas shadows ignore the transform,
 * so they are scaled by hand to look the same at every zoom.
 */
function drawScene(
  ctx: CanvasRenderingContext2D,
  source: StickerSource,
  settings: EditSettings,
  art: StickerArt | null,
  pixelScale = 1,
  overlayArt?: OverlayArt,
) {
  const rect = stickerRect(source, settings);
  if (settings.background !== "transparent") {
    const area = exportBounds(source, settings);
    ctx.fillStyle = settings.background;
    ctx.fillRect(area.x, area.y, area.width, area.height);
  }

  if (art && settings.stickerLayer.visible) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, Math.max(0, settings.stickerLayer.opacity));
    applyShadow(ctx, settings, pixelScale);
    ctx.drawImage(art.canvas, rect.x - art.pad, rect.y - art.pad);
    ctx.restore();
  }

  for (const overlay of settings.overlays) drawOverlay(ctx, overlay, settings, overlayArt, pixelScale);
}

/** What part of the scene the editor shows: centre point, zoom and rotation. */
export type Camera = { x: number; y: number; scale: number; rotation: number };

/**
 * Preview: fills the whole stage. The scene is drawn through the camera, so the
 * workspace has no edges and edits never change the view.
 */
export function renderPreview(
  target: HTMLCanvasElement,
  source: StickerSource,
  settings: EditSettings,
  art: StickerArt | null,
  camera: Camera,
  width: number,
  height: number,
  overlayArt?: OverlayArt,
) {
  const ratio = window.devicePixelRatio || 1;
  const pixelWidth = Math.max(1, Math.round(width * ratio));
  const pixelHeight = Math.max(1, Math.round(height * ratio));
  if (target.width !== pixelWidth) target.width = pixelWidth;
  if (target.height !== pixelHeight) target.height = pixelHeight;
  const ctx = target.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pixelWidth, pixelHeight);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.translate(width / 2, height / 2);
  ctx.rotate((camera.rotation * Math.PI) / 180);
  ctx.scale(camera.scale, camera.scale);
  ctx.translate(-camera.x, -camera.y);
  // Zoomed far in, show real pixels so erasing is precise.
  ctx.imageSmoothingEnabled = camera.scale < 3;
  drawScene(ctx, source, settings, art, camera.scale * ratio, overlayArt);
}

export function renderExport(source: StickerSource, settings: EditSettings, overlayArt?: OverlayArt) {
  const area = exportBounds(source, settings);
  const canvas = makeCanvas(area.width, area.height);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.translate(-area.x, -area.y);
  drawScene(ctx, source, settings, prepareStickerArt(source, settings), 1, overlayArt);
  return canvas;
}

/* ---------- Background removal ---------- */

/** Applies a cut-out mask (kept pixels are opaque) to the original image. */
export function applyMask(image: HTMLImageElement, mask: HTMLCanvasElement): HTMLCanvasElement {
  const canvas = makeCanvas(image.naturalWidth, image.naturalHeight);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.drawImage(image, 0, 0);
  ctx.globalCompositeOperation = "destination-in";
  ctx.drawImage(mask, 0, 0);
  return canvas;
}

function readPixels(source: CanvasImageSource, width: number, height: number) {
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(source, 0, 0);
  return ctx.getImageData(0, 0, width, height);
}

function opaqueMask(width: number, height: number) {
  const mask = makeCanvas(width, height);
  const ctx = mask.getContext("2d");
  if (ctx) {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
  }
  return mask;
}

/* ---------- Background removal: pixel logic ----------
 * These functions work on plain pixel arrays (no canvas), so they can be tested on their own.
 */

type Rgb = [number, number, number];

/** Perceptual-ish colour distance on a 0–255 scale (green counts most, like the eye). */
function colourDistance(pixels: Uint8ClampedArray, index: number, colour: Rgb) {
  const dr = pixels[index * 4] - colour[0];
  const dg = pixels[index * 4 + 1] - colour[1];
  const db = pixels[index * 4 + 2] - colour[2];
  return Math.sqrt((2 * dr * dr + 4 * dg * dg + 3 * db * db) / 9);
}

function pixelDistance(pixels: Uint8ClampedArray, a: number, b: number) {
  return colourDistance(pixels, a, [pixels[b * 4], pixels[b * 4 + 1], pixels[b * 4 + 2]]);
}

function smoothstep(edge0: number, edge1: number, value: number) {
  const t = Math.min(1, Math.max(0, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/** Tolerance (0–100) as a colour distance. Default 20 ≈ 41, which keeps light subject colours. */
function toleranceDistance(tolerance: number) {
  return Math.max(3, (tolerance / 100) * 255 * 0.8);
}

function edgeIndices(width: number, height: number) {
  const edge: number[] = [];
  for (let x = 0; x < width; x += 1) {
    edge.push(x);
    if (height > 1) edge.push((height - 1) * width + x);
  }
  for (let y = 1; y < height - 1; y += 1) {
    edge.push(y * width);
    if (width > 1) edge.push(y * width + width - 1);
  }
  return edge;
}

/**
 * The background's colours, read from the image border: the most common colour groups
 * (up to 3, e.g. a two-tone backdrop), each averaged from its real pixels.
 */
export function backgroundColours(pixels: Uint8ClampedArray, alpha: Uint8ClampedArray, width: number, height: number): Rgb[] {
  const groups = new Map<number, { count: number; r: number; g: number; b: number }>();
  let opaque = 0;
  for (const index of edgeIndices(width, height)) {
    if (alpha[index] < 16) continue;
    opaque += 1;
    const r = pixels[index * 4];
    const g = pixels[index * 4 + 1];
    const b = pixels[index * 4 + 2];
    // 16 levels per channel, so JPEG noise lands in the same group.
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const group = groups.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    group.count += 1;
    group.r += r;
    group.g += g;
    group.b += b;
    groups.set(key, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.count - a.count);
  const picked = sorted.filter((group, index) => index === 0 || group.count >= opaque * 0.12).slice(0, 3);
  return picked.map((group) => [group.r / group.count, group.g / group.count, group.b / group.count]);
}

/**
 * Works out which pixels around `seeds` are background. Returns, for every pixel, how much
 * of it to keep (0 = remove, 255 = keep), or null when nothing matched.
 *
 * - A pixel joins the background if its colour is within tolerance of a background colour,
 *   or if it is a small step from its already-removed neighbour and still fairly close
 *   (this follows soft gradients and shadows without leaking into the subject).
 * - Small leftover specks that look like background are removed.
 * - The cut edge is anti-aliased from how close each edge pixel is to the background,
 *   so it is smooth instead of jagged, with no light halo.
 */
export function computeCutout(
  pixels: Uint8ClampedArray,
  alpha: Uint8ClampedArray,
  width: number,
  height: number,
  tolerance: number,
  seeds: number[],
  colours: Rgb[],
): Uint8ClampedArray | null {
  const total = width * height;
  const threshold = toleranceDistance(tolerance);
  const distance = new Float32Array(total);
  for (let index = 0; index < total; index += 1) {
    let best = Infinity;
    for (const colour of colours) best = Math.min(best, colourDistance(pixels, index, colour));
    distance[index] = best;
  }
  const isBackgroundLike = (index: number) => alpha[index] < 16 || distance[index] <= threshold;

  const removed = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  for (const seed of seeds) {
    if (seed < 0 || seed >= total || removed[seed] || !isBackgroundLike(seed)) continue;
    removed[seed] = 1;
    queue[tail++] = seed;
  }
  if (!tail) return null;

  const neighbours = (index: number, visit: (next: number) => void) => {
    const x = index % width;
    if (x > 0) visit(index - 1);
    if (x < width - 1) visit(index + 1);
    if (index >= width) visit(index - width);
    if (index < total - width) visit(index + width);
  };

  while (head < tail) {
    const index = queue[head++];
    neighbours(index, (next) => {
      if (removed[next]) return;
      const follows =
        isBackgroundLike(next) || (distance[next] <= threshold * 2 && pixelDistance(pixels, next, index) <= threshold * 0.3);
      if (follows) {
        removed[next] = 1;
        queue[tail++] = next;
      }
    });
  }

  // Leftover specks: small islands that look like background (noise, stray shadow
  // pixels). Real details such as text or eye highlights don't look like the
  // background, so they stay.
  const visited = new Uint8Array(total);
  const island: number[] = [];
  const maxSpeck = Math.max(24, Math.round(total * 0.002));
  for (let start = 0; start < total; start += 1) {
    if (removed[start] || visited[start] || alpha[start] < 16) continue;
    island.length = 0;
    let sum = 0;
    let tooBig = false;
    visited[start] = 1;
    island.push(start);
    for (let cursor = 0; cursor < island.length; cursor += 1) {
      const index = island[cursor];
      sum += Math.min(distance[index], threshold * 4);
      neighbours(index, (next) => {
        if (removed[next] || visited[next] || alpha[next] < 16) return;
        visited[next] = 1;
        island.push(next);
      });
      if (island.length > maxSpeck) {
        tooBig = true;
        break;
      }
    }
    if (tooBig) {
      // Mark the rest of this big island as visited so it isn't scanned again.
      for (let cursor = 0; cursor < island.length; cursor += 1) {
        neighbours(island[cursor], (next) => {
          if (removed[next] || visited[next] || alpha[next] < 16) return;
          visited[next] = 1;
          island.push(next);
        });
      }
      continue;
    }
    if (sum / island.length <= threshold * 2.5) for (const index of island) removed[index] = 1;
  }

  // How much of each pixel to keep (0–255): removed pixels 0; pixels near the cut fade
  // by how background-like they are.
  const out = new Uint8ClampedArray(total).fill(255);
  const band = new Uint8Array(total);
  for (let index = 0; index < total; index += 1) {
    if (removed[index]) {
      out[index] = 0;
      continue;
    }
    let touches = false;
    neighbours(index, (next) => {
      if (removed[next]) touches = true;
    });
    if (touches) band[index] = 1;
  }
  // Widen the band by one pixel for a smoother transition.
  for (let index = 0; index < total; index += 1) {
    if (band[index] !== 1) continue;
    neighbours(index, (next) => {
      if (!removed[next] && !band[next]) band[next] = 2;
    });
  }
  for (let index = 0; index < total; index += 1) {
    if (!band[index]) continue;
    // Only colours near the tolerance fade; anything clearly different stays fully solid,
    // so light parts of the subject at its edge don't get eaten.
    const keep = smoothstep(threshold * 0.6, threshold * 1.25, distance[index]);
    out[index] = Math.round(out[index] * keep);
  }
  // Anti-alias: soften the outermost ring with its neighbours' alpha.
  const softened = new Uint8ClampedArray(out);
  for (let index = 0; index < total; index += 1) {
    if (band[index] !== 1) continue;
    let sum = out[index] * 2;
    let count = 2;
    neighbours(index, (next) => {
      sum += out[next];
      count += 1;
    });
    softened[index] = Math.min(out[index], Math.round(sum / count));
  }
  return softened;
}

/* ---------- Background removal: canvas wrappers ---------- */

function readAlpha(image: HTMLImageElement, mask: HTMLCanvasElement | null) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const pixels = readPixels(image, width, height).data;
  const maskPixels = mask ? readPixels(mask, width, height).data : null;
  const alpha = new Uint8ClampedArray(width * height);
  for (let index = 0; index < alpha.length; index += 1) {
    alpha[index] = Math.min(pixels[index * 4 + 3], maskPixels ? maskPixels[index * 4 + 3] : 255);
  }
  return { width, height, pixels, alpha };
}

/** New mask = previous mask × keep factor. White where kept, so applyMask can use it. */
function maskFromKeep(keep: Uint8ClampedArray, mask: HTMLCanvasElement | null, width: number, height: number) {
  const previous = mask ? readPixels(mask, width, height).data : null;
  const data = new ImageData(width, height);
  for (let index = 0; index < keep.length; index += 1) {
    const before = previous ? previous[index * 4 + 3] : 255;
    data.data[index * 4] = 255;
    data.data[index * 4 + 1] = 255;
    data.data[index * 4 + 2] = 255;
    data.data[index * 4 + 3] = Math.round((before * keep[index]) / 255);
  }
  const canvas = makeCanvas(width, height);
  canvas.getContext("2d")?.putImageData(data, 0, 0);
  return canvas;
}

/**
 * Cleans an AI cut-out's alpha channel (one byte per pixel, edited in place).
 *
 * The small quantised model leaves speckles of half-kept background around the
 * subject. Real subjects are a few large connected areas, so:
 *  - very faint pixels are dropped,
 *  - solid areas much smaller than the largest one are removed as noise,
 *  - soft edge pixels are kept only next to a part that stays.
 */
export function cleanAiAlpha(alpha: Uint8ClampedArray, width: number, height: number) {
  const total = width * height;
  const SOLID = 128;
  for (let index = 0; index < total; index += 1) if (alpha[index] < 40) alpha[index] = 0;

  // Label solid connected areas (4-neighbour flood fill).
  const label = new Int32Array(total).fill(-1);
  const sizes: number[] = [];
  const queue = new Int32Array(total);
  for (let start = 0; start < total; start += 1) {
    if (alpha[start] < SOLID || label[start] !== -1) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = id;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const visit = (next: number) => {
        if (alpha[next] >= SOLID && label[next] === -1) {
          label[next] = id;
          queue[tail++] = next;
        }
      };
      if (x > 0) visit(index - 1);
      if (x < width - 1) visit(index + 1);
      if (index >= width) visit(index - width);
      if (index < total - width) visit(index + width);
    }
    sizes.push(tail);
  }
  if (!sizes.length) return alpha;

  // Keep areas at least 2% the size of the largest (text and separate parts survive).
  const largest = Math.max(...sizes);
  const keepArea = sizes.map((size) => size >= Math.max(64, largest * 0.02));

  // Distance to a kept area, up to 3 pixels, for the soft edge.
  const near = new Uint8Array(total);
  let frontier: number[] = [];
  for (let index = 0; index < total; index += 1) {
    if (label[index] !== -1 && keepArea[label[index]]) {
      near[index] = 1;
      frontier.push(index);
    }
  }
  for (let step = 0; step < 3; step += 1) {
    const next: number[] = [];
    for (const index of frontier) {
      const x = index % width;
      const neighbours = [x > 0 ? index - 1 : -1, x < width - 1 ? index + 1 : -1, index - width, index + width];
      for (const n of neighbours) {
        if (n < 0 || n >= total || near[n]) continue;
        near[n] = 1;
        next.push(n);
      }
    }
    frontier = next;
  }

  for (let index = 0; index < total; index += 1) {
    if (label[index] !== -1) {
      if (!keepArea[label[index]]) alpha[index] = 0;
    } else if (!near[index]) {
      alpha[index] = 0;
    }
  }
  return alpha;
}

/**
 * Applies an AI cut-out (a PNG whose alpha marks the subject) on top of the current
 * mask, so earlier erasing is kept and the result can be undone or touched up.
 */
export function combineAiMask(cutout: CanvasImageSource, image: HTMLImageElement, mask: HTMLCanvasElement | null) {
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(cutout, 0, 0, width, height);
  const source = ctx.getImageData(0, 0, width, height).data;
  const aiAlpha = new Uint8ClampedArray(width * height);
  for (let index = 0; index < aiAlpha.length; index += 1) aiAlpha[index] = source[index * 4 + 3];
  cleanAiAlpha(aiAlpha, width, height);
  const previous = mask ? readPixels(mask, width, height).data : null;
  const result = new ImageData(width, height);
  for (let index = 0; index < width * height; index += 1) {
    const before = previous ? previous[index * 4 + 3] : 255;
    result.data[index * 4] = 255;
    result.data[index * 4 + 1] = 255;
    result.data[index * 4 + 2] = 255;
    result.data[index * 4 + 3] = Math.round((before * aiAlpha[index]) / 255);
  }
  const maskCanvas = makeCanvas(width, height);
  maskCanvas.getContext("2d")?.putImageData(result, 0, 0);
  return maskCanvas;
}

/**
 * Removes the background automatically, starting from the image border. Only border pixels
 * that match the background colours start the fill, so a subject touching the edge survives.
 */
export function autoRemoveBackground(image: HTMLImageElement, mask: HTMLCanvasElement | null, tolerance: number) {
  const { width, height, pixels, alpha } = readAlpha(image, mask);
  const colours = backgroundColours(pixels, alpha, width, height);
  const result = computeCutout(pixels, alpha, width, height, tolerance, edgeIndices(width, height), colours);
  return result ? maskFromKeep(result, mask, width, height) : null;
}

/** Lasso: keeps only the drawn area ("keep") or erases it ("erase"). Points are image pixels. */
export function applyLasso(image: HTMLImageElement, mask: HTMLCanvasElement | null, points: Point[], mode: "keep" | "erase") {
  if (points.length < 3) return null;
  const width = image.naturalWidth;
  const height = image.naturalHeight;
  const shape = makeCanvas(width, height);
  const shapeCtx = shape.getContext("2d");
  const result = makeCanvas(width, height);
  const ctx = result.getContext("2d");
  if (!shapeCtx || !ctx) return null;

  shapeCtx.fillStyle = "#fff";
  shapeCtx.beginPath();
  points.forEach((point, index) => (index === 0 ? shapeCtx.moveTo(point.x, point.y) : shapeCtx.lineTo(point.x, point.y)));
  shapeCtx.closePath();
  shapeCtx.fill();

  ctx.drawImage(mask ?? opaqueMask(width, height), 0, 0);
  ctx.globalCompositeOperation = mode === "keep" ? "destination-in" : "destination-out";
  ctx.drawImage(shape, 0, 0);
  return result;
}

/** A copy of the current mask (or a fully kept one) that a brush stroke can paint into. */
export function createWorkingMask(image: HTMLImageElement, mask: HTMLCanvasElement | null) {
  const working = opaqueMask(image.naturalWidth, image.naturalHeight);
  if (mask) {
    const ctx = working.getContext("2d");
    if (ctx) {
      ctx.clearRect(0, 0, working.width, working.height);
      ctx.drawImage(mask, 0, 0);
    }
  }
  return working;
}

/**
 * Paints one brush segment into a mask. Points and size are in scene pixels; the
 * sticker rectangle maps them onto the image, so strokes stay correct after a stretch.
 * "erase" removes pixels, "restore" brings back erased ones.
 */
export function paintMask(
  mask: HTMLCanvasElement,
  image: HTMLImageElement,
  rect: Bounds,
  from: Point,
  to: Point,
  size: number,
  mode: "erase" | "restore",
) {
  const ctx = mask.getContext("2d");
  if (!ctx) return;
  ctx.save();
  ctx.globalCompositeOperation = mode === "erase" ? "destination-out" : "source-over";
  ctx.scale(image.naturalWidth / rect.width, image.naturalHeight / rect.height);
  ctx.translate(-rect.x, -rect.y);
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  if (from.x === to.x && from.y === to.y) {
    ctx.beginPath();
    ctx.arc(to.x, to.y, size / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.lineWidth = size;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
  }
  ctx.restore();
}
