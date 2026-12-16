/**
 * The example projects a new user can start from (the empty canvas and
 * Project ▾ → New from example). Each is a project file in this folder,
 * loaded only when asked for, so the editor's bundle doesn't carry them.
 */
import type { PrimoDocument } from "../model/types";
import { parseProject, type ProjectError, type Result } from "../persistence/project-file";

export interface Example {
  /** Stable id, used as a React key and in tests. */
  id: string;
  /** The name shown on its card and menu item (the project's own name). */
  title: string;
  /** What it shows, for the card's alt text. */
  description: string;
  /** The project file's text. */
  load(): Promise<string>;
}

const text = (module: { default: unknown }) => JSON.stringify(module.default);

export const EXAMPLES: readonly Example[] = [
  {
    id: "volleyball-set",
    title: "Volleyball set",
    description: "Two players pass a volleyball back and forth over a net.",
    load: () => import("./volleyball-set.primo.json").then(text),
  },
  {
    id: "toller-fetch",
    title: "Toller fetch",
    description: "Someone throws a ball and a dog runs to fetch it.",
    load: () => import("./toller-fetch.primo.json").then(text),
  },
  {
    id: "beach-day",
    title: "Beach day",
    description: "Waves roll onto the sand and a gull glides past a beach umbrella.",
    load: () => import("./beach-day.primo.json").then(text),
  },
  {
    id: "rainy-day-reading",
    title: "Rainy day reading",
    description: "Someone reads in an armchair while rain falls, a cat watches and tea steams.",
    load: () => import("./rainy-day-reading.primo.json").then(text),
  },
];

/** Load and parse an example. */
export async function loadExample(example: Example): Promise<Result<PrimoDocument, ProjectError>> {
  return parseProject(await example.load());
}
