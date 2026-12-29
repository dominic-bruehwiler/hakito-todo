/**
 * Renders every icon from one SVG definition. Uses the Tauri CLI as rasteriser,
 * so no image library is needed. Run after changing the logo: `bun run icons`.
 */
import { copyFile, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { $ } from "bun";

const root = join(import.meta.dir, "..");
const icons = join(root, "public/icons");

/** The mark on a black tile. `inset` is the free margin, `radius` the corner radius (both of 1024). */
function svg({
  inset,
  radius,
  scale,
}: {
  inset: number;
  radius: number;
  scale: number;
}) {
  const size = 1024 - 2 * inset;
  // The mark is drawn on a 64 grid and centred at (32, 32.5).
  const k = (size / 64) * scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <rect x="${inset}" y="${inset}" width="${size}" height="${size}" rx="${radius}" fill="#111"/>
  <g transform="translate(512 512) scale(${k}) translate(-32 -32.5)" fill="none" stroke="#fff" stroke-linecap="round">
    <path d="M27 44 47 21" stroke-width="7"/>
    <circle cx="17.5" cy="34.5" r="4.25" fill="#fff" stroke="none"/>
  </g>
</svg>
`;
}

const work = await mkdtemp(join(tmpdir(), "hakito-icons-"));
async function render(source: string, sizes: Record<number, string>) {
  const file = join(work, "source.svg");
  const out = join(work, "out");
  await rm(out, { recursive: true, force: true });
  await Bun.write(file, source);
  await $`bunx tauri icon ${file} -o ${out} ${Object.keys(sizes).flatMap((s) => ["-p", s])}`.quiet();
  for (const [size, name] of Object.entries(sizes))
    await copyFile(join(out, `${size}x${size}.png`), join(icons, name));
}

await mkdir(icons, { recursive: true });
const web = svg({ inset: 0, radius: 256, scale: 1 });
await Bun.write(join(icons, "icon.svg"), web);
await render(web, { 192: "icon-192.png", 512: "icon-512.png" });
// Launchers cut these to their own shape: full bleed, mark inside the safe zone.
await render(svg({ inset: 0, radius: 0, scale: 0.8 }), {
  180: "apple-touch-icon.png",
  512: "maskable-512.png",
});

// Desktop icons. macOS expects a margin around the tile.
const desktop = join(root, "design/icon-macos.svg");
await Bun.write(desktop, svg({ inset: 100, radius: 186, scale: 1 }));
await $`bunx tauri icon ${desktop} -o ${join(root, "src-tauri/icons")}`.quiet();
await rm(work, { recursive: true, force: true });
