import { describe, expect, it } from "vitest";
import { createPlaybackStore } from "@/store/playback-store";
import { createAnimationClock, type ClockAnimation } from "./animation-clock";

/** A stand-in for a browser Animation that records what the clock did. */
class FakeAnimation implements ClockAnimation {
  private time: number | null = 0;
  state: "running" | "paused" = "running";
  calls: string[] = [];
  get currentTime(): number | null {
    return this.time;
  }
  set currentTime(time: CSSNumberish | null) {
    this.time = time as number | null;
    this.calls.push("seek");
  }
  play() {
    this.state = "running";
    this.calls.push("play");
  }
  pause() {
    this.state = "paused";
    this.calls.push("pause");
  }
}

function setup({ length = 1000, animations = 2 } = {}) {
  const playback = createPlaybackStore();
  const anims = Array.from({ length: animations }, () => new FakeAnimation());
  let now = 0;
  let frames: (() => void)[] = [];
  const env = {
    getAnimations: () => anims,
    now: () => now,
    requestFrame: (cb: () => void) => frames.push(cb),
    cancelFrame: () => {
      frames = [];
    },
    length: () => length,
  };
  const clock = createAnimationClock(playback, env);
  /** Let `ms` pass and run the pending frame. */
  const advance = (ms: number) => {
    now += ms;
    const pending = frames;
    frames = [];
    pending.forEach((cb) => cb());
  };
  return { playback, anims, clock, advance, frames: () => frames.length };
}

describe("animation clock", () => {
  it("scrubbing pauses every animation and sets its currentTime", () => {
    const { playback, anims } = setup();
    playback.getState().setTime(420);
    for (const a of anims) {
      expect(a.state).toBe("paused");
      expect(a.currentTime).toBe(420);
    }
  });

  it("play resumes them from the playhead, and the playhead follows the wall clock", () => {
    const { playback, anims, advance } = setup();
    playback.getState().setTime(200);
    playback.getState().setPlaying(true);
    for (const a of anims) {
      expect(a.state).toBe("running");
      expect(a.currentTime).toBe(200);
      // play() before the seek, so a finished animation isn't rewound.
      expect(a.calls.slice(-2)).toEqual(["play", "seek"]);
    }
    advance(100);
    expect(playback.getState().time).toBe(300);
    // Its own updates aren't seeks: the animations keep running untouched.
    expect(anims[0].currentTime).toBe(200);
    advance(50);
    expect(playback.getState().time).toBe(350);
  });

  it("pause stops the frame loop and holds the frame", () => {
    const { playback, anims, advance, frames } = setup();
    playback.getState().setPlaying(true);
    advance(100);
    playback.getState().setPlaying(false);
    expect(frames()).toBe(0);
    expect(anims[0].state).toBe("paused");
    expect(anims[0].currentTime).toBe(100);
  });

  it("loops back to 0 at the end, or stops there", () => {
    const looping = setup({ length: 500 });
    looping.playback.getState().setPlaying(true);
    looping.advance(600);
    expect(looping.playback.getState().time).toBe(0);
    expect(looping.anims[0].currentTime).toBe(0);
    expect(looping.playback.getState().playing).toBe(true);
    looping.advance(100);
    expect(looping.playback.getState().time).toBe(100);

    const once = setup({ length: 500 });
    once.playback.getState().setLoop(false);
    once.playback.getState().setPlaying(true);
    once.advance(600);
    expect(once.playback.getState()).toMatchObject({ time: 500, playing: false });
    expect(once.anims[0]).toMatchObject({ state: "paused", currentTime: 500 });
    expect(once.frames()).toBe(0);
  });

  it("playing from the end starts again from 0", () => {
    const { playback, anims } = setup({ length: 500 });
    playback.getState().setTime(500);
    playback.getState().setPlaying(true);
    expect(playback.getState().time).toBe(0);
    expect(anims[0].currentTime).toBe(0);
  });

  it("re-syncs after the CSS changes, without jumping", () => {
    const { playback, anims, clock, advance } = setup();
    playback.getState().setPlaying(true);
    advance(300);
    // The browser restarted its animations from 0.
    for (const a of anims) a.currentTime = 0;
    clock.resync();
    for (const a of anims) expect(a.currentTime).toBe(300);
    advance(50);
    expect(playback.getState().time).toBe(350);
  });

  it("a seek while playing moves the animations and keeps playing from there", () => {
    const { playback, anims, advance } = setup();
    playback.getState().setPlaying(true);
    advance(100);
    playback.getState().setTime(700);
    expect(anims[0]).toMatchObject({ state: "running", currentTime: 700 });
    advance(10);
    expect(playback.getState().time).toBe(710);
  });

  it("going back to 0 while playing restarts the animations from 0", () => {
    const { playback, anims, advance } = setup();
    playback.getState().setPlaying(true);
    advance(600);
    playback.getState().setTime(0);
    expect(anims[0]).toMatchObject({ state: "running", currentTime: 0 });
    advance(20);
    // The playhead carries on from 0, not from where it was.
    expect(playback.getState()).toMatchObject({ playing: true, time: 20 });
  });

  it("stop() detaches from the store", () => {
    const { playback, anims, clock, frames } = setup();
    playback.getState().setPlaying(true);
    clock.stop();
    expect(frames()).toBe(0);
    playback.getState().setTime(900);
    expect(anims[0].currentTime).toBe(0);
  });

  it("a scrub to the time the clock itself last set still moves the animations", () => {
    const { playback, anims, advance } = setup({ length: 500 });
    playback.getState().setLoop(false);
    playback.getState().setPlaying(true);
    advance(600); // stops at the end: the clock set time 500
    playback.getState().setTime(0);
    expect(anims[0].currentTime).toBe(0);
    playback.getState().setTime(500);
    expect(anims[0]).toMatchObject({ state: "paused", currentTime: 500 });
  });
});
