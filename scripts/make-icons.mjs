// Renders the PNG app icons from the SVG sources (uses the Playwright Chromium build).
import { execSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

async function loadPlaywright() {
  try {
    return await import("playwright");
  } catch {
    const globalRoot = execSync("npm root -g").toString().trim();
    return createRequire(path.join(globalRoot, "noop.js"))("playwright");
  }
}
const { chromium } = await loadPlaywright();

const out = new URL("../public/icons/", import.meta.url);
const plain = await readFile(new URL("icon.svg", out), "utf8");
const full = await readFile(new URL("icon-full.svg", out), "utf8");

const jobs = [
  { file: "icon-192.png", svg: plain, size: 192 },
  { file: "icon-512.png", svg: plain, size: 512 },
  { file: "maskable-512.png", svg: full, size: 512 },
  { file: "apple-touch-icon.png", svg: full, size: 180 },
  { file: "favicon-32.png", svg: plain, size: 32 },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const job of jobs) {
  await page.setViewportSize({ width: job.size, height: job.size });
  const svg = job.svg.replace(/width="\d+" height="\d+"/, `width="${job.size}" height="${job.size}"`);
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
  const png = await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: job.size, height: job.size } });
  await writeFile(new URL(job.file, out), png);
  console.log("wrote", job.file);
}
await browser.close();
