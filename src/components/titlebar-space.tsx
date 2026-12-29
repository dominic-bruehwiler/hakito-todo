import { cn } from "@/lib/utils";

/**
 * Room for the macOS window buttons, which float above the page in the desktop app.
 * Hidden by default: callers pass the `in-[.overlay-titlebar]:block` variant that fits their layout.
 */
export function TitlebarSpace({ className }: { className: string }) {
  return (
    <div
      data-tauri-drag-region
      className={cn("no-print hidden h-7 shrink-0", className)}
    />
  );
}
