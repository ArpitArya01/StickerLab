import type { Metadata } from "next";
import { Suspense } from "react";
import EditingStudio from "@/components/EditingStudio";

export const metadata: Metadata = {
  title: "Editing Studio",
  description: "Add a border, shadow, background and effects to your sticker, then export it as a PNG.",
};

export default function EditingPage() {
  return (
    <Suspense fallback={<main className="page-content edit-page" aria-busy="true" />}>
      <EditingStudio />
    </Suspense>
  );
}
