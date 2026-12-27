"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import EditingStudio from "./EditingStudio";
import { stickerPath, useStickerEdits } from "@/lib/sticker-edits";

/**
 * Next.js keeps a visited page's state when you navigate away and back. Without a key,
 * opening a different generated sticker (?src=...) would show the old editor state,
 * such as an earlier upload, instead of the new sticker. A new src remounts the editor.
 *
 * After Back or Save the editor also starts fresh next time, so saved or discarded
 * edits are not shown again on top of the sticker.
 */
export default function EditingStudioRoute() {
  const src = useSearchParams().get("src") ?? "";
  const edits = useStickerEdits();
  const [resets, setResets] = useState(0);
  const leftRef = useRef(false);

  // Runs when the page is hidden (navigated away from) or unmounted. Resetting while
  // hidden means the user never sees the editor empty itself.
  useEffect(() => {
    const left = leftRef;
    return () => {
      if (!left.current) return;
      left.current = false;
      setResets((count) => count + 1);
    };
  }, []);

  return (
    <EditingStudio
      key={`${src}|${resets}`}
      editVersion={src ? edits[stickerPath(src)] : undefined}
      onLeave={() => {
        leftRef.current = true;
      }}
    />
  );
}
