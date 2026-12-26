import type { Metadata } from "next";
import { Suspense } from "react";
import CreationStudio from "@/components/CreationStudio";

export const metadata: Metadata = {
  title: "Creation Studio",
  description: "Create a pack of 9 AI stickers from an idea or reference image.",
};

export default function CreatePage() {
  return (
    <Suspense fallback={<main className="page-content create-page" aria-busy="true" />}>
      <CreationStudio />
    </Suspense>
  );
}
