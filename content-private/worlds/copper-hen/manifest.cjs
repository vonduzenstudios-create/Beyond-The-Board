// Writes world.json for the Copper Hen pack. Run after export.cjs:
//   node worlds/copper-hen/manifest.cjs [pack dir]
// Registration (module grid -> map frame, meters, 5 ft = 1.524 m): the inn's common room is
// centred on cell column 7 and row 26 of the module, and the cask cellar on column 10.5, row
// 17.5. Checked against the readiness sheet's door cells (front door 7/28, hatch 10/22, cellar
// doors 19/13, 19/10, 22/17, 30/13, 30/11).
'use strict';
const fs = require('node:fs');
const path = require('node:path');

const dir = process.argv[2] ?? path.join(__dirname, 'pack');
const nodeNames = (file) => {
  const glb = fs.readFileSync(path.join(dir, file));
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)));
  return json.nodes.map((node) => node.name);
};
const CELL = 1.524;
const belowRegion = {
  A: 'cask-cellar',
  B: 'receiving-hall',
  C: 'rat-gap',
  D: 'counting-room',
  E: 'north-passage',
  F: 'workshop',
  G: 'east-passage',
  H: 'strongroom',
  I: 'strongroom-passage',
  J: 'treasurers-passage',
  X: 'culvert',
};
const below = nodeNames('below.glb');
const revealedWith = {};
for (const name of below) {
  const region = belowRegion[name[0]];
  if (region && name[1] === ' ') revealedWith[name] = region;
}

// Hearth 11, in the same local metres as bakeBelow. Keep moving creatures,
// swinging doors and the centre stair run out of the static furniture.
const cellarFixtures = [];
function furniture(room, originX, originZ, pieces) {
  const round = (v) => Math.round(v * 10000) / 10000;
  for (const [x, z, w, h, radius = 0.025] of pieces) {
    cellarFixtures.push({
      region: belowRegion[room],
      center: [round(originX + x), round(originZ + z)],
      halfSize: [w, h],
      radius,
    });
  }
}
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    furniture('A', 0, 0, [[sx * 3.786, sz * 3.713, 1.36, 1.34, 0.05]]);
    if (sx !== 1 || sz !== 1) furniture('A', 0, 0, [[sx * 4.59, sz * 1.86, 0, 0, 0.4]]);
  }
}
furniture('A', 0, 0, [
  [4.425, -1.435, 0.6, 0.38],
  [-2.15, -3.978, 0.32, 0.63],
  [2.17, 3.794, 0.33, 0.34],
  [-4.77, 0, 0, 0, 0.29],
]);
furniture('B', 13.716, 0, [
  [-3.505, -4.416, 1.35, 0.526],
  [3.392, 2.99, 1.49, 0.35],
  [-3.698, 2.957, 0.62, 0.61],
  [-2.574, 4.12, 0.62, 0.6],
  [-4.42, -3.298, 0, 0, 0.19],
]);
furniture('D', 13.716, -14.478, [
  [-3.024, -2.28, 1.36, 0.39],
  [4.5, -1.55, 0.47, 2.52],
  [-3.054, 3.43, 0.8, 0.52],
]);
furniture('F', 30.48, 0, [
  [-4.55, -4.16, 1.79, 0.69],
  [4.82, 4.01, 1.54, 0.8],
  [3.048, -4.86, 0.74, 0.29],
  [5.32, -2.46, 0.35, 0.5, 0.39],
  [6.02, -3.02, 0.24, 0.36, 0.37],
]);
furniture('H', 30.48, -13.716, [
  [-4.487, -4.587, 1.843, 0.401],
  [-6.133, 2.422, 0.39, 1.842],
  [5.269, -3.341, 0.755, 1.369],
  [3.008, 3.245, 1.094, 0.55],
]);

