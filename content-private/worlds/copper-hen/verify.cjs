const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const dir = path.join(__dirname, 'pack');
const manifest = require('./pack/world.json');
const delivery = require('./pack/delivery.json');
const below = manifest.scenes.find((s) => s.id === 'below');
const names = new Set();
for (const part of delivery) {
  const data = fs.readFileSync(path.join(dir, part.file));
  const len = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + len));
  assert.deepEqual(
    json.nodes.map((n) => n.name),
    part.nodes,
  );
  for (const node of json.nodes) {
    const name = node.name;
    names.add(name);
    if (part.scene !== 'below') continue;
    assert.deepEqual(part.regions, [below.revealedWith[name]]);
    const position = json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
    const offset =
      28 +
      len +
      (json.bufferViews[position.bufferView].byteOffset ?? 0) +
      (position.byteOffset ?? 0);
    const vertices = new Float32Array(data.buffer, data.byteOffset + offset, position.count * 3);
    if (name === 'X floor') {
      const covered = new Set();
      for (let i = 0; i < vertices.length; i += 9) {
        const cell = (axis, origin) =>
          Math.floor(
            (vertices[i + axis] + vertices[i + axis + 3] + vertices[i + axis + 6]) / (3 * 1.524) +
              origin,
          );
        covered.add([cell(0, 10.5), cell(2, 17.5)].join(','));
      }
      for (let row = 2; row <= 20; row++) assert(covered.has('4,' + row));
      for (let col = 4; col <= 8; col++) assert(covered.has(col + ',2'));
      assert.equal(covered.size, 23);
    }
    if (/^J (shell|rim|upper)$/.test(name))
      for (let i = 0; i < vertices.length; i += 9) {
        const xs = [0, 3, 6].map((j) => vertices[i + j]);
        const zs = [2, 5, 8].map((j) => vertices[i + j]);
        assert(!(Math.min(...xs) < -2.1 && Math.max(...zs) > -23.5 && Math.min(...zs) < -22.2));
      }
  }
}
for (const layer of ['floor', 'shell', 'rim', 'upper', 'ceiling']) {
  const id = 'X ' + layer;
  assert(names.has(id));
  assert.equal(below.revealedWith[id], 'culvert');
  for (const known of [false, true, false, true])
    for (const walking of [true, false]) {
      const delivered = delivery.some(
        (part) => part.nodes.includes(id) && part.regions.every((r) => known && r === 'culvert'),
      );
      const visible = delivered && !(walking ? below.walkHidden : below.tableHidden).includes(id);
      assert.equal(
        visible,
        known && (walking ? layer !== 'rim' : !['upper', 'ceiling'].includes(layer)),
      );
    }
}
for (const suffix of ['rim', 'upper']) {
  assert(!names.has('F leaf ' + suffix));
  assert(names.has('F north leaf ' + suffix));
}
console.log('Checked geometry, cutaways, opening and delivery groups');

const slab = manifest.objects['yard-slab'];
assert.deepEqual(slab.nodes, ['Drain']);
assert.deepEqual(slab.pivot, [-4.563, 0, -17.813]);
assert.equal(slab.axis, 'y');
assert.equal(slab.openAngle, -1.55);
const movable = delivery.find((p) => p.nodes.includes('Drain'));
assert.deepEqual(movable.nodes, ['Drain']);
assert.deepEqual(movable.regions, ['rear-yard']);
assert.deepEqual(manifest.objects['yard-drain'].nodes, ['DrainStone']);
