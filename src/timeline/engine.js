import { ACTIVE_DURATION, TOTAL_DURATION, clampTime, getPanelAt, getPanelById } from './panels.js';

/**
 * Pure timeline playback clock & evaluator dispatcher.
 * Everything in the scene (camera, actors, animations, slipper, doors, lights)
 * is evaluated purely as a function of `time` so seeking forward/backward works identically.
 */
export class TimelineEngine {
  constructor({ maxPlayTime = ACTIVE_DURATION, totalDuration = TOTAL_DURATION } = {}) {
    this.time = 0;
    this.maxPlayTime = maxPlayTime;
    this.totalDuration = totalDuration;
    this.playing = false;
    this.speed = 1;
    this.freeCamera = false;
    this._evaluators = [];
    this._listeners = new Set();
  }

  addEvaluator(fn) {
    this._evaluators.push(fn);
    return () => {
      const idx = this._evaluators.indexOf(fn);
      if (idx >= 0) this._evaluators.splice(idx, 1);
    };
  }

  onChange(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  _emit() {
    const state = this.getState();
    for (const fn of this._listeners) fn(state);
  }

  getState() {
    return {
      time: this.time,
      playing: this.playing,
      speed: this.speed,
      freeCamera: this.freeCamera,
      panel: getPanelAt(this.time),
      maxPlayTime: this.maxPlayTime,
      totalDuration: this.totalDuration,
    };
  }

  /**
   * Evaluate all registered subsystems strictly from the given timeline time.
   */
  evaluate(t = this.time) {
    const panel = getPanelAt(t);
    const localTime = Math.max(0, t - panel.start);
    const duration = Math.max(1e-5, panel.end - panel.start);
    const u = Math.max(0, Math.min(1, localTime / duration));
    const ctx = {
      time: t,
      panel,
      localTime,
      duration,
      u,
      freeCamera: this.freeCamera,
    };
    for (const fn of this._evaluators) {
      fn(ctx);
    }
    return ctx;
  }

  seek(t) {
    this.time = clampTime(t, this.maxPlayTime);
    this.evaluate(this.time);
    this._emit();
  }

  start() {
    this.freeCamera = false;
    if (this.time >= this.maxPlayTime - 1e-3) {
      this.time = 0;
    }
    this.playing = true;
    this.evaluate(this.time);
    this._emit();
  }

  play() {
    if (this.time >= this.maxPlayTime - 1e-3) {
      this.time = 0;
    }
    this.playing = true;
    this._emit();
  }

  pause() {
    this.playing = false;
    this._emit();
  }

  togglePlay() {
    if (this.playing) this.pause();
    else this.play();
  }

  setSpeed(speed) {
    this.speed = Math.max(0.25, Math.min(8, Number(speed) || 1));
    this._emit();
  }

  setFreeCamera(enabled) {
    this.freeCamera = Boolean(enabled);
    this.evaluate(this.time);
    this._emit();
  }

  jumpToPanel(panelId) {
    const panel = getPanelById(panelId);
    const target = Math.min(panel.start, this.maxPlayTime);
    this.seek(target);
  }

  /**
   * Advances timeline time by deltaSec * speed while playing,
   * then evaluates all subsystems deterministically at the new time.
   */
  tick(deltaSec) {
    if (this.playing) {
      const next = this.time + deltaSec * this.speed;
      if (next >= this.maxPlayTime) {
        this.time = this.maxPlayTime;
        this.playing = false;
      } else {
        this.time = next;
      }
      this._emit();
    }
    return this.evaluate(this.time);
  }
}
