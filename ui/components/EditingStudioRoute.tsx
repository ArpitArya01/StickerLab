"use client";

import { useSearchParams } from "next/navigation";
import EditingStudio from "./EditingStudio";

/**
 * Next.js keeps a visited page's state when you navigate away and back. Without a key,
 * opening a different generated sticker (?src=...) would show the old editor state,
 * such as an earlier upload, instead of the new sticker. A new src remounts the editor.
 */
export default function EditingStudioRoute() {
  const src = useSearchParams().get("src") ?? "";
  return <EditingStudio key={src} />;
}
