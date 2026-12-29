import { expect, test } from "bun:test";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../server/app";

const parent = await mkdtemp(join(tmpdir(), "hakito-test-"));
const dist = join(parent, "dist");
await Bun.write(join(dist, "index.html"), "<title>Hakito</title>");
await Bun.write(join(dist, "assets/a-123.js"), "let a");
await Bun.write(join(parent, "secret.txt"), "secret");
const app = createApp(dist);

test("serves the app for unknown pages and 404 for missing files", async () => {
  expect(await (await app.request("/some/page")).text()).toContain("Hakito");
  expect((await app.request("/assets/missing.js")).status).toBe(404);
});
test("caches hashed assets for ever, the page never", async () => {
  expect(
    (await app.request("/assets/a-123.js")).headers.get("cache-control"),
  ).toContain("immutable");
  expect((await app.request("/")).headers.get("cache-control")).toBe(
    "no-cache",
  );
});
test("does not leave the dist folder", async () => {
  for (const path of [
    "/../secret.txt",
    "/%2e%2e/secret.txt",
    "/..%2fsecret.txt",
  ]) {
    expect(await (await app.request(path)).text()).not.toContain("secret");
  }
});
test("sends configuration and security headers", async () => {
  const response = await app.request("/boot.js");
  expect(await response.text()).toContain("HAKITO_CONFIG");
  expect(response.headers.get("content-security-policy")).toContain(
    "https://graph.microsoft.com",
  );
});
