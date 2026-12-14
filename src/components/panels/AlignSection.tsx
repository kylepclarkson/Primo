"use client";

import {
  ALIGN_EDGES,
  alignsToArtboard,
  canAlign,
  canDistribute,
  DISTRIBUTE_MIN,
  type AlignEdge,
  type Axis,
} from "@/core/model/align";
import type { NodeId } from "@/core/model/types";
import { runAction } from "@/editor/commands";
import { useDocument, useEditorStores } from "@/store/react";
import { Section } from "./fields";

const ALIGN: Record<AlignEdge, { label: string; icon: string }> = {
  left: { label: "Align left edges", icon: "M4 3v18M8 6h10v4H8zM8 14h6v4H8z" },
  center: { label: "Align horizontal centers", icon: "M12 3v18M6 6h12v4H6zM8 14h8v4H8z" },
  right: { label: "Align right edges", icon: "M20 3v18M6 6h10v4H6zM10 14h6v4h-6z" },
  top: { label: "Align top edges", icon: "M3 4h18M6 8h4v10H6zM14 8h4v6h-4z" },
  middle: { label: "Align vertical middles", icon: "M3 12h18M6 6h4v12H6zM14 8h4v8h-4z" },
  bottom: { label: "Align bottom edges", icon: "M3 20h18M6 6h4v10H6zM14 10h4v6h-4z" },
};

const DISTRIBUTE: Record<Axis, { label: string; icon: string }> = {
  x: { label: "Distribute horizontally", icon: "M3 4v16M21 4v16M10 7h4v10h-4z" },
  y: { label: "Distribute vertically", icon: "M4 3h16M4 21h16M7 10h10v4H7z" },
};

const button =
  "grid h-7 w-7 place-items-center rounded text-muted hover:bg-background hover:text-foreground " +
  "focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40 disabled:hover:bg-transparent";

function Icon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinejoin="round" />
    </svg>
  );
}

/**
 * Align buttons for the selection (to the artboard for one layer, to the
 * selection's bounds for more), and distribute buttons for three or more.
 * Locked layers don't move.
 */
export function AlignSection({ ids }: { ids: readonly NodeId[] }) {
  const stores = useEditorStores();
  const doc = useDocument((s) => s.doc);
  const alignable = canAlign(doc, ids);
  const distributable = canDistribute(doc, ids);
  const toArtboard = alignsToArtboard(doc, ids);
  const distributeHint = distributable ? "" : ` (needs ${DISTRIBUTE_MIN} unlocked layers)`;

  return (
    <Section title={toArtboard ? "Align to artboard" : "Align"}>
      <div role="group" aria-label="Align" className="flex flex-wrap gap-0.5">
        {ALIGN_EDGES.map((edge) => {
          const label = ALIGN[edge].label + (toArtboard ? " to the artboard" : "");
          return (
            <button
              key={edge}
              type="button"
              className={button}
              aria-label={label}
              title={label}
              disabled={!alignable}
              onClick={() => runAction({ type: "align", edge }, stores)}
            >
              <Icon d={ALIGN[edge].icon} />
            </button>
          );
        })}
        {!toArtboard &&
          (["x", "y"] as const).map((axis) => (
            <button
              key={axis}
              type="button"
              className={button}
              aria-label={DISTRIBUTE[axis].label}
              title={DISTRIBUTE[axis].label + distributeHint}
              disabled={!distributable}
              onClick={() => runAction({ type: "distribute", axis }, stores)}
            >
              <Icon d={DISTRIBUTE[axis].icon} />
            </button>
          ))}
      </div>
    </Section>
  );
}
