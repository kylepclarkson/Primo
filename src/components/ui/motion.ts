"use client";

import { useSyncExternalStore } from "react";

const REDUCE_MOTION = "(prefers-reduced-motion: reduce)";

const subscribeToMotion = (onChange: () => void) => {
  if (typeof window.matchMedia !== "function") return () => {};
  const query = window.matchMedia(REDUCE_MOTION);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

/** True if the user asked for reduced motion. */
export const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeToMotion,
    () => typeof window.matchMedia === "function" && window.matchMedia(REDUCE_MOTION).matches,
    () => false,
  );
