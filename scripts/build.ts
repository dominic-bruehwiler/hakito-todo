/**
 * Builds the client into `dist/`: bundle, static files, service worker and
 * gzip copies. The dev server uses `build({ dev: true })`.
 */
import { cp, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import tailwind from "bun-plugin-tailwind";
import { version } from "../package.json";
import { bootScript, HEAD_LINKS } from "../server/config";

const root = join(import.meta.dir, "..");
const dist = join(root, "dist");

export async function build({ dev = false } = {}) {
  const started = performance.now();
  if (!dev) await rm(dist, { recursive: true, force: true });
  const define = {
    "process.env.NODE_ENV": JSON.stringify(dev ? "development" : "production"),
    "process.env.APP_VERSION": JSON.stringify(version),
  };

  const result = await Bun.build({
    entrypoints: [join(root, "src/index.html")],
    outdir: dist,
    target: "browser",
    splitting: true,
    minify: !dev,
    sourcemap: dev ? "inline" : "none",
    publicPath: "/",
    naming: {
      entry: "[name].[ext]",
      chunk: "assets/[name]-[hash].[ext]",
      asset: "assets/[name]-[hash].[ext]",
    },
    plugins: [tailwind],
    define,
  });
  await cp(join(root, "public"), dist, { recursive: true });
  await Bun.write(join(dist, "boot.js"), bootScript());
  const page = join(dist, "index.html");
  // A function as replacement, because "$" has a meaning in replacement strings.
  await Bun.write(
    page,
    (await Bun.file(page).text()).replace(
      /<!--\s*head-links\s*-->|(?=<\/head>)/,
      () => HEAD_LINKS,
    ),
  );
  if (dev) return;

  // The version is a hash of all files, so any change triggers an update.
  const files = result.outputs.map(
    (o) => `/${relative(dist, o.path).replaceAll("\\", "/")}`,
  );
  const fixed = [
    "/boot.js",
    "/theme.js",
    "/manifest.webmanifest",
    "/icons/icon.svg",
    "/icons/icon-192.png",
  ];
  const precache = [...new Set([...files, ...fixed])];
  const hash = new Bun.CryptoHasher("sha256");
  for (const file of precache)
    hash.update(await Bun.file(join(dist, file)).bytes());
  await Bun.build({
    entrypoints: [join(root, "src/worker/sw.ts")],
    outdir: dist,
    minify: true,
    define: {
      PRECACHE: JSON.stringify(precache),
      VERSION: JSON.stringify(hash.digest("hex").slice(0, 12)),
    },
  });

  let total = 0;
  for (const file of new Bun.Glob(
    "**/*.{js,css,html,svg,webmanifest}",
  ).scanSync(dist)) {
    const path = join(dist, file);
    const compressed = Bun.gzipSync(await Bun.file(path).bytes(), { level: 9 });
    total += compressed.length;
    await Bun.write(`${path}.gz`, compressed);
  }
  const ms = Math.round(performance.now() - started);
  console.log(
    `Built dist/ in ${ms} ms, ${Math.round(total / 1024)} KB gzipped`,
  );
}

if (import.meta.main) await build();
