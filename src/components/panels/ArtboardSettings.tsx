"use client";

import {
  ARTBOARD_MAX,
  ARTBOARD_MIN,
  GRID_MAX,
  GRID_MIN,
  setArtboard,
  setGrid,
  type ArtboardPatch,
  type GridPatch,
} from "@/core/model/settings";
import { useDocument, useEditorStores, useUi } from "@/store/react";
import { CheckboxField, ColorField, NumberField, Section } from "./fields";

/** Default background when "Transparent" is turned off. */
const DEFAULT_BACKGROUND = "#ffffff";

/** Artboard and grid settings, shown in the Inspector when nothing is selected. */
export function ArtboardSettings() {
  const { documents, ui } = useEditorStores();
  const artboard = useDocument((s) => s.doc.artboard);
  const grid = useDocument((s) => s.doc.grid);
  const showGrid = useUi((s) => s.showGrid);
  const patchArtboard = (patch: ArtboardPatch) =>
    documents.getState().apply((d) => setArtboard(d, patch));
  const patchGrid = (patch: GridPatch) => documents.getState().apply((d) => setGrid(d, patch));

  return (
    <>
      <Section title="Artboard">
        <NumberField
          label="Width"
          value={artboard.width}
          min={ARTBOARD_MIN}
          max={ARTBOARD_MAX}
          onChange={(width) => patchArtboard({ width })}
        />
        <NumberField
          label="Height"
          value={artboard.height}
          min={ARTBOARD_MIN}
          max={ARTBOARD_MAX}
          onChange={(height) => patchArtboard({ height })}
        />
        <CheckboxField
          label="Transparent"
          checked={artboard.background === null}
          onChange={(transparent) =>
            patchArtboard({ background: transparent ? null : DEFAULT_BACKGROUND })
          }
        />
        {artboard.background !== null && (
          <ColorField
            label="Background"
            value={artboard.background}
            onChange={(background) => patchArtboard({ background })}
          />
        )}
      </Section>
      <Section title="Grid">
        <NumberField
          label="Size"
          value={grid.size}
          min={GRID_MIN}
          max={GRID_MAX}
          onChange={(size) => patchGrid({ size })}
        />
        <CheckboxField label="Snap" checked={grid.snap} onChange={(snap) => patchGrid({ snap })} />
        <CheckboxField
          label="Show grid"
          checked={showGrid}
          onChange={(show) => ui.getState().setShowGrid(show)}
        />
      </Section>
    </>
  );
}
