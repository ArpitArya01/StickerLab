import type { IconName } from "@/components/Icon";

export type ToolTone = "purple" | "pink" | "green" | "orange" | "blue";

export type Tool = {
  slug: string;
  title: string;
  /** One line on the tool card and in the More menu. */
  short: string;
  /** Under the page title. */
  description: string;
  icon: IconName;
  tone: ToolTone;
  usesAi: boolean;
  minImages: number;
  maxImages: number;
  /** Photos bigger than this (longest side, px) are shrunk in the browser before upload. */
  maxSide: number;
  runLabel: string;
  /** The My Gallery section results are saved in. */
  section: string;
  /** False while the tool is still being built: its page says "coming soon". */
  ready: boolean;
  /** A tip shown under the options. */
  note?: string;
};

export const TOOLS: Tool[] = [
  {
    slug: "enhance",
    title: "Image Enhancer",
    short: "Make a photo clearer and sharper.",
    description: "Add a blurry or soft photo. AI makes it clearer, sharper and about twice as big.",
    icon: "i-sparkle",
    tone: "purple",
    usesAi: true,
    minImages: 1,
    maxImages: 1,
    maxSide: 1536,
    runLabel: "Enhance",
    section: "Enhanced",
    ready: true,
  },
  {
    slug: "upscale",
    title: "8K Upscaler",
    short: "Make a small photo big without blur.",
    description: "Make a photo 2×, 4× or up to 8K, without the blur you get from stretching it.",
    icon: "i-upscale",
    tone: "blue",
    usesAi: true,
    minImages: 1,
    maxImages: 1,
    maxSide: 4096,
    runLabel: "Upscale",
    section: "Upscaled",
    ready: true,
  },
  {
    slug: "restore",
    title: "Photo Restoration",
    short: "Fix old, torn or faded photos.",
    description: "Add an old, scratched or faded photo. AI repairs the damage and brings back detail.",
    icon: "i-restore",
    tone: "orange",
    usesAi: true,
    minImages: 1,
    maxImages: 1,
    maxSide: 2048,
    runLabel: "Restore",
    section: "Restored",
    ready: true,
  },
  {
    slug: "colorize",
    title: "Colorize Image",
    short: "Turn black-and-white photos into color.",
    description: "Add a black-and-white photo. AI adds natural colors.",
    icon: "i-palette",
    tone: "pink",
    usesAi: true,
    minImages: 1,
    maxImages: 1,
    maxSide: 2048,
    runLabel: "Colorize",
    section: "Colorized",
    ready: true,
  },
  {
    slug: "remove-object",
    title: "Object Remover",
    short: "Paint over something to erase it.",
    description: "Paint over a person or thing you don't want. AI removes it and fills in the background.",
    icon: "i-eraser",
    tone: "green",
    usesAi: true,
    minImages: 1,
    maxImages: 1,
    maxSide: 2048,
    runLabel: "Remove",
    section: "Objects removed",
    ready: true,
  },
  {
    slug: "cartoon",
    title: "Cartoon Yourself",
    short: "Turn a photo into a cartoon.",
    description: "Add a photo of a person and pick a style: Cartoon, Anime, 3D, Pixel, Comic or Chibi.",
    icon: "i-smile",
    tone: "orange",
    usesAi: true,
    minImages: 1,
    maxImages: 1,
    maxSide: 2048,
    runLabel: "Cartoonify",
    section: "Cartoons",
    ready: true,
  },
  {
    slug: "logo",
    title: "Logo Maker",
    short: "Get 4 logo ideas from your name.",
    description: "Type your business name and pick a style. You get 4 logo ideas to choose from.",
    icon: "i-badge",
    tone: "purple",
    usesAi: true,
    minImages: 0,
    maxImages: 0,
    maxSide: 0,
    runLabel: "Make logos",
    section: "Logos",
    ready: true,
    note: "AI can misspell names. Pick the best one or try again.",
  },
  {
    slug: "collage",
    title: "Collage Maker",
    short: "Turn up to 10 photos into one collage.",
    description: "Add 2 to 10 photos and say what you want. AI arranges them into one collage.",
    icon: "i-collage",
    tone: "pink",
    usesAi: true,
    minImages: 2,
    maxImages: 10,
    maxSide: 1536,
    runLabel: "Make collage",
    section: "Collages",
    ready: true,
  },
  {
    slug: "vectorize",
    title: "Image Vectorizer",
    short: "Turn a picture into a sharp SVG. Free.",
    description: "Turn a sticker, logo or drawing into an SVG that stays sharp at any size.",
    icon: "i-vector",
    tone: "green",
    usesAi: false,
    minImages: 1,
    maxImages: 1,
    maxSide: 2048,
    runLabel: "Vectorize",
    section: "Vectors",
    ready: true,
    note: "Works best on stickers, logos and cartoons. Photos turn into big files with many shapes.",
  },
];

export function getTool(slug: string): Tool | undefined {
  return TOOLS.find((tool) => tool.slug === slug);
}
