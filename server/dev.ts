/** Development server: rebuilds on change and reloads the page. */
import { watch } from "node:fs";
import { join, resolve } from "node:path";
import { build } from "../scripts/build";
import { createApp } from "./app";
import { settings } from "./config";

const root = resolve(import.meta.dir, "..");
const app = createApp(join(root, "dist"));
const RELOAD_SCRIPT =
  "new EventSource('/__reload').onmessage = () => location.reload();";

await build({ dev: true });

const server = Bun.serve({
  port: settings.port,
  idleTimeout: 0,
  routes: {
    // The reload client rides along with the boot script, so the CSP stays the same as in production.
    "/boot.js": async (request) => {
      const boot = await (await app.fetch(request)).text();
      return new Response(boot + RELOAD_SCRIPT, {
        headers: { "Content-Type": "text/javascript" },
      });
    },
    "/__reload": (request, srv) => {
      const stream = new ReadableStream({
        start(controller) {
          clients.add(controller);
          controller.enqueue(": connected\n\n");
          request.signal.addEventListener("abort", () =>
            clients.delete(controller),
          );
        },
      });
      srv.timeout(request, 0);
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
        },
      });
    },
  },
  fetch: app.fetch,
});

const clients = new Set<ReadableStreamDefaultController>();
let timer: ReturnType<typeof setTimeout> | undefined;
for (const folder of ["src", "public"]) {
  watch(join(root, folder), { recursive: true }, () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await build({ dev: true });
        for (const client of clients) client.enqueue("data: reload\n\n");
      } catch (error) {
        console.error(error);
      }
    }, 80);
  });
}
console.log(`Hakito dev server: ${server.url}`);
