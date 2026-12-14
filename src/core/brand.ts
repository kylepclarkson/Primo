/**
 * Product-level identifiers.
 *
 * `CLASS_PREFIX` appears in every exported class and keyframe name
 * (`primo-<projectId>-<nodeId>`), in browser storage names and in the project
 * file format. Changing it breaks CSS that users have already embedded, so treat it
 * as part of the public output format.
 */
export const APP_NAME = "Primo";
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
/** Extension of saved project files: `<name>.primo.json`. */
export const PROJECT_FILE_EXTENSION = `.${CLASS_PREFIX}.json`;
