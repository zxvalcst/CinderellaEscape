/**
 * Single source of truth for all storyboard panel timings (seconds).
 * Based on docs/storyboard_narrative.pdf (total duration: 100s / 1:40).
 *
 * Session 3 implements Panels 1–3 (0:00–0:27).
 * Panels 4–12 are declared here as placeholders so the full timeline
 * architecture and seek bar match the complete 1:40 sequence.
 */

export const TOTAL_DURATION = 102.2; // ~1:42.2 (Panels 1–10 active)
export const ACTIVE_DURATION = 102.2; // All 12/12 panels implemented!

export const PANELS = [
  {
    id: 1,
    title: 'Opening the palace',
    start: 0,
    end: 7,
    implemented: true,
    cutAtEnd: true, // clean cut to side tracking of forecourt run
    rubric: ['pitch', 'zoom in', 'ambient', 'environment'],
  },
  {
    id: 2,
    title: 'Cinderella flees the palace',
    start: 7,
    end: 20, // 13s (~3.17 m/s across forecourt, matching stairs pace ~3.28 m/s)
    implemented: true,
    cutAtEnd: false,
    rubric: ['pitch', 'cinematography', 'shadow'],
  },
  {
    id: 3,
    title: 'Stumble and lost slipper',
    start: 20,
    end: 29.2, // cuts mid-air at bounce1 peak (+0.21 m) BEFORE landing!
    implemented: true,
    cutAtEnd: true, // hard cut to Prince running in Panel 4 before slipper lands
    rubric: ['roll', 'yaw', 'shadow'],
  },
  {
    id: 4,
    title: 'The prince runs through the passage',
    start: 29.2,
    end: 35.2, // 6.0s: behind follow + right turn + front backward tracking with handheld shake
    implemented: true,
    cutAtEnd: true, // cut back to slipper finishing its tumble on Landing_2
    rubric: ['cinematography', 'diffuse', 'environment'],
  },
  {
    id: 5,
    title: 'Slipper settles & Prince arrives',
    start: 35.2,
    end: 46.0, // 6.0s slipper close-up + 2.0s running_to_turn + 2.8s Prince POV
    implemented: true,
    cutAtEnd: true, // cut to front view of Cinderella reaching for slipper
    rubric: ['zoom in and out', 'transparency', 'specular'],
  },
  {
    id: 6,
    title: 'Missed slipper & Prince descends',
    start: 46.0,
    end: 51.5, // 1.5s front trimmed edge_slip + 0.733s walking_turn_180 + 3.267s carriage-crown run
    implemented: true,
    cutAtEnd: false,
    rubric: ['yaw', 'cinematography'],
  },
  {
    id: 7,
    title: 'Boarding the carriage (collision)',
    start: 51.5,
    end: 61.5,
    implemented: true,
    cutAtEnd: false,
    rubric: ['collision', 'transparency (water)'],
  },
  {
    id: 8,
    title: 'The carriage leaves',
    start: 61.5,
    end: 71.5, // 10.0s: pull-away from window -> wide fountain circle -> gate exit
    implemented: true,
    cutAtEnd: false,
    rubric: ['yaw', 'zoom out', 'shadow'],
  },
  {
    id: 9,
    title: 'Orbit around the slipper',
    start: 71.5,
    end: 77.2, // 4.0s 360° orbit (3s slipper, 1s Prince boots) + 1.7s unhurried pick-up cut on hand contact
    implemented: true,
    cutAtEnd: true, // cut right as hand touches slipper -> reveal Prince rising with slipper in P10
    rubric: ['orbit', 'specular', 'transparency'],
  },
  {
    id: 10,
    title: 'The prince holds the slipper',
    start: 77.2,
    end: 85.2,
    implemented: true,
    cutAtEnd: false,
    rubric: ['zoom in', 'cinematography', 'diffuse'],
  },
  {
    id: 11,
    title: 'Mounted soldiers give chase',
    start: 85.2,
    end: 95.2,
    implemented: true,
    cutAtEnd: false,
    rubric: ['yaw', 'roll', 'shadow'],
  },
  {
    id: 12,
    title: 'Ending',
    start: 95.2,
    end: 102.2,
    implemented: true,
    cutAtEnd: false,
    rubric: ['pitch', 'zoom out', 'ambient', 'environment'],
  },
];

export function clampTime(t, maxTime = ACTIVE_DURATION) {
  return Math.max(0, Math.min(maxTime, Number.isFinite(t) ? t : 0));
}

export function getPanelAt(t) {
  const ct = clampTime(t, TOTAL_DURATION);
  for (let i = PANELS.length - 1; i >= 0; i--) {
    const p = PANELS[i];
    if (ct >= p.start) return p;
  }
  return PANELS[0];
}

export function getPanelById(id) {
  return PANELS.find((p) => p.id === id) ?? PANELS[0];
}

export function formatTime(sec) {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s - mins * 60;
  const whole = Math.floor(rem);
  const tenths = Math.floor((rem - whole) * 10);
  return `${mins}:${String(whole).padStart(2, '0')}.${tenths}`;
}
