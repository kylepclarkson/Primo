import type { PlaybackStore } from "@/store/playback-store";

/** The parts of a Web Animations `Animation` the clock uses. */
export interface ClockAnimation {
  currentTime: CSSNumberish | null;
  play(): void;
  pause(): void;
}

/** Everything the clock needs from the browser. Tests pass fakes. */
export interface ClockEnv {
  /** The canvas's running CSS animations (none in edit mode). */
  getAnimations(): readonly ClockAnimation[];
  now(): number;
  requestFrame(callback: () => void): number;
  cancelFrame(handle: number): void;
  /** The timeline length, in ms. */
  length(): number;
}

export interface AnimationClock {
  /**
   * Put every animation at the stored playhead, playing or paused. Call it
   * after the CSS changes (the browser then restarts its animations) and
   * when preview mode starts.
   */
  resync(): void;
  stop(): void;
}

/**
 * Drives the canvas's real CSS animations from the playback store, using the
 * Web Animations API.
 * - Paused (scrubbing): every animation is paused and its `currentTime` set
 *   to the playhead. This is exact, including delay, iterations, direction
 *   and fill mode, because the browser computes the frame.
 * - Playing: the animations run on their own; each frame moves the playhead
 *   by the time that passed. At the end of the timeline it loops back to 0,
 *   or stops at the end.
 */
export function createAnimationClock(playback: PlaybackStore, env: ClockEnv): AnimationClock {
  let frame: number | null = null;
  /** Wall-clock time and playhead when playing last (re)started. */
  let anchor = { now: 0, time: 0 };
  /** True only while the clock itself is moving the playhead, so its own updates aren't taken for seeks. */
  let settingTime = false;

  const seekAll = (time: number, playing: boolean) => {
    for (const animation of env.getAnimations()) {
      if (playing) {
        // play() first: on a finished animation it would rewind to 0 after the seek.
        animation.play();
        animation.currentTime = time;
      } else {
        animation.pause();
        animation.currentTime = time;
      }
    }
  };

  const setTime = (time: number) => {
    settingTime = true;
    try {
      playback.getState().setTime(time);
    } finally {
      settingTime = false;
    }
  };

  const tick = () => {
    frame = null;
    const state = playback.getState();
    if (!state.playing) return;
    const length = env.length();
    const time = anchor.time + (env.now() - anchor.now);
    if (time >= length) {
      if (state.loop) {
        setTime(0);
        anchor = { now: env.now(), time: 0 };
        seekAll(0, true);
      } else {
        setTime(length);
        playback.getState().setPlaying(false);
        return;
      }
    } else {
      setTime(time);
    }
    frame = env.requestFrame(tick);
  };

  const resync = () => {
    const { time, playing } = playback.getState();
    anchor = { now: env.now(), time };
    seekAll(time, playing);
    if (playing && frame === null) frame = env.requestFrame(tick);
    if (!playing && frame !== null) {
      env.cancelFrame(frame);
      frame = null;
    }
  };

  const unsubscribe = playback.subscribe((state, previous) => {
    if (state.playing !== previous.playing) {
      // Starting at the very end replays from the start.
      if (state.playing && state.time >= env.length()) setTime(0);
      resync();
    } else if (state.time !== previous.time && !settingTime) {
      // Someone else moved the playhead (a scrub, or a seek while playing).
      resync();
    }
  });

  return {
    resync,
    stop() {
      unsubscribe();
      if (frame !== null) env.cancelFrame(frame);
      frame = null;
    },
  };
}
