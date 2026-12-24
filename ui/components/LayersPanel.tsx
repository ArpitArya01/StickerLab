"use client";

import { useRef, useState } from "react";
import type { DragEvent, KeyboardEvent } from "react";
import Icon from "./Icon";
import { STICKER_LAYER_ID } from "@/lib/sticker-editor";

export type LayerListItem = {
  id: string;
  kind: "sticker" | "text" | "shape" | "image";
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  thumbnail?: string;
};

type Props = {
  items: LayerListItem[]; // top-first, main sticker last
  selectedId: string | null; // STICKER_LAYER_ID for main sticker, an overlay id, or null
  hasImage: boolean;
  onSelect: (id: string) => void;
  onAddText: () => void;
  onAddPhoto: () => void;
  onRename: (id: string, name: string) => void;
  onToggleVisible: (id: string) => void;
  onToggleLocked: (id: string) => void;
  onSetOpacity: (id: string, opacity: number) => void;
  onMove: (id: string, direction: 1 | -1) => void; // 1 = toward front/top, -1 = toward back/bottom
  onReorder: (sourceId: string, targetId: string) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
};

type LayerIconName =
  | "i-layers"
  | "i-text"
  | "i-gallery"
  | "i-shapes"
  | "i-grip"
  | "i-eye"
  | "i-eye-off"
  | "i-lock"
  | "i-unlock"
  | "i-chevron-up"
  | "i-chevron-down"
  | "i-copy"
  | "i-trash";

/** Icons used by the layer panel. */
function LayerIcon({ name }: { name: LayerIconName }) {
  return <Icon name={name} />;
}

const fallbackIcons: Record<LayerListItem["kind"], LayerIconName> = {
  sticker: "i-gallery",
  text: "i-text",
  shape: "i-shapes",
  image: "i-gallery",
};

