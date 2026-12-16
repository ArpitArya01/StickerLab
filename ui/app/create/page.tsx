import type { Metadata } from "next";
import CreationStudio from "@/components/CreationStudio";

export const metadata: Metadata = {
  title: "Creation Studio",
  description: "Create a pack of 16 AI stickers from an idea or reference image.",
};

export default function CreatePage() {
  return <CreationStudio />;
}
