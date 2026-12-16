/**
 * The Primo logo's checked-in files, exported from its own Primo project
 * (public/logo.primo.json) with Primo's own exporter. `pnpm export:logo`
 * writes them; logo.test.ts fails if they drift from the project.
 */
import { exportProject } from "@/core/export";
import { parseProject } from "@/core/persistence/project-file";

export const LOGO_PROJECT = "public/logo.primo.json";

/** Repo-relative path → content. */
export function logoFiles(projectText: string): Record<string, string> {
  const parsed = parseProject(projectText);
  if (!parsed.ok) throw new Error(`${LOGO_PROJECT}: ${parsed.error.message}`);
  const doc = parsed.value;
  // The SVG of the SVG + CSS export, without its CSS: the logo at rest.
  const still = exportProject(doc, "svg-css").find((f) => f.name.endsWith(".svg"))!.content;
  // One file that plays once, and stays still for visitors who ask for reduced motion.
  const [animated] = exportProject(doc, "svg-inline", { reducedMotion: true });
  return {
    "public/logo.svg": still,
    "public/logo-animated.svg": animated.content,
    "src/app/icon.svg": still,
  };
}
