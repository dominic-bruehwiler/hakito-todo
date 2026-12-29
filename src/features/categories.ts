/** Outlook categories are plain names. These are the six defaults of a Microsoft mailbox. */
import { language } from "@/lib/i18n";

const HUES = {
  red: 25,
  orange: 55,
  yellow: 95,
  green: 145,
  blue: 250,
  purple: 305,
} as const;
type Hue = keyof typeof HUES;

const NAMES: Record<"en" | "de", Record<Hue, string>> = {
  en: {
    red: "Red category",
    orange: "Orange category",
    yellow: "Yellow category",
    green: "Green category",
    blue: "Blue category",
    purple: "Purple category",
  },
  de: {
    red: "Rote Kategorie",
    orange: "Orange Kategorie",
    yellow: "Gelbe Kategorie",
    green: "Grüne Kategorie",
    blue: "Blaue Kategorie",
    purple: "Lila Kategorie",
  },
};

export const DEFAULT_CATEGORIES = Object.values(NAMES[language]);

/** Colour of a known default name in either language; a stable one derived from the name otherwise. */
export function categoryColor(name: string): string {
  for (const names of Object.values(NAMES)) {
    for (const hue of Object.keys(HUES) as Hue[]) {
      if (names[hue].toLowerCase() === name.toLowerCase())
        return `oklch(0.68 0.15 ${HUES[hue]})`;
    }
  }
  const hash = [...name].reduce(
    (sum, char) => (sum * 31 + (char.codePointAt(0) ?? 0)) % 360,
    7,
  );
  return `oklch(0.68 0.12 ${hash})`;
}
