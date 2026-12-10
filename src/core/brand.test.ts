import { describe, expect, it } from "vitest";
import { CLASS_PREFIX, PROJECT_FILE_FORMAT, STORAGE_KEY } from "./brand";

describe("brand identifiers", () => {
  it("uses a prefix that is a valid start of a CSS class name", () => {
    // Exported classes are `${CLASS_PREFIX}-<projectId>-<nodeId>`; ids may start
    // with a digit, so the prefix must start with a letter.
    expect(CLASS_PREFIX).toMatch(/^[a-z][a-z0-9-]*$/);
  });

  it("derives the file format and storage key from the prefix", () => {
    expect(PROJECT_FILE_FORMAT).toBe("primo-project");
    expect(STORAGE_KEY).toBe("primo:project");
  });
});
