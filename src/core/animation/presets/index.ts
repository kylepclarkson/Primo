/**
 * Animation presets. A preset is pure data generation: it returns tracks and a
 * timing patch, which `applyPreset` writes into a node's animation as ordinary,
 * editable keyframes.
 *
 * To add a preset: add an entry to `PRESETS`. The preset tests run against
 * every entry automatically.
 */
import { newNodeId, type IdGenerator } from "../../model/ids";
import { named } from "../easing";
import { setTrack } from "../tracks";
import {
  GROUP_ANIM_PROPS,
  type Animation,
  type AnimationTiming,
  type Easing,
  type KeyValue,
  type Track,
  type AnimProp,
} from "../types";

export interface PresetTarget {
  kind: "shape" | "group";
  /** Whether the shape supports draw-on (always false for groups). */
  supportsDraw: boolean;
}

export interface AnimationPreset {
  id: string;
  label: string;
  /** Whether the preset can be applied to this node. */
  appliesTo(target: PresetTarget): boolean;
  timing: Partial<AnimationTiming>;
  /** Keyframes as `[offset, value, easing?]`, per property. */
  tracks: Partial<Record<AnimProp, [number, KeyValue, Easing?][]>>;
}

const transformOnly = (target: PresetTarget) => target.kind === "shape" || target.kind === "group";

export const PRESETS: readonly AnimationPreset[] = [
  {
    id: "spin",
    label: "Spin",
    appliesTo: transformOnly,
    timing: { duration: 2000, easing: named("linear"), iterations: "infinite", fillMode: "none" },
    tracks: {
      rotate: [
        [0, 0],
        [1, 360],
      ],
    },
  },
  {
    id: "pulse",
    label: "Pulse",
    appliesTo: transformOnly,
    timing: {
      duration: 1200,
      easing: named("ease-in-out"),
      iterations: "infinite",
      fillMode: "none",
    },
    tracks: {
      scale: [
        [0, { x: 1, y: 1 }],
        [0.5, { x: 1.15, y: 1.15 }],
        [1, { x: 1, y: 1 }],
      ],
    },
  },
  {
    id: "squash",
    label: "Squash",
    appliesTo: transformOnly,
    timing: {
      duration: 1200,
      easing: named("ease-in-out"),
      iterations: "infinite",
      fillMode: "none",
    },
    tracks: {
      scale: [
        [0, { x: 1, y: 1 }],
        [0.5, { x: 1, y: 0.3 }],
        [1, { x: 1, y: 1 }],
      ],
    },
  },
  {
    id: "bounce",
    label: "Bounce",
    appliesTo: transformOnly,
    timing: { duration: 1000, easing: named("linear"), iterations: "infinite", fillMode: "none" },
    tracks: {
      translate: [
        [0, { x: 0, y: 0 }, named("ease-out")],
        [0.5, { x: 0, y: -30 }, named("ease-in")],
        [1, { x: 0, y: 0 }],
      ],
    },
  },
  {
    id: "fade-in",
    label: "Fade in",
    appliesTo: transformOnly,
    timing: { duration: 800, easing: named("ease-out"), iterations: 1, fillMode: "both" },
    tracks: {
      opacity: [
        [0, 0],
        [1, 1],
      ],
    },
  },
  {
    id: "slide-in",
    label: "Slide in",
    appliesTo: transformOnly,
    timing: { duration: 800, easing: named("ease-out"), iterations: 1, fillMode: "both" },
    tracks: {
      translate: [
        [0, { x: -60, y: 0 }],
        [1, { x: 0, y: 0 }],
      ],
      opacity: [
        [0, 0],
        [1, 1],
      ],
    },
  },
  {
    id: "shake",
    label: "Shake",
    appliesTo: transformOnly,
    timing: {
      duration: 600,
      easing: named("ease-in-out"),
      iterations: "infinite",
      fillMode: "none",
    },
    tracks: {
      translate: [0, 0.2, 0.4, 0.6, 0.8, 1].map((offset, i) => [
        offset,
        { x: i === 0 || i === 5 ? 0 : i % 2 === 1 ? -8 : 8, y: 0 },
      ]),
    },
  },
  {
    id: "draw-on",
    label: "Draw on",
    appliesTo: (target) => target.kind === "shape" && target.supportsDraw,
    timing: { duration: 1500, easing: named("ease-in-out"), iterations: 1, fillMode: "both" },
    tracks: {
      draw: [
        [0, 0],
        [1, 1],
      ],
    },
  },
];

export function getPreset(id: string): AnimationPreset {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) throw new Error(`Unknown preset "${id}"`);
  return preset;
}

/** Presets that can be applied to a node, in menu order. */
export const presetsFor = (target: PresetTarget): AnimationPreset[] =>
  PRESETS.filter((p) => p.appliesTo(target));

/** The preset's tracks as real keyframes, with fresh ids. */
export function presetTracks(preset: AnimationPreset, newId: IdGenerator = newNodeId): Track[] {
  return Object.entries(preset.tracks).map(([prop, frames]) => ({
    prop: prop as AnimProp,
    keyframes: frames!.map(([offset, value, easing]) => ({
      id: newId(),
      offset,
      value: structuredClone(value),
      ...(easing ? { easing } : {}),
    })),
  }));
}

/**
 * Apply a preset to an animation: its tracks replace any existing tracks for
 * the same properties (other tracks are kept), and its timing replaces the
 * matching timing fields. Throws if the preset doesn't apply to the target.
 */
export function applyPreset(
  animation: Animation,
  preset: AnimationPreset,
  target: PresetTarget,
  newId: IdGenerator = newNodeId,
): Animation {
  if (!preset.appliesTo(target)) {
    throw new Error(`Preset "${preset.id}" can't be applied to this ${target.kind}`);
  }
  const tracks = presetTracks(preset, newId);
  if (target.kind === "group" && tracks.some((t) => !GROUP_ANIM_PROPS.includes(t.prop))) {
    throw new Error(`Preset "${preset.id}" animates paint, which groups don't have`);
  }
  const withTiming: Animation = { ...animation, timing: { ...animation.timing, ...preset.timing } };
  return tracks.reduce(setTrack, withTiming);
}
