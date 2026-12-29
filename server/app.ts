/** Hono app that serves the built client. An own backend can later be mounted under `/api`. */
import { join, normalize } from "node:path";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { bootScript, settings } from "./config";

const YEAR = "public, max-age=31536000, immutable";

export function createApp(dist: string) {
  const app = new Hono();
  const origin = (url: string) => new URL(url).origin;

  app.use(
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        connectSrc: [
          "'self'",
          origin(settings.graphBase),
          origin(settings.authority),
        ],
        imgSrc: ["'self'", "data:", "blob:"],
        // Radix positions its popovers with inline styles.
        styleSrc: ["'self'", "'unsafe-inline'"],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        frameAncestors: ["'none'"],
      },
      referrerPolicy: "no-referrer",
    }),
  );

  app.get("/healthz", (c) => c.text("ok"));
  app.get("/boot.js", (c) =>
    c.body(bootScript(), 200, {
      "Content-Type": "text/javascript",
      "Cache-Control": "no-cache",
    }),
  );

  app.get("*", async (c) => {
    const path = normalize(decodeURIComponent(c.req.path));
    const name = path === "/" ? "/index.html" : path;
    const target = join(dist, name);
    const isInside = target.startsWith(`${dist}/`);
    let file = Bun.file(target);
    if (!isInside || !(await file.exists())) {
      // Unknown pages get the app, missing assets a real 404.
      if (/\.\w+$/.test(name)) return c.notFound();
      file = Bun.file(join(dist, "index.html"));
    }
    const headers: Record<string, string> = {
      "Content-Type": name.endsWith(".webmanifest")
        ? "application/manifest+json"
        : file.type,
      "Cache-Control": name.startsWith("/assets/") ? YEAR : "no-cache",
      Vary: "Accept-Encoding",
    };
    const compressed = Bun.file(`${file.name}.gz`);
    if (
      c.req.header("Accept-Encoding")?.includes("gzip") &&
      (await compressed.exists())
    ) {
      return c.body(compressed.stream(), 200, {
        ...headers,
        "Content-Encoding": "gzip",
      });
    }
    return c.body(file.stream(), 200, headers);
  });

  return app;
}
