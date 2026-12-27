#!/usr/bin/env node
// Renders public/nexus-mark.svg to desktop/build/icon.png (512x512) using sharp, which the
// Next.js app already depends on. Run from the project root: node desktop/scripts/make-icon.mjs
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(path.join(root, "package.json"));
const sharp = require("sharp");

const SIZE = 512;
const svgPath = path.join(root, "public", "nexus-mark.svg");
const outDir = path.join(root, "desktop", "build");

const svg = fs.readFileSync(svgPath, "utf8").replace("<svg ", `<svg width="${SIZE}" height="${SIZE}" `);
fs.mkdirSync(outDir, { recursive: true });
await sharp(Buffer.from(svg), { density: 384 }).resize(SIZE, SIZE).png().toFile(path.join(outDir, "icon.png"));
fs.copyFileSync(svgPath, path.join(outDir, "icon.svg"));
const meta = await sharp(path.join(outDir, "icon.png")).metadata();
console.log(`wrote desktop/build/icon.png ${meta.width}x${meta.height} (${meta.channels} channels)`);
