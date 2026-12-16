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
  | "i-crown";

export default function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" aria-hidden="true" focusable="false">
      <use href={`/icons.svg#${name}`} />
    </svg>
  );
}
