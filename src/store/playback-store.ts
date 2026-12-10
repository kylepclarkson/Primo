import { createStore, type StoreApi } from "zustand/vanilla";

/**
 * Playback state, kept apart from the other stores so the playhead can update
 * every frame without re-rendering the panels. A stub until M7 adds the
 * timeline and the animation clock.
 */
export interface PlaybackState {
  /** Playhead, in milliseconds. */
  time: number;
  playing: boolean;
  loop: boolean;
  setTime(time: number): void;
  setPlaying(playing: boolean): void;
  setLoop(loop: boolean): void;
}

export type PlaybackStore = StoreApi<PlaybackState>;

export const createPlaybackStore = (): PlaybackStore =>
  createStore<PlaybackState>()((set) => ({
    time: 0,
    playing: false,
    loop: true,
    setTime: (time) => set({ time: Math.max(0, time) }),
    setPlaying: (playing) => set({ playing }),
    setLoop: (loop) => set({ loop }),
  }));
