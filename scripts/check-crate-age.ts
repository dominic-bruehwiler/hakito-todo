/**
 * Verifies that every crate in Cargo.lock was published at least 15 days ago.
 * Cargo has no such setting, for npm packages `bunfig.toml` takes care of it.
 * `--fix` pins crates that are too new to their latest old enough version.
 */
import { join } from "node:path";
import { $ } from "bun";

const MIN_AGE = 15 * 864e5;
const root = join(import.meta.dir, "../src-tauri");
const cutoff = Date.now() - MIN_AGE;

/** One line of the crates.io index. */
interface IndexVersion {
  vers: string;
  pubtime?: string;
  yanked: boolean;
}

/** The index is a CDN of static files: no rate limit, one small file per crate. */
async function versions(name: string): Promise<IndexVersion[]> {
  const folder =
    name.length < 4
      ? name.length < 3
        ? `${name.length}`
        : `3/${name[0]}`
      : `${name.slice(0, 2)}/${name.slice(2, 4)}`;
  const response = await fetch(
    `https://index.crates.io/${folder}/${name}`.toLowerCase(),
  );
  if (!response.ok)
    throw new Error(`crates.io index: HTTP ${response.status} for ${name}`);
  return (await response.text())
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as IndexVersion);
}

const age = (version: IndexVersion) => Date.parse(version.pubtime ?? "");

const lock = Bun.TOML.parse(
  await Bun.file(join(root, "Cargo.lock")).text(),
) as {
  package: { name: string; version: string; source?: string }[];
};
const crates = lock.package.filter((p) => p.source?.startsWith("registry+"));
const young: { name: string; version: string; candidate?: string }[] = [];
const queue = [...crates];

async function worker() {
  for (let crate = queue.pop(); crate; crate = queue.pop()) {
    const { name, version } = crate;
    const all = await versions(name);
    const published = all.find((v) => v.vers === version);
    // Fail closed: an unknown publication date counts as too new.
    if (published && age(published) < cutoff) continue;
    const major = (v: string) =>
      v.startsWith("0.") ? v.split(".").slice(0, 2).join(".") : v.split(".")[0];
    const candidate = all.findLast(
      (v) =>
        !v.yanked &&
        !v.vers.split("+")[0]?.includes("-") &&
        age(v) < cutoff &&
        major(v.vers) === major(version),
    )?.vers;
    young.push({ name, version, candidate });
  }
}
await Promise.all(Array.from({ length: 32 }, worker));

for (const { name, version, candidate } of young) {
  console.log(
    `${name} ${version} is too new${candidate ? `, use ${candidate}` : ""}`,
  );
  if (process.argv.includes("--fix") && candidate) {
    await $`cargo update ${name}@${version} --precise ${candidate}`
      .cwd(root)
      .nothrow();
  }
}
console.log(`${crates.length} crates checked, ${young.length} too new`);
if (young.length && !process.argv.includes("--fix")) process.exit(1);
