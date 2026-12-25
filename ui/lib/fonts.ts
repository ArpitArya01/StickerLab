export type FontOption = {
  label: string;
  /** CSS font-family value used on the canvas and in previews. */
  value: string;
  /** Google Fonts family query (without "family="), when the font is a web font. */
  google?: string;
};

export const fontOptions: FontOption[] = [
  { label: "DM Sans", value: '"DM Sans", sans-serif' },
  { label: "Space Grotesk", value: '"Space Grotesk", sans-serif' },
  { label: "Montserrat", value: '"Montserrat", sans-serif', google: "Montserrat:wght@400;700" },
  { label: "Poppins", value: '"Poppins", sans-serif', google: "Poppins:wght@400;700" },
  { label: "Oswald", value: '"Oswald", sans-serif', google: "Oswald:wght@400;700" },
  { label: "Anton", value: '"Anton", sans-serif', google: "Anton" },
  { label: "Bebas Neue", value: '"Bebas Neue", sans-serif', google: "Bebas+Neue" },
  { label: "Archivo Black", value: '"Archivo Black", sans-serif', google: "Archivo+Black" },
  { label: "Impact", value: 'Impact, "Arial Black", sans-serif' },
  { label: "Bangers", value: '"Bangers", cursive', google: "Bangers" },
  { label: "Luckiest Guy", value: '"Luckiest Guy", cursive', google: "Luckiest+Guy" },
  { label: "Chewy", value: '"Chewy", cursive', google: "Chewy" },
  { label: "Fredoka", value: '"Fredoka", sans-serif', google: "Fredoka:wght@400;700" },
  { label: "Baloo 2", value: '"Baloo 2", cursive', google: "Baloo+2:wght@400;700" },
  { label: "Righteous", value: '"Righteous", sans-serif', google: "Righteous" },
  { label: "Permanent Marker", value: '"Permanent Marker", cursive', google: "Permanent+Marker" },
  { label: "Pacifico", value: '"Pacifico", cursive', google: "Pacifico" },
  { label: "Lobster", value: '"Lobster", cursive', google: "Lobster" },
  { label: "Dancing Script", value: '"Dancing Script", cursive', google: "Dancing+Script:wght@400;700" },
  { label: "Satisfy", value: '"Satisfy", cursive', google: "Satisfy" },
  { label: "Caveat", value: '"Caveat", cursive', google: "Caveat:wght@400;700" },
  { label: "Shadows Into Light", value: '"Shadows Into Light", cursive', google: "Shadows+Into+Light" },
  { label: "Comic", value: '"Comic Sans MS", "Comic Neue", cursive' },
  { label: "Playfair Display", value: '"Playfair Display", serif', google: "Playfair+Display:wght@400;700" },
  { label: "Georgia", value: "Georgia, serif" },
  { label: "Press Start 2P", value: '"Press Start 2P", monospace', google: "Press+Start+2P" },
];

/** One Google Fonts stylesheet URL covering every web font above. */
export const googleFontsHref = `https://fonts.googleapis.com/css2?${[
  "DM+Sans:wght@400;500;600;700;800",
  "Space+Grotesk:wght@500;600;700",
  ...fontOptions.flatMap((font) => (font.google ? [font.google] : [])),
]
  .map((family) => `family=${family}`)
  .join("&")}&display=swap`;
