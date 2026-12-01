// Builds (or serves, for `tauri dev`) the site for the desktop app.
//   node scripts/desktop-ui.mjs build   → static files in out/
//   node scripts/desktop-ui.mjs dev     → next dev on port 3000
// The website's own build (`npm run build`) is not affected.
import { spawnSync } from "node:child_process";
import { copyFileSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const mode = process.argv[2] === "dev" ? "dev" : "build";
const root = join(import.meta.dirname, "..");
const next = createRequire(import.meta.url).resolve("next/dist/bin/next");

const run = spawnSync(process.execPath, [next, mode, ...(mode === "dev" ? ["-p", "3000"] : [])], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, FILEMASTER_DESKTOP: "1" },
});
if (run.status !== 0) process.exit(run.status ?? 1);

if (mode === "build") {
  // onnxruntime-web makes the bundler emit its 29.5 MB engine, but the
  // Upscale tool always loads the engine from /models (see
  // lib/image/upscale/engines/best.ts), so this copy is never used.
  const media = join(root, "out", "_next", "static", "media");
  for (const name of readdirSync(media)) {
    if (/^ort-wasm-simd-threaded\.jsep\..*\.wasm$/.test(name)) {
      rmSync(join(media, name));
      console.log(`Removed unused duplicate: _next/static/media/${name}`);
    }
  }

  // Next.js 16's static export writes a page's navigation data to
  // "image-tools/__next.image-tools/__PAGE__.txt", but the page asks for
  // "image-tools/__next.image-tools.__PAGE__.txt" when you follow a link,
  // gets a 404 and falls back to a slower load. Add the name it asks for.
  const out = join(root, "out");
  let added = 0;
  for (const entry of readdirSync(out, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".txt")) continue;
    const rel = join(entry.parentPath, entry.name).slice(out.length + 1).replace(/\\/g, "/");
    const at = rel.search(/(^|\/)__next\.[^/]*\//);
    if (at < 0 || rel.startsWith("_next/")) continue;
    const start = at === 0 ? 0 : at + 1;
    const flat = rel.slice(0, start) + rel.slice(start).replace(/\//g, ".");
    copyFileSync(join(out, rel), join(out, flat));
    added++;
  }
  console.log(`Added ${added} navigation data files under the names pages ask for.`);
}
