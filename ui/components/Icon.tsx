export type IconName =
  | "i-home"
  | "i-compass"
  | "i-create"
  | "i-edit"
  | "i-gallery"
  | "i-heart"
  | "i-search"
  | "i-bell"
  | "i-menu"
  | "i-arrow"
  | "i-back"
  | "i-upload"
  | "i-download"
  | "i-refresh"
  | "i-close"
  | "i-folder"
  | "i-users"
  | "i-crown"
  | "i-undo"
  | "i-redo"
  | "i-zoom-in"
  | "i-zoom-out"
  | "i-fit"
  | "i-text"
  | "i-shapes"
  | "i-sparkle"
  | "i-background"
  | "i-layers"
  | "i-eraser"
  | "i-expand"
  | "i-collapse"
  | "i-rotate-left"
  | "i-rotate-right"
  | "i-hand";

export default function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" aria-hidden="true" focusable="false">
      <use href={`/icons.svg#${name}`} />
    </svg>
  );
}
