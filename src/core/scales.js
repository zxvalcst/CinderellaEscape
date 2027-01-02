/**
 * Single source of truth for world-space normalization (1 unit = 1 meter).
 *
 * Raw heights / lengths measured in Session 1 (docs/asset_report.md):
 *   - castle_courtyard.glb : already in meters (fountain Ø 13.8 m, stairs 9 m wide, rise 0→10.03 m)
 *   - castle_passage.glb   : raw 67.52 × 38.33 × 72.35 (TBD exact hallway scaling in Session 3)
 *   - horse_white_v2.glb   : 0.593 × 1.845 × 2.939 m  → scale 1.0
 *   - soldier_horse.glb    : 0.478 × 1.861 × 1.501 m  → scale 1.0
 *   - carriage_*.glb       : 0.588 × 0.918 × 0.981    → scale 3.5–4.0 (default 3.8: 2.23 × 3.49 × 3.73 m)
 *   - cinderella/model.fbx : 148.38 × 154.94 × 146.77 → 1.65 m tall (scale = 1.65 / 154.94 ≈ 0.010649)
 *   - prince/model.fbx     : 176.52 × 168.31 × 28.56  → 1.80 m tall (scale = 1.80 / 168.31 ≈ 0.010695)
 *   - glass_slipper*.glb   : 1.903 × 1.613 × 0.735    → 0.28 m long (scale = 0.28 / 1.903 ≈ 0.1471)
 */

export const RAW_METRICS = {
  cinderellaHeight: 154.94,
  princeHeight: 168.31,
  slipperLength: 1.903,
};

export const TARGET_METRICS = {
  cinderellaHeight: 1.65, // meters
  princeHeight: 1.8, // meters
  carriageScale: 3.8, // test range: 3.5 – 4.0
  slipperLength: 0.28, // meters (matches slipper.js ~0.25–0.30)
};

export const MODEL_SCALES = {
  castle_courtyard: 1.0,
  castle_passage: 1.0, // to be refined when assembling Panel 4 interior
  horse_white: 1.0,
  soldier_horse: 1.85, // matches white horse (~1.81 m ears, ~2.50 m rider head, ~3.68 m spear tip < 6.45 m gate)
  carriage_door: TARGET_METRICS.carriageScale,
  carriage_driving: TARGET_METRICS.carriageScale,
  gold_pumpkin: TARGET_METRICS.carriageScale,
  cinderella: TARGET_METRICS.cinderellaHeight / RAW_METRICS.cinderellaHeight,
  prince: TARGET_METRICS.princeHeight / RAW_METRICS.princeHeight,
  glass_slipper: TARGET_METRICS.slipperLength / RAW_METRICS.slipperLength,
};

export const MODEL_SCALE_NOTES = {
  castle_courtyard: 'Already ~1 m units (fountain Ø13.8 m, stairs 9 m wide)',
  castle_passage: 'Raw 67.5×38.3×72.4 (refine interior scale in Panel 4)',
  horse_white: 'Native meters (1.85 m tall)',
  soldier_horse: 'Scaled 1.85× to match white horses & rider height (~2.5 m)',
  carriage_door: 'Default 3.8× (test 3.5–4.0×)',
  carriage_driving: 'Default 3.8× (Drive clip merged onto carriage_door)',
  gold_pumpkin: 'Default 3.8× (left+right doors, no wheels)',
  cinderella: 'Normalized to 1.65 m tall',
  prince: 'Normalized to 1.80 m tall',
  glass_slipper: 'Normalized to 0.28 m long',
};

export function getModelScale(id) {
  return MODEL_SCALES[id] ?? 1.0;
}
