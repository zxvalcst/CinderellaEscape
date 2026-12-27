export function clipNameFromUrl(url) {
  const filename = url.split('/').pop() ?? url;
  return filename.replace(/\.[^/.]+$/, '');
}

export const ASSET_MANIFEST = [
  // Environment
  {
    id: 'castle_courtyard',
    label: 'Castle Courtyard',
    category: 'Environment',
    format: 'glb',
    url: './models/environment/castle_courtyard.glb',
    notes: 'Round forecourt, arched colonnade, stairs, fountain, gate, straight path.',
  },
  {
    id: 'castle_passage',
    label: 'Castle Passage',
    category: 'Environment',
    format: 'glb',
    url: './models/environment/castle_passage.glb',
    notes: 'L-shaped hallway behind castle door for Prince run (Panel 4).',
  },

  // Props
  {
    id: 'carriage_door',
    label: 'Carriage (Door Anims)',
    category: 'Props',
    format: 'glb',
    url: './models/props/carriage/carriage_door.glb',
    notes: 'Has DoorsOpen, DoorsClose, DoorsOpenAndClose.',
    group: 'carriage',
  },
  {
    id: 'carriage_driving',
    label: 'Carriage (Driving Anim)',
    category: 'Props',
    format: 'glb',
    url: './models/props/carriage/carriage_driving.glb',
    notes: 'Has Drive animation (wheels).',
    group: 'carriage',
  },
  {
    id: 'gold_pumpkin',
    label: 'Carriage (Gold Pumpkin)',
    category: 'Props',
    format: 'glb',
    url: './models/props/carriage/gold_pumpkin.glb',
    notes: 'Gold pumpkin carriage variant with DoorsOpen / DoorsClose.',
    group: 'carriage',
  },
  {
    id: 'glass_slipper',
    label: 'Glass Slipper',
    category: 'Props',
    format: 'glb',
    url: './models/props/slippers/glass_slipper_enchantment.glb',
    notes: 'High-poly slipper prop; check size vs slipper.js default length=0.3.',
  },

  // Horses
  {
    id: 'horse_white',
    label: 'White Horse (v2)',
    category: 'Horses',
    format: 'glb',
    url: './models/horses/white/horse_white_v2.glb',
    notes: 'Carriage horse with Idle, Trot, Rear, Run_Gallop, Chewing.',
  },
  {
    id: 'soldier_horse',
    label: 'Soldier + Horse',
    category: 'Horses',
    format: 'glb',
    url: './models/horses/soldier/soldier_horse.glb',
    notes: 'Mounted guard (2 skins: soldier + horse).',
  },

  // Characters (Mixamo FBX)
  {
    id: 'cinderella',
    label: 'Cinderella',
    category: 'Characters',
    format: 'fbx',
    url: './models/characters/cinderella/model.fbx',
    animationUrls: [
      './models/characters/cinderella/anims/edge_slip.fbx',
      './models/characters/cinderella/anims/holding_idle.fbx',
      './models/characters/cinderella/anims/run_look_back.fbx',
      './models/characters/cinderella/anims/running_to_turn.fbx',
      './models/characters/cinderella/anims/sitting.fbx',
      './models/characters/cinderella/anims/slow_run.fbx',
      './models/characters/cinderella/anims/standing_to_crouch.fbx',
      './models/characters/cinderella/anims/walking_turn_180.fbx',
      './models/characters/cinderella/anims/walking_up_the_stairs.fbx',
    ],
    notes: 'Mixamo FBX model with 9 external FBX animation clips.',
  },
  {
    id: 'prince',
    label: 'Prince Charming',
    category: 'Characters',
    format: 'fbx',
    url: './models/characters/prince/model.fbx',
    animationUrls: [
      './models/characters/prince/anims/descending_stairs.fbx',
      './models/characters/prince/anims/goalkeeper_idle.fbx',
      './models/characters/prince/anims/kneel.fbx',
      './models/characters/prince/anims/picking_up.fbx',
      './models/characters/prince/anims/running_right_turn.fbx',
      './models/characters/prince/anims/standard_run.fbx',
      './models/characters/prince/anims/walk_to_stop.fbx',
    ],
    notes: 'Mixamo FBX model with 7 external FBX animation clips.',
  },
];

export const ASSET_MAP = new Map(ASSET_MANIFEST.map((a) => [a.id, a]));
