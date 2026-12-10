"use client";

import { use } from "react";
import { browser } from "react-dom";
import { Editor } from "./Editor";

/**
 * Renders the editor only in the browser. The editor restores the project from
 * localStorage on its first render, which the server can't reproduce, so
 * prerendering it would cause a hydration mismatch. `use(browser())` suspends
 * during prerendering, and the page's <Suspense> fallback is served instead.
 */
export function BrowserOnlyEditor() {
  use(browser("The editor restores the project from localStorage."));
  return <Editor />;
}
