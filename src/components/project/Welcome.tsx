"use client";

import { useId, useState } from "react";
import { useDocument, useUi } from "@/store/react";
import { SELECT_TOOL } from "@/store/ui-store";
import {
  EXAMPLES,
  useExamplePreview,
  useOpenExample,
  useReducedMotion,
  type Example,
} from "./examples";
import { Logo } from "../ui/Logo";

/**
 * What a new, empty project shows over the canvas: what Primo makes, how to
 * start, and examples to open. It shows while the project has no layers and
 * the Select tool is on, so picking a drawing tool clears the artboard for
 * the first drag.
 */
export function Welcome() {
  const empty = useDocument((s) => s.doc.root.length === 0);
  const selecting = useUi((s) => s.tool === SELECT_TOOL);
  if (!empty || !selecting) return null;
  return (
    // The overlay lets clicks through to the canvas; only the panel takes them. It sits
    // above the canvas and below the notices.
    <div className="pointer-events-none absolute inset-0 flex overflow-auto p-4">
      <section
        aria-labelledby="welcome-title"
        className="@container pointer-events-auto m-auto w-full max-w-xl rounded-lg border border-border bg-panel p-5 shadow-lg"
      >
        {/* Still: the panel comes and goes as layers are added and removed, and the toolbar's mark already played. */}
        <div className="mb-3">
          <Logo size={40} />
        </div>
        <h2 id="welcome-title" className="text-base font-medium text-foreground">
          Draw shapes, animate them with keyframes, export an SVG that plays anywhere.
        </h2>
        <p className="mt-2 text-muted">
          Pick a shape tool (<kbd className="font-sans">R</kbd>) and drag on the artboard, then
          choose a preset in the timeline.
        </p>
        <h3 className="mt-5 mb-2 font-medium text-foreground">Start from an example</h3>
        <ul className="grid grid-cols-2 gap-2 @min-[24rem]:grid-cols-4">
          {EXAMPLES.map((example) => (
            <li key={example.id}>
              <ExampleCard example={example} />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

/**
 * An example, playing. With reduced motion asked for, it shows its resting
 * frame and plays only while hovered or focused.
 */
function ExampleCard({ example }: { example: Example }) {
  const open = useOpenExample();
  const preview = useExamplePreview(example);
  const reduce = useReducedMotion();
  const [active, setActive] = useState(false);
  const imageId = useId();
  const ready = typeof preview === "object" ? preview : null;
  const src = ready && (reduce && !active ? ready.still : ready.playing);
  return (
    <button
      type="button"
      // Named by its title; the picture's alt text describes it.
      aria-label={example.title}
      aria-describedby={src ? imageId : undefined}
      className="flex w-full flex-col gap-1 rounded-md p-1 text-left hover:bg-background focus-visible:bg-background focus-visible:outline-2 focus-visible:outline-accent"
      onClick={() => void open(example)}
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <span className="grid aspect-[3/2] w-full place-items-center overflow-hidden rounded border border-border bg-background">
        {src ? (
          // A data: URL of the exported SVG: next/image has nothing to optimise here.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            id={imageId}
            src={src}
            alt={example.description}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-xs text-muted">
            {preview === "failed" ? "Preview unavailable" : "Loading…"}
          </span>
        )}
      </span>
      <span className="text-foreground">{example.title}</span>
    </button>
  );
}
