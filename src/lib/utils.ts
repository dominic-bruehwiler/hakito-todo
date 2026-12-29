import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export const cn = (...inputs: ClassValue[]) => twMerge(clsx(inputs));

/** Ids created on this device; replaced by the server id after the first sync. */
const TEMP = "tmp-";
export const tempId = () => TEMP + crypto.randomUUID();
export const isTempId = (id: string) => id.startsWith(TEMP);

/** Splits "🛒 Groceries" into icon and text. */
export function splitEmoji(name: string): {
  emoji: string | null;
  text: string;
} {
  const match = name.match(
    /^(\p{RI}\p{RI}|\p{Emoji_Presentation}(?:\p{EMod})?(?:\u200d\p{ExtPict}\ufe0f?)*|\p{ExtPict}\ufe0f(?:\u200d\p{ExtPict}\ufe0f?)*)\s*/u,
  );
  if (!match) return { emoji: null, text: name };
  return { emoji: match[1] ?? null, text: name.slice(match[0].length) };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}

export function move<T>(items: T[], from: number, to: number): T[] {
  const next = [...items];
  const [item] = next.splice(from, 1);
  if (item !== undefined) next.splice(to, 0, item);
  return next;
}
