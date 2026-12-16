"use client";

import { useState } from "react";
import { APP_NAME, APP_TAGLINE, REPO_URL } from "@/core/brand";
import { EXAMPLES, useExamplePreview, type Example } from "./project/examples";
import { Logo } from "./ui/Logo";
import { useReducedMotion } from "./ui/motion";

type Copied = "idle" | "copied" | "failed";

/**
 * What a phone or small tablet shows instead of the editor: what Primo makes,
 * shown by the examples playing as exported SVGs, and a way to take the link
 * to a computer. Someone who wants to try anyway can open the editor.
 */
export function SmallScreen({ onOpenEditor }: { onOpenEditor: () => void }) {
  const [copied, setCopied] = useState<Copied>("idle");

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };

  return (
    <main className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-md flex-col gap-6 px-5 py-8 text-base">
        <header className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <Logo size={36} animate />
            <span className="text-lg font-semibold">{APP_NAME}</span>
          </div>
          <h1 className="text-2xl leading-tight font-semibold text-balance">{APP_TAGLINE}</h1>
        </header>

        <ul aria-label="Examples made in Primo" className="grid grid-cols-2 gap-3">
          {EXAMPLES.map((example) => (
            <li key={example.id}>
              <ExampleFigure example={example} />
            </li>
          ))}
        </ul>

        <section aria-labelledby="small-screen-desktop" className="flex flex-col gap-3">
          <p id="small-screen-desktop" className="text-muted">
            {APP_NAME} is made for a desktop browser. Open this page on a computer to draw and
            animate.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => void copyLink()}
              className="rounded-md bg-accent px-4 py-2 font-medium text-on-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Copy link
            </button>
            <a
              href={REPO_URL}
              className="rounded-md border border-border px-4 py-2 font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              View on GitHub
            </a>
          </div>
          <p role="status" className="min-h-6 text-muted">
            {copied === "copied" && "Link copied."}
            {copied === "failed" && "Couldn't copy the link. Copy it from the address bar instead."}
          </p>
        </section>

        <button
          type="button"
          onClick={onOpenEditor}
          className="self-start text-muted underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          Open the editor anyway
        </button>
      </div>
    </main>
  );
}

/** An example, playing as its exported SVG; still for anyone who asked for reduced motion. */
function ExampleFigure({ example }: { example: Example }) {
  const preview = useExamplePreview(example);
  const reduce = useReducedMotion();
  return (
    <figure className="flex flex-col gap-1">
      <div className="grid aspect-[3/2] place-items-center overflow-hidden rounded-md border border-border bg-panel">
        {typeof preview === "object" ? (
          // A data: URL of the exported SVG: next/image has nothing to optimise here.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={reduce ? preview.still : preview.playing}
            alt={example.description}
            className="h-full w-full object-contain"
          />
        ) : (
          <span className="text-sm text-muted">
            {preview === "failed" ? "Preview unavailable" : "Loading…"}
          </span>
        )}
      </div>
      <figcaption className="text-sm">{example.title}</figcaption>
    </figure>
  );
}
