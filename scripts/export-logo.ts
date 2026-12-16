/**
 * Writes the logo's SVG files from its Primo project, public/logo.primo.json:
 *
 *   public/logo.svg            — the logo at rest (README, social preview)
 *   public/logo-animated.svg   — plays once on load (toolbar, welcome panel)
 *   src/app/icon.svg           — the favicon
 *
 * Edit the logo by opening public/logo.primo.json in Primo, then download the
 * project file over it and run this. The PNG icons (src/app/icon1.png,
 * src/app/apple-icon.png), src/app/favicon.ico (icon1.png in an .ico wrapper)
 * and docs/social-preview.png are rendered from public/logo.svg; re-render
 * them when the logo changes.
 *
 * Usage: pnpm export:logo
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LOGO_PROJECT, logoFiles } from "../src/app/logo-files";

const root = process.cwd();
const files = logoFiles(readFileSync(join(root, LOGO_PROJECT), "utf8"));
for (const [path, content] of Object.entries(files)) writeFileSync(join(root, path), content);
console.log(`Wrote ${Object.keys(files).join(", ")}`);
