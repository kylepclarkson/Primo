/**
 * Product-level identifiers.
 *
 * `CLASS_PREFIX` appears in every exported class and keyframe name
 * (`primo-<projectId>-<nodeId>`), in browser storage names and in the project
 * file format. Changing it breaks CSS that users have already embedded, so treat it
 * as part of the public output format.
 */
import packageJson from "../../package.json";

export const APP_NAME = "Primo";
/** What Primo is, in one line (Help → About Primo). */
export const APP_DESCRIPTION =
  "Draw primitive SVG shapes, animate them with CSS keyframes, and export plain SVG that plays anywhere.";
/** What Primo does, in plain words: the welcome panel's and the small-screen page's headline. */
export const APP_TAGLINE =
  "Draw shapes, animate them with keyframes, export an SVG that plays anywhere.";
/** The source repository; Help links to it and to its issue tracker. */
export const REPO_URL = "https://github.com/kylepclarkson/Primo";
export const LICENSE_NAME = "MIT License";
/** This build's version, from package.json: shown in About and put in bug reports. */
export const APP_VERSION: string = packageJson.version;
export const CLASS_PREFIX = "primo";
export const PROJECT_FILE_FORMAT = `${CLASS_PREFIX}-project`;
/** The `format` of layers copied to the clipboard (see `serializeNodes`). */
export const NODES_CLIPBOARD_FORMAT = `${CLASS_PREFIX}/nodes`;
/** The IndexedDB database that holds the saved projects. */
export const DATABASE_NAME = CLASS_PREFIX;
/**
 * Where earlier versions kept their one project, in localStorage. It is moved
 * into the database on first start, and removed once that has worked.
 */
export const LEGACY_STORAGE_KEY = `${CLASS_PREFIX}:project`;
/** Set in sessionStorage when someone on a small screen chooses to open the editor anyway. */
export const EDITOR_ANYWAY_KEY = `${CLASS_PREFIX}:open-editor-anyway`;
/** Extension of saved project files: `<name>.primo.json`. */
export const PROJECT_FILE_EXTENSION = `.${CLASS_PREFIX}.json`;
