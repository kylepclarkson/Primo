/**
 * Pure helpers for editing an animation's tracks and keyframes. Every helper
 * returns new objects; keyframes stay sorted by offset, with offsets clamped
 * to [0, 1].
 */
import type { AnimProp, Animation, Keyframe, Track } from "./types";

const clampOffset = (offset: number): number => Math.min(1, Math.max(0, offset));

/** Sort by offset. Stable, so keyframes at the same offset keep their order. */
export const sortKeyframes = (keyframes: readonly Keyframe[]): Keyframe[] =>
  [...keyframes].sort((a, b) => a.offset - b.offset);

export const getTrack = (animation: Animation, prop: AnimProp): Track | undefined =>
  animation.tracks.find((t) => t.prop === prop);

/** Replace the track for `track.prop`, or add it. Keyframes are clamped and sorted. */
export function setTrack(animation: Animation, track: Track): Animation {
  const clean: Track = {
    prop: track.prop,
    keyframes: sortKeyframes(track.keyframes.map((k) => ({ ...k, offset: clampOffset(k.offset) }))),
  };
  const exists = animation.tracks.some((t) => t.prop === track.prop);
  return {
    ...animation,
    tracks: exists
      ? animation.tracks.map((t) => (t.prop === track.prop ? clean : t))
      : [...animation.tracks, clean],
  };
}

export const removeTrack = (animation: Animation, prop: AnimProp): Animation => ({
  ...animation,
  tracks: animation.tracks.filter((t) => t.prop !== prop),
});

/** Add a keyframe to `prop`'s track (creating the track), or replace the one with the same id. */
export function upsertKeyframe(
  animation: Animation,
  prop: AnimProp,
  keyframe: Keyframe,
): Animation {
  const existing = getTrack(animation, prop)?.keyframes ?? [];
  const others = existing.filter((k) => k.id !== keyframe.id);
  return setTrack(animation, { prop, keyframes: [...others, keyframe] });
}

/** Move a keyframe to a new offset (clamped to [0, 1]). */
export function moveKeyframe(
  animation: Animation,
  prop: AnimProp,
  id: string,
  offset: number,
): Animation {
  const track = getTrack(animation, prop);
  if (!track) return animation;
  return setTrack(animation, {
    prop,
    keyframes: track.keyframes.map((k) => (k.id === id ? { ...k, offset } : k)),
  });
}

/** Remove a keyframe. A track left with no keyframes is removed too. */
export function removeKeyframe(animation: Animation, prop: AnimProp, id: string): Animation {
  const track = getTrack(animation, prop);
  if (!track) return animation;
  const keyframes = track.keyframes.filter((k) => k.id !== id);
  return keyframes.length === 0
    ? removeTrack(animation, prop)
    : setTrack(animation, { prop, keyframes });
}