export default function LayersPanel({
  items,
  selectedId,
  hasImage,
  onSelect,
  onAddText,
  onAddPhoto,
  onRename,
  onToggleVisible,
  onToggleLocked,
  onSetOpacity,
  onMove,
  onReorder,
  onDuplicate,
  onDelete,
}: Props) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const editingIdRef = useRef<string | null>(null);

  const stickerIndex = items.findIndex((item) => item.id === STICKER_LAYER_ID);

  const startRename = (item: LayerListItem) => {
    editingIdRef.current = item.id;
    setDraft(item.name);
    setEditingId(item.id);
  };

  const finishRename = (id: string) => {
    if (editingIdRef.current !== id) return;
    editingIdRef.current = null;
    setEditingId(null);
    const fallback = id === STICKER_LAYER_ID ? "Sticker" : "Layer";
    onRename(id, draft.trim() || fallback);
  };

  const cancelRename = (id: string) => {
    if (editingIdRef.current !== id) return;
    editingIdRef.current = null;
    setEditingId(null);
  };

  const handleDragStart = (event: DragEvent<HTMLLIElement>, item: LayerListItem) => {
    if (item.id === STICKER_LAYER_ID || editingId === item.id) {
      event.preventDefault();
      return;
    }
    setDraggingId(item.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", item.id);
    }
  };

  const handleDragOver = (event: DragEvent<HTMLLIElement>, item: LayerListItem) => {
    event.preventDefault();
    if (!draggingId) return;
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    if (dropTargetId !== item.id) setDropTargetId(item.id);
  };

  const handleDragLeave = (event: DragEvent<HTMLLIElement>, item: LayerListItem) => {
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
    setDropTargetId((current) => (current === item.id ? null : current));
  };

  const handleDrop = (event: DragEvent<HTMLLIElement>, item: LayerListItem) => {
    event.preventDefault();
    const sourceId = draggingId ?? event.dataTransfer?.getData("text/plain") ?? "";
    if (sourceId && sourceId !== item.id) onReorder(sourceId, item.id);
    setDraggingId(null);
    setDropTargetId(null);
  };

  const endDrag = () => {
    setDraggingId(null);
    setDropTargetId(null);
  };

  return (
    <section className="ed-layers" aria-label="Layers">
      <div className="ed-layers-header">
        <span className="ed-layers-title">
          <LayerIcon name="i-layers" />
          <span>Layers</span>
        </span>
        <span className="ed-layers-count" aria-label={`${items.length} layers`}>
          {items.length}
        </span>
      </div>

      <div className="ed-layers-actions">
        <button
          type="button"
          className="ed-layers-add"
          onClick={onAddText}
          disabled={!hasImage}
          title="Add text"
          aria-label="Add text"
        >
          <LayerIcon name="i-text" />
          <span>Add text</span>
        </button>
        <button
          type="button"
          className="ed-layers-add"
          onClick={onAddPhoto}
          title="Add photo"
          aria-label="Add photo"
        >
          <LayerIcon name="i-gallery" />
          <span>Add photo</span>
        </button>
      </div>

      <ul className="ed-layers-list">
        {items.map((item, index) => {
          const isSticker = item.id === STICKER_LAYER_ID;
          const isSelected = selectedId === item.id;
          const isDragging = draggingId === item.id;
          const isDropTarget = dropTargetId === item.id && !isDragging;
          const isEditing = editingId === item.id;
          const classes = [
            "ed-layer-row",
            isSticker ? "is-sticker" : "",
            isSelected ? "selected" : "",
            isDragging ? "dragging" : "",
            isDropTarget ? "drop-target" : "",
            item.visible ? "" : "is-hidden",
            item.locked ? "is-locked" : "",
          ]
            .filter(Boolean)
            .join(" ");

          return (
            <li
              key={item.id}
              className={classes}
              draggable={!isSticker && !isEditing}
              tabIndex={0}
              aria-current={isSelected ? "true" : undefined}
              onClick={() => onSelect(item.id)}
              onKeyDown={(event: KeyboardEvent<HTMLLIElement>) => {
                if (event.target !== event.currentTarget) return;
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  onSelect(item.id);
                }
              }}
              onDragStart={(event) => handleDragStart(event, item)}
              onDragOver={(event) => handleDragOver(event, item)}
              onDragLeave={(event) => handleDragLeave(event, item)}
              onDrop={(event) => handleDrop(event, item)}
              onDragEnd={endDrag}
            >
              <div className="ed-layer-main">
                {!isSticker && (
                  <span className="ed-layer-grip" title="Drag to reorder" aria-hidden="true">
                    <LayerIcon name="i-grip" />
                  </span>
                )}

                <span className="ed-layer-thumb" aria-hidden="true">
                  {item.thumbnail ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img className="ed-layer-thumb-img" src={item.thumbnail} alt="" draggable={false} />
                  ) : (
                    <LayerIcon name={fallbackIcons[item.kind]} />
                  )}
                </span>

                {isEditing ? (
                  <input
                    className="ed-layer-name-input"
                    type="text"
                    value={draft}
                    autoFocus
                    aria-label="Layer name"
                    draggable={false}
                    onChange={(event) => setDraft(event.target.value)}
                    onClick={(event) => event.stopPropagation()}
                    onDoubleClick={(event) => event.stopPropagation()}
                    onKeyDown={(event) => {
                      event.stopPropagation();
                      if (event.key === "Enter") {
                        event.preventDefault();
                        finishRename(item.id);
                      } else if (event.key === "Escape") {
                        event.preventDefault();
                        cancelRename(item.id);
                      }
                    }}
                    onBlur={() => finishRename(item.id)}
                    onDragStart={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                  />
                ) : (
                  <span
                    className="ed-layer-name"
                    title="Double-click to rename"
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      startRename(item);
                    }}
                  >
                    {item.name}
                  </span>
                )}

                <span className="ed-layer-toggles">
                  <button
                    type="button"
                    className={`ed-layer-toggle${item.visible ? "" : " off"}`}
                    title={item.visible ? "Hide layer" : "Show layer"}
                    aria-label={item.visible ? "Hide layer" : "Show layer"}
                    aria-pressed={!item.visible}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleVisible(item.id);
                    }}
                  >
                    <LayerIcon name={item.visible ? "i-eye" : "i-eye-off"} />
                  </button>
                  <button
                    type="button"
                    className={`ed-layer-toggle${item.locked ? " on" : ""}`}
                    title={item.locked ? "Unlock layer" : "Lock layer"}
                    aria-label={item.locked ? "Unlock layer" : "Lock layer"}
                    aria-pressed={item.locked}
                    onClick={(event) => {
                      event.stopPropagation();
                      onToggleLocked(item.id);
                    }}
                  >
                    <LayerIcon name={item.locked ? "i-lock" : "i-unlock"} />
                  </button>
                </span>
              </div>

              {isSelected && (
                <div className="ed-layer-details" onClick={(event) => event.stopPropagation()}>
                  <div className="ed-layer-opacity">
                    <span className="ed-layer-opacity-label">Opacity</span>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={item.opacity}
                      aria-label={`Opacity for ${item.name}`}
                      onChange={(event) => onSetOpacity(item.id, Number(event.target.value))}
                    />
                    <output className="ed-layer-opacity-value">{Math.round(item.opacity * 100)}%</output>
                  </div>
                  <div className="ed-layer-actions">
                    <button
                      type="button"
                      className="ed-layer-action"
                      title="Bring forward"
                      aria-label="Bring forward"
                      disabled={isSticker || index === 0}
                      onClick={() => onMove(item.id, 1)}
                    >
                      <LayerIcon name="i-chevron-up" />
                    </button>
                    <button
                      type="button"
                      className="ed-layer-action"
                      title="Send backward"
                      aria-label="Send backward"
                      disabled={isSticker || index === stickerIndex - 1}
                      onClick={() => onMove(item.id, -1)}
                    >
                      <LayerIcon name="i-chevron-down" />
                    </button>
                    <button
                      type="button"
                      className="ed-layer-action"
                      title="Duplicate"
                      aria-label="Duplicate"
                      onClick={() => onDuplicate(item.id)}
                    >
                      <LayerIcon name="i-copy" />
                    </button>
                    <button
                      type="button"
                      className="ed-layer-action danger"
                      title="Delete"
                      aria-label="Delete"
                      onClick={() => onDelete(item.id)}
                    >
                      <LayerIcon name="i-trash" />
                    </button>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="ed-layers-hint">
        Top of the list is the front. Drag to reorder; double-click a name to rename. The main sticker stays at the bottom.
      </p>
    </section>
  );
}