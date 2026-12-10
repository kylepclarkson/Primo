import { createStore, type StoreApi } from "zustand/vanilla";

/**
 * Playback state, kept apart from the other stores so the playhead can update
 * every frame without re-rendering the panels. The animation clock
 * (`editor/animation-clock.ts`) moves the playhead while playing; scrubbing
 * sets it directly.
 */
export interface PlaybackState {
  /** Playhead, in milliseconds. */
  time: number;
  playing: boolean;
  loop: boolean;
  /** The timeline length the user chose, in ms, or null for automatic. */
  lengthOverride: number | null;
  setTime(time: number): void;
  setPlaying(playing: boolean): void;
  setLoop(loop: boolean): void;
  setLengthOverride(length: number | null): void;
  /** For a new project: stop, playhead to 0, automatic length. The loop setting is kept. */
  reset(): void;
}

export type PlaybackStore = StoreApi<PlaybackState>;

export const createPlaybackStore = (): PlaybackStore =>
  createStore<PlaybackState>()((set) => ({
    time: 0,
    playing: false,
    loop: true,
    lengthOverride: null,
    setTime: (time) => set({ time: Math.max(0, time) }),
    setPlaying: (playing) => set({ playing }),
    setLoop: (loop) => set({ loop }),
    setLengthOverride: (lengthOverride) => set({ lengthOverride }),
    reset: () => set({ time: 0, playing: false, lengthOverride: null }),
  }));
