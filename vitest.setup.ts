import { afterEach } from "vitest";

// Unmount React trees between component tests. Only loaded when the test file
// runs in a DOM environment, so Node-only core tests stay free of React.
if (typeof document !== "undefined") {
  const { cleanup } = await import("@testing-library/react");
  afterEach(cleanup);
}
