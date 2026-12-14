/**
 * Product-level identifiers.
 *
 * `CLASS_PREFIX` appears in every exported class and keyframe name
 * (`primo-<projectId>-<nodeId>`), in localStorage keys and in the project file
 * format. Changing it breaks CSS that users have already embedded, so treat it
 * as part of the public output format.
 */
export const APP_NAME = "Primo";
export const CLASS_PREFIX = "primo";
export const PROJECT_FILE_FORMAT = `${CLASS_PREFIX}-project`;
/** The `format` of layers copied to the clipboard (see `serializeNodes`). */
export const NODES_CLIPBOARD_FORMAT = `${CLASS_PREFIX}/nodes`;
export const STORAGE_KEY = `${CLASS_PREFIX}:project`;
/** Where unreadable stored data is moved before a fresh project starts. */
export const BACKUP_STORAGE_KEY = `${STORAGE_KEY}:backup`;
/** Extension of saved project files: `<name>.primo.json`. */
export const PROJECT_FILE_EXTENSION = `.${CLASS_PREFIX}.json`;
