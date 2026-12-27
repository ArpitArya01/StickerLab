"use client";

/* Previews are local object URLs; next/image would add nothing. */
/* eslint-disable @next/next/no-img-element */

import { DragEvent, useEffect, useId, useRef, useState } from "react";
import Icon from "../Icon";
import { useToast } from "../ToastProvider";
import { ACCEPTED_TYPES, MAX_UPLOAD_MB } from "@/lib/image-prep";

export type Photo = { id: string; file: File; url: string; width?: number; height?: number };

type Props = {
  photos: Photo[];
  maxFiles: number;
  disabled?: boolean;
  onAdd: (files: File[]) => void;
  onRemove: (id: string) => void;
};

/** Click, drag and drop, or paste (Ctrl+V anywhere on the page) to add photos. */
export default function PhotoDropzone({ photos, maxFiles, disabled, onAdd, onRemove }: Props) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const { showToast } = useToast();
  const full = photos.length >= maxFiles;

  const accept = (list: Iterable<File>) => {
    const files = Array.from(list);
    if (!files.length || disabled) return;
    const valid = files.filter((file) => ACCEPTED_TYPES.includes(file.type) && file.size <= MAX_UPLOAD_MB * 1024 * 1024);
    if (valid.length < files.length) showToast(`Only JPG, PNG or WEBP photos up to ${MAX_UPLOAD_MB} MB can be used.`);
    const room = maxFiles - photos.length;
    if (maxFiles === 1 && valid.length) {
      onAdd(valid.slice(0, 1)); // one photo: a new one replaces the old one
      return;
    }
    if (valid.length > room) showToast(`Only ${maxFiles} photos can be used.`);
    if (room > 0 && valid.length) onAdd(valid.slice(0, room));
  };

  // Paste works anywhere on the page while the upload box is shown.
  const acceptRef = useRef(accept);
  useEffect(() => {
    acceptRef.current = accept;
  });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"));
      if (!files.length) return;
      event.preventDefault();
      acceptRef.current(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const onDrop = (event: DragEvent<HTMLLabelElement>) => {
    event.preventDefault();
    setDragOver(false);
    accept(event.dataTransfer.files);
  };

  const single = maxFiles === 1;
  return (
    <div className="photo-dropzone">
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        accept={ACCEPTED_TYPES.join(",")}
        multiple={!single}
        hidden
        disabled={disabled || (full && !single)}
        onChange={(event) => {
          accept(event.target.files ?? []);
          event.target.value = "";
        }}
      />
      {!(single && photos.length) && (
        <label
          className={`upload-zone${dragOver ? " drag-over" : ""}${disabled || (full && !single) ? " is-disabled" : ""}`}
          htmlFor={inputId}
          onDragEnter={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragOver={(event) => { event.preventDefault(); setDragOver(true); }}
          onDragLeave={(event) => { event.preventDefault(); setDragOver(false); }}
          onDrop={onDrop}
        >
          <span className="upload-icon"><Icon name="i-upload" /></span>
          <b>{single ? "Upload a photo" : "Upload photos"}</b>
          <span>drag and drop, or paste with Ctrl+V</span>
          <small>PNG, JPG or WEBP, up to {MAX_UPLOAD_MB} MB{single ? "" : ` each, up to ${maxFiles} photos`}</small>
        </label>
      )}
      {photos.length > 0 && (
        <ul className={`photo-list${single ? " is-single" : ""}`}>
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <img src={photo.url} alt={single ? "Your photo" : `Photo ${index + 1}`} />
              <button
                type="button"
                className="photo-remove"
                aria-label={single ? "Remove photo" : `Remove photo ${index + 1}`}
                disabled={disabled}
                onClick={() => onRemove(photo.id)}
              >
                <Icon name="i-close" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {single && photos.length > 0 && (
        <button type="button" className="text-link photo-change" disabled={disabled} onClick={() => inputRef.current?.click()}>
          Use a different photo
        </button>
      )}
    </div>
  );
}
