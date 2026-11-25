// Bundles the simulator into one self-contained HTML file with no server and
// no Next.js: the form it would take as an artifact or inside a plugin.
//
//   npm run build:artifact   ->   dist/tradeoff-cafe-live.html
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const root = path.resolve(__dirname, "..");
const out = path.join(root, "dist");
fs.mkdirSync(out, { recursive: true });

async function main() {
  const js = await build({
    entryPoints: [path.join(root, "src/artifact/main.tsx")],
    bundle: true,
    minify: true,
    format: "iife",
    target: "es2020",
    jsx: "automatic",
    alias: { "@": path.join(root, "src") },
    define: { "process.env.NODE_ENV": '"production"' },
    write: false,
    logLevel: "warning",
  });
  const script = js.outputFiles[0].text.replace(/<\/script/g, "<\\/script");

  const cssFile = path.join(out, ".tailwind.css");
  execFileSync(path.join(root, "node_modules/.bin/tailwindcss"), ["-i", path.join(root, "src/app/globals.css"), "-o", cssFile, "--minify"], { cwd: root, stdio: "pipe" });
  const css = fs.readFileSync(cssFile, "utf8");
  fs.rmSync(cssFile);

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tradeoff Cafe Live</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Bitter:wght@500;800&family=DM+Mono:wght@400;500&family=DM+Sans:wght@400;500;700&display=swap" rel="stylesheet">
<style>:root{--font-display:"Bitter";--font-sans:"DM Sans";--font-mono:"DM Mono"}</style>
<style>${css}</style>
</head>
<body>
<div id="root"></div>
<script>${script}</script>
</body>
</html>
`;
  const file = path.join(out, "tradeoff-cafe-live.html");
  fs.writeFileSync(file, html);
  console.log(`${path.relative(root, file)}  ${(html.length / 1024).toFixed(0)} kB`);
}
main();
