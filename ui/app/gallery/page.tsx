import type { Metadata } from "next";
import { Suspense } from "react";
import GalleryView from "@/components/GalleryView";

export const metadata: Metadata = {
  title: "My gallery",
  description: "The sticker packs you made in this browser.",
};

export default function GalleryPage() {
  return (
    <Suspense fallback={<main className="page-content gallery-page" aria-busy="true" />}>
      <GalleryView />
    </Suspense>
  );
}
