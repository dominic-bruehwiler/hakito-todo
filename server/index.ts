/** Production web server: `bun run build && bun start`. */
import { resolve } from "node:path";
import { createApp } from "./app";
import { settings } from "./config";

const app = createApp(resolve(import.meta.dir, "../dist"));
const server = Bun.serve({ port: settings.port, fetch: app.fetch });
console.log(`Hakito is running at ${server.url}`);
