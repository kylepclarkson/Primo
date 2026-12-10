import { afterEach } from "vitest";

// Unmount React trees between component tests. Only loaded when the test file
// runs in a DOM environment, so Node-only core tests stay free of React.
if (typeof document !== "undefined") {
  const { cleanup } = await import("@testing-library/react");
  afterEach(cleanup);
}

// jsdom has no layout, so it has no ResizeObserver. A no-op stand-in lets
// components that observe their size (the canvas's zoom-to-fit) render.
if (typeof window !== "undefined" && !("ResizeObserver" in globalThis)) {
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