const manifest = {
  version: 1,
  locationId: 'copper-hen',
  hall: {
    file: 'hall.glb',
    hiddenNodes: ['Felt', 'Dice', 'Well'],
    overlayNodes: [],
    gameMaster: { node: 'GM', stands: ['aldric'], seat: [0, 0, -2.25] },
    portal: { center: [0, 0.8, 0], apothem: 1.176, depth: 0.42 },
    arrival: { eye: [0.6, 1.62, 6.2], target: [0, 1.15, -1.8] },
    seat: { eye: [0, 1.66, 2.15], target: [0, 0.96, 0] },
  },
  scenes: [
    {
      id: 'surface',
      file: 'surface.glb',
      sky: '#9fc4de',
      offset: [7 * CELL, 10.68 + 26 * CELL],
      regions: ['common-room', 'street', 'rear-yard', 'cellar-stairs', 'yard-descent'],
      // Hearth 11 surface study, relative to the centre of the inn. The second table
      // straddles a grid edge. Keep its aisle open and the stools at the ends round.
      walkFixtures: [
        ...[-2.518, -0.498].flatMap((x) => [
          [x, -0.731, 0.59, 1.66, 0.016],
          [x, -2.966, 0, 0, 0.334],
          [x, 1.504, 0, 0, 0.345],
        ]),
        [3.167, -0.21, 0.556, 2.821, 0.035],
        [-5.363, -0.762, 0.809, 1.083, 0.035],
        // The timber on the south wall projects into the room at eye height.
        [-1.83, 4.264, 0.57, 0.08, 0.008],
      ].map(([x, z, w, h, radius]) => ({
        region: 'common-room',
        center: [x, z - 10.68],
        halfSize: [w, h],
        radius,
      })),
      revealedWith: {},
      tableHidden: [],
      hiddenWhileIn: { Roof: ['common-room', 'cellar-stairs'] },
    },
    {
      id: 'below',
      file: 'below.glb',
      sky: '#0a0806',
      span: 24,
      offset: [10.5 * CELL, 17.5 * CELL],
      regions: Object.values(belowRegion).concat([
        'counting-room-spur',
        'strongroom-spur',
        'cellar-ascent',
        'yard-ascent',
      ]),
      walkFixtures: cellarFixtures,
      revealedWith,
      // As in the study's cutaway: no ceilings or upper walls at the table, rims only there.
      tableHidden: below.filter(
        (name) => / ceiling$/.test(name) || / upper$/.test(name) || name === 'D letters',
      ),
      walkHidden: below.filter((name) => / rim$/.test(name)),
      hiddenWhileIn: {},
    },
  ],
  objects: {
    'yard-slab': {
      scene: 'surface',
      nodes: ['Drain'],
      axis: 'y',
      pivot: [-4.563, 0, -17.813],
      openAngle: -1.55,
    },
    'yard-drain': {
      scene: 'surface',
      nodes: ['DrainStone'],
      axis: 'x',
      pivot: [0, 0, 0],
      openAngle: 0,
    },
    'front-door': {
      scene: 'surface',
      nodes: ['Door'],
      pivot: [-0.72, 0, -6.1],
      axis: 'y',
      openAngle: 1.6,
    },
    'west-window': {
      scene: 'surface',
      nodes: ['Window0'],
      pivot: [-4.46, 0, -6.11],
      axis: 'y',
      openAngle: -1.3,
    },
    'east-window': {
      scene: 'surface',
      nodes: ['Window1'],
      pivot: [4.46, 0, -6.11],
      axis: 'y',
      openAngle: 1.3,
    },
    'cellar-hatch': {
      scene: 'surface',
      nodes: ['Hatch'],
      pivot: [0, 0.15, -15.1],
      axis: 'x',
      openAngle: -1.7,
    },
    'receiving-hall-north-door': {
      scene: 'below',
      nodes: ['B leaf rim', 'B leaf upper'],
      pivot: [13.05, 0, -5.43],
      axis: 'y',
      openAngle: -1.5,
    },
    'counting-room-door': {
      scene: 'below',
      nodes: ['D leaf rim', 'D leaf upper'],
      pivot: [13.05, 0, -9.76],
      axis: 'y',
      openAngle: 1.5,
    },
    'receiving-hall-east-door': {
      scene: 'below',
      nodes: ['B east leaf rim', 'B east leaf upper'],
      pivot: [19.15, 0, -0.67],
      axis: 'y',
      openAngle: -1.5,
    },
    'workshop-north-door': {
      scene: 'below',
      nodes: ['F north leaf rim', 'F north leaf upper'],
      pivot: [29.81, 0, -5.43],
      axis: 'y',
      openAngle: -1.5,
    },
    'strongroom-door': {
      scene: 'below',
      nodes: ['H leaf rim', 'H leaf upper'],
      pivot: [29.81, 0, -8.24],
      axis: 'y',
      openAngle: 1.5,
    },
    'counting-room-panel': {
      scene: 'below',
      nodes: ['D panel base', 'D panel rim', 'D panel upper'],
      pivot: [12.96, 0, -19.15],
      axis: 'y',
      openAngle: -1.4,
    },
    'strongroom-panel': {
      scene: 'below',
      nodes: ['H panel base', 'H panel rim', 'H panel upper'],
      pivot: [29.73, 0, -19.15],
      axis: 'y',
      openAngle: -1.4,
    },
  },
  eyeHeight: 1.6,
};
for (const [id, object] of Object.entries(manifest.objects)) {
  const names = object.scene === 'below' ? below : nodeNames('surface.glb');
  for (const node of object.nodes)
    if (!names.includes(node)) throw Error(`${id}: no node "${node}"`);
}
fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('world.json written:', Object.keys(revealedWith).length, 'revealed nodes');
