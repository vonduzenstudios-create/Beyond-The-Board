import {
  BoxGeometry,
  Group,
  InstancedBufferGeometry,
  InstancedMesh,
  Line,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  Scene,
  Sprite,
} from 'three';
import { expect, it } from 'vitest';
import { enabledSceneObjects } from '../src/perf/scene-objects';

it('samples the current camera layers, visibility ancestry and drawable kinds (#666)', () => {
  const root = new Scene();
  const geometry = new BoxGeometry();
  const group = new Group();
  const camera = new PerspectiveCamera();
  const mesh = new Mesh(geometry);
  const sprite = new Sprite();
  group.add(mesh, sprite);
  root.add(camera, group, new Line(geometry), new Points(geometry), new Group());
  const sample = () => enabledSceneObjects(root, camera.layers.mask);
  expect(sample()).toBe(4);
  group.visible = false;
  expect(sample()).toBe(2);
  group.visible = true;
  mesh.visible = false;
  expect(sample()).toBe(3);
  sprite.layers.set(1);
  expect(sample()).toBe(2);
  camera.layers.set(1);
  // A parent on another layer doesn't hide children on the camera's layer.
  expect(sample()).toBe(1);
  sprite.material.visible = false;
  expect(sample()).toBe(0);
  sprite.material.visible = true;
  root.remove(group);
  expect(sample()).toBe(0);
});

it('counts a grouped mesh once and ignores hidden and out-of-range material groups (#666)', () => {
  const geometry = new BoxGeometry();
  const first = new MeshBasicMaterial();
  const second = new MeshBasicMaterial();
  const mesh = new Mesh(geometry, [first, second]);
  expect(enabledSceneObjects(mesh, 1)).toBe(1);
  first.visible = false;
  geometry.setDrawRange(0, 6);
  expect(enabledSceneObjects(mesh, 1)).toBe(0);
  geometry.setDrawRange(6, 6);
  expect(enabledSceneObjects(mesh, 1)).toBe(1);
  second.visible = false;
  expect(enabledSceneObjects(mesh, 1)).toBe(0);
});

it('counts a batch once and skips empty geometry, ranges and instance sets (#666)', () => {
  const root = new Group();
  const geometry = new BoxGeometry();
  const instances = new InstancedMesh(geometry, new MeshBasicMaterial(), 20);
  const buffer = new InstancedBufferGeometry();
  buffer.setAttribute('position', geometry.getAttribute('position'));
  buffer.instanceCount = 0;
  root.add(instances, new Mesh(), new Mesh(buffer));
  expect(enabledSceneObjects(root, 1)).toBe(1);
  instances.count = 0;
  expect(enabledSceneObjects(root, 1)).toBe(0);
  buffer.instanceCount = 2;
  expect(enabledSceneObjects(root, 1)).toBe(1);
  buffer.setDrawRange(0, 0);
  expect(enabledSceneObjects(root, 1)).toBe(0);
});
