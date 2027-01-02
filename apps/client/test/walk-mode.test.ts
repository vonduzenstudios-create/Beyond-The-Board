import { Walker } from '../src/walk/walker';
import { walkPosition } from '../src/walk/walk-position';
import { FigureSchema, METERS_PER_CELL, METERS_PER_UNIT } from '@btb/core';
import type { MapView } from '@btb/spatial';
import finn from '../../../content/creatures/demo-rogue-3.json';
import nora from '../../../content/creatures/demo-fighter-3.json';
import { BoardInteraction } from '../src/interaction/board-interaction';
import { boardRiskHint, routePrice } from '../src/interaction/movement-preview';
import { Ray, Vector3 } from 'three';
import { WorldRequest } from '../src/app/world-request';
import { loadContent } from '@btb/content';
import { roomsRawContent } from '@btb/content/testing';
import {
  createGameSession,
  createSaveFile,
  restoreSession,
  createInitialState,
  createWorld,
  playerIssuer,
  type GameSession,
} from '@btb/session';

import { createCombatModel, createUiState } from '@btb/ui';
import { decodeClientMessage, PROTOCOL_VERSION, type Command } from '@btb/protocol';
import { BoardView, createSharedMaterials, type TabletopScene } from '@btb/rendering';
import { Group, PerspectiveCamera, Scene } from 'three';
import { afterEach, it, expect, vi } from 'vitest';
import { GameClient, type ViewUpdate } from '../src/net/game-client';
import { syncSceneWithView } from '../src/app/scene-sync';
import {
  facingDoor,
  WalkMode,
  walkBearing,
  rememberWalkingSpeed,
  rememberSnapTurn,
  rememberLookMode,
  rememberFieldOfView,
  rememberEyeLevel,
  rememberPointerLook,
} from '../src/walk/walk-mode';
it('chooses only nearby doors ahead of the eye', () => {
  const door = {
    id: 'gate',
    name: 'Gate',
    description: '',
    kind: 'door',
    state: 'closed',
    cells: [
      { col: 0, row: 0 },
      { col: 0, row: 1 },
    ],
  } as const;
  const objects = [{ ...door, cells: [...door.cells] }];
  expect(facingDoor(objects, { x: 0.76, z: 3, yaw: 0 })?.id).toBe('gate');
  expect(facingDoor(objects, { x: 0.76, z: 3, yaw: Math.PI })).toBeUndefined();
  expect(facingDoor(objects, { x: 0.76, z: 12, yaw: 0 })).toBeUndefined();
});
afterEach(() => vi.unstubAllGlobals());
function table(combat = false, requestPointerLock?: () => Promise<void>, takeStep = true) {
  const result = loadContent(roomsRawContent());
  if (!result.ok) throw new Error(result.problems.map((p) => p.message).join('\n'));
  const world = createWorld(result.bundle, 'test-rooms');
  const session: GameSession = createGameSession(
    world,
    createInitialState(world, {
      sessionId: 'climb',
      seed: 1,
      players: [{ playerId: 'p1', displayName: 'P', isHost: true, characterIds: ['hero-1'] }],
    }),
    [],
  );
  const gm = [...result.bundle.gameMasters.values()][0]!;
  session.submit(
    playerIssuer('p1'),
    { id: 'gm', type: 'SelectGameMaster', payload: { gameMasterId: gm.id } },
    0,
  );
  const ui = createUiState();
  ui.view.value = session.projectFor('p1');

  if (combat)
    ui.view.value = {
      ...ui.view.value,
      encounter: {
        encounterId: 'fight',
        name: 'fight',
        round: 1,
        combatants: [],
        attacks: [],
        roll: null,
        turn: {
          turnId: 10,
          creatureId: 'hero-1',
          actionUsed: false,
          yours: true,
          movementLeftFeet: 30,
        },
      },
    };
  const sent: Command[] = [];
  let receive: (raw: string) => void = () => {};
  const client = new GameClient(
    {
      send(raw) {
        const decoded = decodeClientMessage(raw);
        if (!decoded.success || decoded.data.type !== 'command')
          throw new Error('Expected valid player command');
        sent.push(decoded.data.command);
      },
      onMessage(fn) {
        receive = fn;
      },
      close() {},
    },
    ui,
  );
  const target = Object.assign(new EventTarget(), {
    focus: vi.fn(),
    setPointerCapture: vi.fn(),
    requestPointerLock,
  });
  const cancelPress = vi.fn();
  vi.stubGlobal('window', target);
  let hint!: HTMLDivElement;
  vi.stubGlobal('document', {
    addEventListener: vi.fn(),
    createElement: () => ({ style: {} }),
    body: {
      append: (first: HTMLDivElement) => {
        hint = first;
      },
    },
  });
  const setCreatureHidden = vi.fn();
  const scene = {
    scene: new Scene(),
    camera: new PerspectiveCamera(),
    worldPresentation: { manifest: { eyeHeight: 1.6 }, sync: vi.fn(), setWalking: vi.fn() },
    board: {
      mapFrame: new Group(),
      setCreatureHidden,
      creatureFramePosition: () => undefined,
    },
  } as unknown as TabletopScene;
  let ready = false;
  const aim = vi.fn();
  const useDoor = vi.fn(),
    talk = vi.fn(),
    canTalk = vi.fn((_id: string) => true);
  const walk = new WalkMode({
    aim,
    useDoor,
    talk,
    canTalk,
    ui,
    client,
    scene,
    canvas: target as unknown as HTMLCanvasElement,
    onModeChange: vi.fn(),
    cancelPress,
    cameraReady: () => ready,
  });
  walk.enter();
  expect(walk.active).toBe(false);
  ready = true;
  ui.arriving.value = true;
  walk.enter();
  expect(walk.active).toBe(false);
  ui.arriving.value = false;
  walk.enter();
  expect(walk.active).toBe(true);
  const hold = (repeat = false) =>
    target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'd', repeat }));
  const frames = (count: number) => {
    for (let i = 0; i < count; i++) walk.update(0.05);
  };
  frames(1);
  const start = scene.camera.position.x;
  if (takeStep) {
    hold();
    frames(14);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject(
      combat
        ? {
            type: 'MoveCharacter',
            payload: { immediateOnly: true, destination: { col: 2, row: 2 } },
          }
        : {
            type: 'StepCharacter',
            payload: {
              locationId: ui.view.value.location.id,
              from: { x: 900, z: 1500 },
              destination: { x: 1237, z: 1500, heading: 0 },
            },
          },
    );
  }
  return {
    hint,
    client,
    content: result.bundle,
    useDoor,
    talk,
    canTalk,
    aim,
    target,
    cancelPress,
    session,
    receive,
    walk,
    ui,
    sent,
    frames,
    start,
    scene,
    setCreatureHidden,
    hold,
    reply: (outcome: string) =>
      receive(JSON.stringify({ type: 'command-result', commandId: sent[0]!.id, outcome })),
  };
}
it('places the walking camera with one fresh world transform per update (#647)', () => {
  const t = table(false, undefined, false);
  const { camera, board } = t.scene;
  const frame = board.mapFrame;
  t.walk.exit();
  camera.position.set(-1, 3, 6);
  camera.rotation.set(-0.3, 0.2, 0);
  camera.near = 0.012;
  camera.far = 75;
  camera.fov = 54;
  camera.updateProjectionMatrix();
  const tabletop = camera.clone();
  t.walk.enter();
  t.frames(1);
  const local = camera.position.clone(),
    initial = camera.quaternion.clone();
  const parent = new Group();
  parent.add(frame);
  frame.position.set(1, 0, -2);
  frame.rotation.y = Math.PI / 4;
  const refresh = vi.spyOn(frame, 'updateWorldMatrix');
  for (const scale of [2, 0.35, 1]) {
    parent.scale.setScalar(scale);
    parent.rotation.set(0.15, scale, 0);
    parent.position.set(-3, 2, scale + 1);
    refresh.mockClear();
    t.frames(1);
    expect(refresh).toHaveBeenCalledTimes(1);
    const expected = local.clone().applyMatrix4(frame.matrix).applyMatrix4(parent.matrix);
    expect(camera.position.distanceTo(expected)).toBeLessThan(1e-6);
    const turn = parent.quaternion.clone().multiply(frame.quaternion).multiply(initial);
    expect(camera.quaternion.angleTo(turn)).toBeLessThan(1e-6);
    expect(camera.near).toBeCloseTo(0.05 * scale);
    expect(camera.far).toBeCloseTo(400 * scale);
  }
  expect(t.sent).toEqual([]);
  t.walk.exit();
  expect(camera.position.toArray()).toEqual(tabletop.position.toArray());
  expect(camera.quaternion.toArray()).toEqual(tabletop.quaternion.toArray());
  expect(camera.near).toBe(tabletop.near);
  expect(camera.far).toBe(tabletop.far);
  expect(camera.fov).toBe(tabletop.fov);
  expect(camera.projectionMatrix.elements).toEqual(tabletop.projectionMatrix.elements);
  expect(t.sent).toEqual([]);
});

it('reuses walking footprints only for one unchanged view and actor (#554)', () => {
  const t = table(false, undefined, false);
  const view = t.ui.view.value!,
    hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
  const other = {
    ...hero,
    entityId: 'other',
    position: { ...hero.position, x: 1800, z: 1200 },
    size: 'large' as const,
  };
  const step = vi.spyOn(Walker.prototype, 'step').mockReturnValue(false);
  const latest = () => step.mock.calls.at(-1)![3]!;
  try {
    t.ui.view.value = { ...view, creatures: [other, hero] };
    t.hold();
    t.frames(3);
    expect(step).toHaveBeenCalledTimes(3);
    const first = latest();
    expect(step.mock.calls[0]![3]).toBe(first);
    expect(first({ col: 1, row: 2 })).toBe(false);
    for (const row of [1, 2]) for (const col of [2, 3]) expect(first({ col, row })).toBe(true);
    // A replacement projection, deliberately with the same sequence.
    const moved = {
      ...other,
      size: 'medium' as const,
      position: { ...other.position, x: 2100, z: 1500 },
    };
    const replacement = { ...view, creatures: [moved, hero] };
    t.ui.view.value = replacement;
    t.frames(1);
    expect(latest()).not.toBe(first);
    expect(latest()({ col: 2, row: 1 })).toBe(false);
    expect(latest()({ col: 3, row: 2 })).toBe(true);
    const second = latest();
    t.walk.exit();
    t.walk.enter();
    t.frames(1);
    t.hold();
    t.frames(1);
    expect(latest()).not.toBe(second);
    t.walk.exit();
    t.ui.selectedCreatureId.value = moved.entityId;
    t.walk.enter();
    t.frames(1);
    t.hold();
    t.frames(1);
    expect(latest()({ col: 3, row: 2 })).toBe(false);
    expect(latest()({ col: 1, row: 2 })).toBe(true);
    t.ui.view.value = { ...replacement, seq: view.seq + 1, creatures: [moved] };
    t.frames(1);
    expect(latest()({ col: 1, row: 2 })).toBe(false);
    expect(t.sent).toEqual([]);
  } finally {
    step.mockRestore();
    t.walk.exit();
  }
});
it('drops unsent fractional movement on host pause and blocks entry until resume (#465)', () => {
  const t = table(false, undefined, false);
  const view = t.ui.view.value!;
  t.hold();
  t.frames(1);
  expect(t.scene.camera.position.x).toBeGreaterThan(t.start);
  t.ui.view.value = { ...view, pausedByHost: true };
  t.walk.exit();
  expect(t.sent).toEqual([]);
  t.walk.enter();
  expect(t.walk.active).toBe(false);
  t.ui.view.value = view;
  t.walk.enter();
  expect(t.walk.active).toBe(true);
  t.frames(4);
  expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  t.walk.exit();
});

it('shows the same projected door that E selects and follows changes while standing still', () => {
  const t = table(false, undefined, false);
  const view = t.ui.view.value!;
  const show = (state: 'open' | 'closed' | 'locked', passage = false) => {
    t.ui.view.value = {
      ...view,
      objects: [
        {
          id: 'oak',
          name: 'Oak gate',
          kind: 'door',
          description: '',
          cells: [
            { col: 1, row: 1 },
            { col: 1, row: 2 },
          ],
          state,
          ...(passage ? { use: 'passage' as const } : {}),
        },
      ],
    };
    t.frames(1);
    return t.hint.textContent;
  };
  expect(show('closed')).toContain('E · Open Oak gate');
  expect(t.useDoor).not.toHaveBeenCalled();
  for (const repeat of [false, true])
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'e', repeat }));
  expect(t.useDoor).toHaveBeenCalledExactlyOnceWith('oak', 'hero-1');
  expect(show('open')).toContain('E · Close Oak gate');
  expect(show('locked')).toContain('Oak gate · Locked');
  const actor = view.creatures.find((c) => c.entityId === 'hero-1')!;
  actor.keys = ['oak'];
  expect(show('locked')).toContain('E · Draft unlock · Oak gate');
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'e', repeat: false }));
  expect(t.useDoor).toHaveBeenCalledTimes(2);
  expect(t.useDoor).toHaveBeenLastCalledWith('oak', 'hero-1');
  actor.keys = [];
  expect(show('locked')).not.toContain('Draft unlock');
  expect(show('open', true)).toContain('Walk through Oak gate');
  expect(t.hint.textContent).not.toContain('E ·');
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }));
  t.frames(20);
  expect(t.hint.textContent).not.toContain('Oak gate');
  expect(t.sent).toHaveLength(0);
  t.walk.exit();
});
it('cannot reverse or redirect a displayed door action between frames (#789)', () => {
  const t = table(false, undefined, false);
  const view = t.ui.view.value!;
  const gate = {
    id: 'one',
    name: 'Gate',
    kind: 'door' as const,
    description: '',
    cells: [
      { col: 1, row: 1 },
      { col: 1, row: 2 },
    ],
    state: 'closed' as const,
  };
  const press = () => t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'e' }));
  t.ui.view.value = { ...view, objects: [gate] };
  t.frames(1);
  expect(t.hint.textContent).toContain('E · Open Gate');
  t.ui.view.value = { ...view, objects: [{ ...gate, state: 'open' }] };
  press();
  expect(t.useDoor).not.toHaveBeenCalled();
  t.frames(1);
  expect(t.hint.textContent).toContain('E · Close Gate');
  t.ui.view.value = { ...view, objects: [{ ...gate, id: 'two', state: 'open' }] };
  press();
  expect(t.useDoor).not.toHaveBeenCalled();
  t.frames(1);
  press();
  expect(t.useDoor).toHaveBeenCalledExactlyOnceWith('two', 'hero-1');
  const hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
  hero.keys = ['one'];
  t.ui.view.value = { ...view, objects: [{ ...gate, state: 'locked' }] };
  t.frames(1);
  expect(t.hint.textContent).toContain('E · Draft unlock');
  hero.keys = [];
  press();
  t.frames(1);
  press();
  t.ui.view.value = { ...view, objects: [{ ...gate, use: 'passage', state: 'open' }] };
  t.frames(1);
  press();
  expect(t.useDoor).toHaveBeenCalledTimes(1);
  expect(t.sent).toHaveLength(0);
  t.walk.exit();
});

it('shows the closest eligible conversation partner and clears a departed target', () => {
  const t = table(false, undefined, false);
  const view = t.ui.view.value!;
  const actor = view.creatures.find((c) => c.entityId === 'hero-1')!;
  const person = (entityId: string, name: string, z: number) => ({
    ...actor,
    entityId,
    name,
    position: { ...actor.position, z },
    faction: 'neutral' as const,
  });
  const creatures = [actor, person('near', 'Sentry', 900), person('other', 'Trader', 300)];
  t.ui.view.value = { ...view, creatures };
  t.frames(1);
  expect(t.hint.textContent).toContain('T · Talk to Sentry');
  t.canTalk.mockImplementation((id) => id === 'other');
  // Eligibility changed even though the projected view is identical.
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 't' }));
  expect(t.talk).not.toHaveBeenCalled();
  t.frames(1);
  expect(t.hint.textContent).toContain('T · Talk to Trader');
  const press = () => t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 't' }));
  press();
  expect(t.talk).toHaveBeenCalledExactlyOnceWith('other');
  t.canTalk.mockReturnValue(true);
  t.ui.view.value = { ...view, creatures: [actor, person('another', 'Trader', 900)] };
  press();
  expect(t.talk).toHaveBeenCalledOnce();
  t.ui.helpOpen.value = true;
  t.frames(1);
  t.ui.helpOpen.value = false;
  press();
  expect(t.talk).toHaveBeenCalledOnce();
  t.ui.view.value = { ...view, creatures: [actor] };
  t.frames(1);
  expect(t.hint.textContent).not.toContain('Trader');
  press();
  expect(t.talk).toHaveBeenCalledOnce();
  expect(t.sent).toHaveLength(0);
  t.walk.exit();
});
it.each(['combat', 'ruling', 'familiar'] as const)(
  'suppresses nearby interactions during %s',
  (mode) => {
    const t = table(mode === 'combat', undefined, false);
    const v = t.ui.view.value!;
    const hero = v.creatures.find((c) => c.entityId === 'hero-1')!;
    const other = {
      ...hero,
      entityId: 'guard',
      name: 'Guard',
      faction: 'neutral' as const,
      position: { ...hero.position, z: 900 },
    };
    t.ui.view.value = {
      ...v,
      creatures: [hero, other, { ...hero, entityId: 'owl', name: 'Owl' }],
      objects: [
        {
          id: 'oak',
          name: 'Oak gate',
          kind: 'door',
          description: '',
          cells: [
            { col: 1, row: 1 },
            { col: 1, row: 2 },
          ],
          state: 'closed',
        },
      ],
      ...(mode === 'ruling'
        ? { attention: { phase: 'presenting' as const, adjudicationId: 1, characterId: 'other' } }
        : {}),
      ...(mode === 'familiar'
        ? {
            companions: [
              {
                entityId: 'owl',
                characterId: hero.entityId,
                turn: false,
                steps: [],
                familiar: { form: 'owl' as const, spirit: 'fey' as const },
                senses: {
                  active: true,
                  available: false,
                  special: 'Darkvision 120 ft',
                  canSee: true,
                  canHear: true,
                },
              },
            ],
          }
        : {}),
    };
    t.frames(1);
    expect(t.hint.textContent).not.toContain('Oak gate');
    expect(t.hint.textContent).not.toContain('Talk to Guard');
    if (mode === 'familiar') expect(t.ui.walkFacing.value).toBeUndefined();
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'e' }));
    expect(t.useDoor).not.toHaveBeenCalled();
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 't' }));
    expect(t.talk).not.toHaveBeenCalled();
    t.walk.exit();
  },
);
function moveMouse(t: ReturnType<typeof table>) {
  const q = t.scene.camera.quaternion.clone();
  t.target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 50, movementY: 0 }));
  t.frames(1);
  return t.scene.camera.quaternion.angleTo(q);
}

it('applies mouse sensitivity to yaw and inverts pitch without changing keyboard movement (#438)', () => {
  const t = table(false, undefined, false);
  const ui = t.ui;
  ui.lookPercent.value = 50;
  expect(moveMouse(t)).toBeCloseTo(25 * 0.00356);
  ui.lookPercent.value = 150;
  expect(moveMouse(t)).toBeCloseTo(75 * 0.00356);
  const vertical = (dy: number) => {
    t.target.dispatchEvent(Object.assign(new Event('mousemove'), { movementX: 0, movementY: dy }));
    t.frames(1);
    return t.scene.camera.getWorldDirection(new Vector3()).y;
  };
  expect(vertical(50)).toBeCloseTo(-Math.sin(75 * 0.00356));
  ui.invertLook.value = true;
  expect(vertical(50)).toBeCloseTo(0);
  expect(vertical(9999)).toBeCloseTo(Math.sin(1.46));
  expect(vertical(-9999)).toBeCloseTo(-Math.sin(1.46));
  expect(vertical(0)).toBeCloseTo(-Math.sin(1.46));
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowUp' }));
  t.frames(1);
  expect(t.scene.camera.getWorldDirection(new Vector3()).y).toBeGreaterThan(-Math.sin(1.46));
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('uses the same preferences when dragging in combat while ignoring hover (#438)', () => {
  const t = table(true, undefined, false);
  t.ui.lookPercent.value = 75;
  t.ui.invertLook.value = true;
  expect(moveMouse(t)).toBeCloseTo(0);
  const point = (type: string, y: number) =>
    t.target.dispatchEvent(
      Object.assign(new Event(type), {
        pointerId: 7,
        button: 0,
        pointerType: 'mouse',
        clientX: 200,
        clientY: y,
      }),
    );
  point('pointerdown', 100);
  point('pointermove', 140);
  point('pointerup', 140);
  t.frames(1);
  expect(t.scene.camera.getWorldDirection(new Vector3()).y).toBeCloseTo(Math.sin(30 * 0.00356));
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('remembers both look settings separately and tolerates unavailable storage (#438)', () => {
  const prefs = new Map([
    ['btb.lookPercent', '-1'],
    ['btb.invertLook', 'yes'],
    ['btb.walkPercent', '50'],
  ]);
  const get = () => ({
    getItem: (key: string) => prefs.get(key) ?? null,
    setItem: (key: string, value: string) => {
      prefs.set(key, value);
    },
  });
  const ui = createUiState(),
    stop = rememberPointerLook(ui, get);
  expect(ui.lookPercent.value).toBe(100);
  expect(ui.invertLook.value).toBe(false);
  ui.lookPercent.value = 125;
  ui.invertLook.value = true;
  stop();
  const next = createUiState(),
    done = rememberPointerLook(next, get);
  expect(next.lookPercent.value).toBe(125);
  expect(next.invertLook.value).toBe(true);
  expect(prefs.get('btb.walkPercent')).toBe('50');
  done();
  const off = rememberPointerLook(ui, () => {
    throw Error('Storage blocked');
  });
  ui.lookPercent.value = 75;
  ui.invertLook.value = false;
  expect(prefs.get('btb.lookPercent')).toBe('125');
  off();
});
function pointMouse(t: ReturnType<typeof table>, type: string, x = 100, shiftKey = false) {
  t.target.dispatchEvent(
    Object.assign(new Event(type), {
      pointerId: 7,
      pointerType: 'mouse',
      button: 0,
      shiftKey,
      clientX: x,
      clientY: 100,
    }),
  );
}

it('keeps the cursor free on entry and clicks, turns on drag and resumes continuous look only on demand (#523)', () => {
  const request = vi.fn().mockResolvedValue(undefined),
    t = table(false, request, false);
  expect(request).toHaveBeenCalledOnce();
  const exit = vi.fn(() => {
    Object.assign(document, { pointerLockElement: null });
  });
  Object.assign(document, { pointerLockElement: t.target, exitPointerLock: exit });
  t.ui.dragLookOnly.value = true;
  expect(moveMouse(t)).toBeCloseTo(0);
  expect(exit).toHaveBeenCalledOnce();
  t.walk.exit();
  request.mockClear();
  t.walk.enter();
  t.frames(1);
  expect(t.hint.textContent).toContain('Drag to look');
  pointMouse(t, 'pointerdown');
  pointMouse(t, 'pointerup');
  expect(t.cancelPress).toHaveBeenCalledOnce();
  pointMouse(t, 'pointerdown', 100, true);
  pointMouse(t, 'pointerup', 100, true);
  expect(t.cancelPress).toHaveBeenCalledOnce();
  const before = t.scene.camera.quaternion.clone();
  pointMouse(t, 'pointerdown');
  pointMouse(t, 'pointermove', 150);
  pointMouse(t, 'pointerup', 150);
  t.frames(1);
  expect(t.scene.camera.quaternion.angleTo(before)).toBeCloseTo(50 * 0.00356);
  expect(t.cancelPress).toHaveBeenCalledTimes(2);
  expect(request).not.toHaveBeenCalled();
  expect(moveMouse(t)).toBeCloseTo(0);
  t.ui.dragLookOnly.value = false;
  t.frames(1);
  expect(moveMouse(t)).toBeCloseTo(0);
  pointMouse(t, 'pointerdown');
  pointMouse(t, 'pointerup');
  expect(request).toHaveBeenCalledOnce();
  expect(moveMouse(t)).toBeCloseTo(50 * 0.00356);
  t.ui.dragLookOnly.value = true;
  t.frames(1);
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  expect(t.walk.active).toBe(false);
  expect(t.sent).toEqual([]);
});

it('leaves a combat click available for targeting in drag mode (#523)', () => {
  const request = vi.fn().mockResolvedValue(undefined),
    t = table(true, request, false);
  t.ui.dragLookOnly.value = true;
  pointMouse(t, 'pointerdown');
  pointMouse(t, 'pointerup');
  expect(t.cancelPress).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  expect(moveMouse(t)).toBeCloseTo(0);
  t.walk.exit();
});

it('remembers drag look only in this browser and works without storage (#523)', () => {
  const prefs = new Map([['btb.dragLookOnly', 'invalid']]);
  const storage = () => ({
    getItem: (k: string) => prefs.get(k) ?? null,
    setItem: (k: string, v: string) => {
      prefs.set(k, v);
    },
  });
  const ui = createUiState(),
    stop = rememberLookMode(ui.dragLookOnly, storage);
  expect(ui.dragLookOnly.value).toBe(false);
  ui.dragLookOnly.value = true;
  stop();
  expect(prefs.get('btb.dragLookOnly')).toBe('true');
  const fresh = createUiState(),
    done = rememberLookMode(fresh.dragLookOnly, storage);
  expect(fresh.dragLookOnly.value).toBe(true);
  done();
  const off = rememberLookMode(fresh.dragLookOnly, () => {
    throw Error('Storage disabled');
  });
  fresh.dragLookOnly.value = false;
  expect(prefs.get('btb.dragLookOnly')).toBe('true');
  off();
});

it('looks without a press even if capture is denied, then frees the pointer on Escape', async () => {
  const request = vi.fn().mockRejectedValue(new Error('denied'));
  const t = table(false, request);
  await Promise.resolve();
  expect(request).toHaveBeenCalledOnce();
  expect(moveMouse(t)).toBeCloseTo(50 * 0.00356);
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Escape' }));
  expect(t.walk.active).toBe(true);
  expect(moveMouse(t)).toBeCloseTo(0);
  expect(t.sent).toHaveLength(1);
  t.walk.exit();
});

it('replaces equal-count walls and shifted floor on the same sequence without reframing a door change (#676)', () => {
  const { ui, walk } = table();
  const board = new BoardView(createSharedMaterials());
  const rebuilt = vi.spyOn(board, 'setMap');
  const onRevealed = vi.fn();
  const scene = { board, setGameMaster: vi.fn() } as unknown as TabletopScene;
  let update!: (change: ViewUpdate) => void;
  const client = {
    onUpdate: (cb: typeof update) => {
      update = cb;
      return () => {};
    },
  } as unknown as GameClient;
  const stop = syncSceneWithView(scene, client, new Map(), { onRevealed });
  const original = ui.view.value!;
  const show = (map: MapView, snapshot = true) =>
    update({
      view: { ...original, location: { ...original.location, map }, creatures: [], objects: [] },
      events: [],
      snapshot,
    });
  const first: MapView = {
    width: 3,
    height: 2,
    rows: ['AAA', 'AAA'],
    regions: [{ key: 'A', id: 'room', name: 'Room' }],
    walls: ['0,0:e'],
  };
  show(first);
  expect(board.drawnWalls).toEqual(['0,0:e']);
  const changed = { ...first, walls: ['0,0:s'] };
  show(changed);
  expect(board.drawnWalls).toEqual(['0,0:s']);
  show(first, false);
  expect(board.drawnWalls).toEqual(['0,0:e']);
  show(structuredClone(first));
  expect(rebuilt).toHaveBeenCalledTimes(3);
  expect(onRevealed).toHaveBeenCalledTimes(1);
  const shifted = { ...first, minCol: -1 };
  show(shifted);
  expect(board.mapFrame.position.x).toBeCloseTo(-0.5 * METERS_PER_CELL);
  expect(onRevealed).toHaveBeenCalledTimes(2);
  const mapped = { ...shifted, regions: [{ key: 'A', id: 'yard', name: 'Yard' }] };
  show(mapped);
  expect(rebuilt).toHaveBeenLastCalledWith(mapped);
  expect(onRevealed).toHaveBeenCalledTimes(3);
  const terrain: MapView = { ...mapped, difficultTerrain: [[-1, 0]] };
  const half: MapView = { ...terrain, halfCover: [[0, 1]] };
  const high: MapView = { ...half, threeQuartersCover: [[1, 1]] };
  for (const map of [terrain, half, high]) {
    show(map, false);
    expect(rebuilt).toHaveBeenLastCalledWith(map);
    show(structuredClone(map));
  }
  expect(rebuilt).toHaveBeenCalledTimes(8);
  expect(onRevealed).toHaveBeenCalledTimes(3);
  stop();
  board.dispose();
  walk.exit();
});

it('creates markers before pack replacement and snaps a floor transition to its landing', () => {
  const { ui, walk } = table();
  const trace: string[] = [];
  const worldPresentation = {
    activeSceneId: 'above',
    sync: () => {
      trace.push('pack');
      worldPresentation.activeSceneId = 'below';
    },
  };
  const board = {
    setMap: vi.fn(),
    syncCreatures: vi.fn(),
    syncObjects: () => trace.push('objects'),
    snapCreature: () => trace.push('snap'),
  };
  const scene = { board, worldPresentation, setGameMaster: vi.fn() } as unknown as TabletopScene;
  const client = {
    onUpdate: (cb: (update: ViewUpdate) => void) => {
      cb({ view: ui.view.value!, events: [], snapshot: false });
      return () => {};
    },
  } as unknown as GameClient;
  syncSceneWithView(scene, client, new Map())();
  expect(trace.slice(0, 3)).toEqual(['objects', 'pack', 'snap']);
  walk.exit();
});

it('leaves the mouse available for combat targeting on entry', () => {
  const request = vi.fn();
  const t = table(true, request);
  expect(request).not.toHaveBeenCalled();
  expect(moveMouse(t)).toBeCloseTo(0);
  t.walk.exit();
});

it('reserves a mouse-look click without pointer lock support and allows Shift-click picking', () => {
  const t = table();
  const down = (shiftKey: boolean) =>
    t.target.dispatchEvent(
      Object.assign(new Event('pointerdown'), {
        button: 0,
        pointerType: 'mouse',
        pointerId: 1,
        shiftKey,
        clientX: 20,
        clientY: 80,
      }),
    );
  down(false);
  expect(t.cancelPress).toHaveBeenCalledOnce();
  t.target.dispatchEvent(Object.assign(new Event('pointerup'), { pointerId: 1 }));
  down(true);
  expect(t.cancelPress).toHaveBeenCalledOnce();
  t.walk.exit();
});

it('reads all eight map bearings from the camera, including after full turns', () => {
  const names = [
    'north',
    'northeast',
    'east',
    'southeast',
    'south',
    'southwest',
    'west',
    'northwest',
  ];
  for (const offset of [-16, 0, 24])
    expect(names.map((_, i) => walkBearing((-(i + offset) * Math.PI) / 4))).toEqual(names);
});
it('only shows the acting hero’s movement and keeps the compass usable when movement is locked', () => {
  const t = table(true);
  t.frames(1);
  expect(t.hint.textContent).toContain('30 ft left');
  expect(t.hint.textContent).not.toContain('Shift to hurry');
  const turn = t.ui.view.value!.encounter!.turn!;
  turn.movementLeftFeet = 0;
  t.frames(1);
  expect(t.hint.textContent).toContain('0 ft left');
  const start = t.hint.textContent;
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }));
  t.frames(20);
  expect(t.hint.textContent).not.toBe(start);
  expect(t.hint.textContent).toContain('0 ft left');
  turn.yours = false;
  turn.movementLeftFeet = 25;
  t.frames(1);
  expect(t.hint.textContent).toContain('Waiting for your turn');
  expect(t.hint.textContent).not.toContain('ft left');
  t.walk.exit();
});

it.each([false, true])(
  'uses the active miniature’s standing eyes without changing the horizontal camera or game, combat %s (#521)',
  (combat) => {
    const t = table(combat, undefined, false);
    const camera = t.scene.camera,
      original = camera.position.clone(),
      rotation = camera.quaternion.clone(),
      fov = camera.fov;
    const view = t.ui.view.value!;
    const change = (miniature: unknown) => {
      t.ui.view.value = {
        ...view,
        creatures: view.creatures.map((c) =>
          c.entityId === 'hero-1'
            ? { ...c, miniature: FigureSchema.optional().parse(miniature) }
            : c,
        ),
      };
      t.frames(1);
    };
    change(finn.miniature);
    expect(camera.position.y).toBe(1.6);
    t.ui.characterEyeLevel.value = true;
    t.frames(1);
    expect(camera.position.y).toBeCloseTo(0.95 * (0.81 + 1.25 * 0.075 * 1.45), 6);
    Object.assign(t.scene.worldPresentation!, { activeSceneId: 'below' });
    t.frames(1);
    expect(camera.position.y).toBeCloseTo(0.95 * (0.81 + 1.25 * 0.075 * 1.45), 6);
    change(nora.miniature);
    expect(camera.position.y).toBeCloseTo(1.35 * (0.81 + 1.25 * 0.075 * 1.05), 6);
    expect(camera.position.x).toBe(original.x);
    expect(camera.position.z).toBe(original.z);
    expect(camera.quaternion.angleTo(rotation)).toBeCloseTo(0);
    expect(camera.fov).toBe(fov);
    for (const form of [
      undefined,
      { ...nora.miniature, heightMeters: 3 },
      { ...finn.miniature, form: 'rat' },
      { ...finn.miniature, form: 'spirit' },
    ]) {
      change(form);
      expect(camera.position.y).toBe(1.6);
    }
    change(finn.miniature);
    t.ui.characterEyeLevel.value = false;
    t.frames(1);
    expect(camera.position.equals(original)).toBe(true);
    t.walk.exit();
    expect(camera.position.toArray()).toEqual([0, 0, 0]);
    expect(t.sent).toEqual([]);
  },
);
it('stores the character eye preference locally and tolerates unavailable storage (#521)', () => {
  const settings = new Map([['btb.characterEyeLevel', 'bad']]);
  const storage = () => ({
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => {
      settings.set(key, value);
    },
  });
  const ui = createUiState(),
    stop = rememberEyeLevel(ui.characterEyeLevel, storage);
  expect(ui.characterEyeLevel.value).toBe(false);
  ui.characterEyeLevel.value = true;
  stop();
  const other = createUiState(),
    finish = rememberEyeLevel(other.characterEyeLevel, storage);
  expect(other.characterEyeLevel.value).toBe(true);
  finish();
  const blocked = rememberEyeLevel(other.characterEyeLevel, () => {
    throw Error('blocked');
  });
  other.characterEyeLevel.value = false;
  expect(settings.get('btb.characterEyeLevel')).toBe('true');
  blocked();
});
it('updates the walking lens in place, keeps it across a landing and restores the table on pause (#482)', () => {
  const t = table(false, undefined, false),
    camera = t.scene.camera;
  const eye = camera.position.clone(),
    orientation = camera.quaternion.clone(),
    scale = camera.projectionMatrix.elements[5];
  expect(camera.fov).toBe(71);
  t.ui.walkFov.value = 85;
  t.frames(1);
  expect(camera.fov).toBe(85);
  expect(camera.projectionMatrix.elements[5]).toBeLessThan(scale);
  expect(camera.position.equals(eye)).toBe(true);
  expect(camera.quaternion.angleTo(orientation)).toBeCloseTo(0);
  Object.assign(t.scene.worldPresentation!, { activeSceneId: 'new-floor' });
  camera.fov = 55;
  camera.updateProjectionMatrix();
  t.frames(1);
  expect(camera.fov).toBe(85);
  t.walk.exit();
  expect(camera.fov).toBe(50);
  t.ui.walkFov.value = 60;
  t.walk.enter();
  t.frames(1);
  expect(camera.fov).toBe(60);
  expect(camera.projectionMatrix.elements[5]).toBeGreaterThan(scale);
  t.ui.view.value = { ...t.ui.view.value!, pausedByHost: true };
  t.frames(1);
  expect(t.walk.active).toBe(false);
  expect(camera.fov).toBe(50);
  expect(t.sent).toEqual([]);
});
it('remembers a supported vertical field of view only for this browser (#482)', () => {
  const saved = new Map([
    ['btb.walkFov', '140'],
    ['btb.lookPercent', '75'],
  ]);
  const storage = () => ({
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => {
      saved.set(key, value);
    },
  });
  const ui = createUiState(),
    stop = rememberFieldOfView(ui.walkFov, storage);
  expect(ui.walkFov.value).toBe(71);
  ui.walkFov.value = 85;
  stop();
  const next = createUiState(),
    done = rememberFieldOfView(next.walkFov, storage);
  expect(next.walkFov.value).toBe(85);
  done();
  const off = rememberFieldOfView(next.walkFov, () => {
    throw Error('Storage disabled');
  });
  next.walkFov.value = 60;
  expect(saved.get('btb.walkFov')).toBe('85');
  expect(saved.get('btb.lookPercent')).toBe('75');
  off();
});

it('keeps a free stop inside the approved square, uses arrows for look and restores the lens', () => {
  const t = table();
  t.reply('rejected');
  t.frames(5);
  const start = t.scene.camera.position.clone();
  const look = t.scene.camera.quaternion.clone();
  expect(t.scene.camera.fov).toBe(71);
  t.hold();
  t.frames(2);
  t.target.dispatchEvent(Object.assign(new Event('keyup'), { key: 'd' }));
  const stopped = t.scene.camera.position.clone();
  expect(t.hint.textContent).toContain('Facing north');
  expect(t.hint.textContent).not.toContain('ft left');
  expect(stopped.x - start.x).toBeCloseTo(1.9 * 0.1);
  vi.spyOn(t.scene.board, 'creatureFramePosition').mockImplementation(() => start.clone());
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowRight' }));
  t.frames(20);
  expect(t.scene.camera.position.equals(stopped)).toBe(true);
  expect(t.scene.camera.quaternion.angleTo(look)).toBeCloseTo(1.854);
  expect(t.hint.textContent).toContain('Facing east');
  expect(t.sent).toHaveLength(2);
  expect(t.sent[1]).toMatchObject({
    type: 'StepCharacter',
    payload: { from: { x: 900, z: 1500 }, destination: { x: 975, z: 1500 } },
  });
  t.walk.exit();
  expect(t.scene.camera.fov).toBe(50);
});

for (const outcome of ['rejected', 'queued', 'timeout']) {
  it('rolls back a held step after ' + outcome + ' without resubmission', () => {
    const t = table();
    t.frames(12);
    expect(t.sent).toHaveLength(1);
    if (outcome !== 'timeout') t.reply(outcome);
    t.frames(55);
    t.hold(true);
    t.frames(15);
    expect(t.scene.camera.position.x).toBeCloseTo(t.start);
    expect(t.sent).toHaveLength(1);
    t.walk.exit();
    expect(t.walk.active).toBe(false);
  });
}
it('applies a personal pace immediately while moving and keeps the combat destination', () => {
  const t = table(true, undefined, false);
  t.ui.walkPercent.value = 50;
  t.hold();
  t.frames(4);
  expect(t.scene.camera.position.x - t.start).toBeCloseTo(1.9 * 0.2 * 0.5);
  const first = t.scene.camera.position.x;
  t.ui.walkPercent.value = 75;
  t.frames(4);
  expect(t.scene.camera.position.x - first).toBeCloseTo(1.9 * 0.2 * 0.75);
  expect(t.sent).toEqual([]);
  t.frames(10);
  expect(t.sent).toHaveLength(1);
  expect(t.sent[0]).toMatchObject({
    type: 'MoveCharacter',
    payload: { immediateOnly: true, destination: { col: 2, row: 2 } },
  });
});

it('remembers only allowed walking speeds and works with storage disabled', () => {
  const pace = createUiState().walkPercent;
  let stored = '300';
  const save = vi.fn((_key: string, value: string) => {
    stored = value;
  });
  const get = () => ({ getItem: () => stored, setItem: save });
  const stop = rememberWalkingSpeed(pace, get);
  expect(pace.value).toBe(100);
  expect(save).not.toHaveBeenCalled();
  pace.value = 75;
  expect(save).toHaveBeenCalledWith('btb.walkPercent', '75');
  stop();
  const fresh = createUiState().walkPercent;
  const disconnect = rememberWalkingSpeed(fresh, get);
  expect(fresh.value).toBe(75);
  disconnect();
  const blocked = createUiState().walkPercent;
  const finish = rememberWalkingSpeed(blocked, () => {
    throw Error('blocked');
  });
  expect(blocked.value).toBe(100);
  blocked.value = 50;
  expect(blocked.value).toBe(50);
  finish();
});
it.each([false, true])(
  'faces a current pin once without spending movement, combat %s (#573)',
  (combat) => {
    const t = table(combat, undefined, false);
    const position = t.scene.camera.position.clone();
    const { actor, face } = t.ui.walkFacing.value!;
    const view = t.ui.view.value!;
    face!({ ...view }, actor, 'east');
    face!(view, 'another', 'east');
    face!(view, actor, 'unknown');
    t.ui.helpOpen.value = true;
    face!(view, actor, 'east');
    t.ui.helpOpen.value = false;
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'w' }));
    face!(view, actor, 'east');
    t.target.dispatchEvent(Object.assign(new Event('keyup'), { key: 'w' }));
    t.frames(1);
    expect(t.ui.walkFacing.value?.heading).toBe('north');
    face!(view, actor, 'southwest');
    t.frames(3);
    expect(t.ui.walkFacing.value?.heading).toBe('southwest');
    expect(t.hint.textContent).toContain('Facing southwest · ');
    expect(t.scene.camera.position.distanceTo(position)).toBeCloseTo(0);
    expect(t.sent).toEqual([]);
    expect(t.ui.view.value).toBe(view);
    t.walk.exit();
    face!(view, actor, 'north');
    expect(t.ui.walkFacing.value).toBeUndefined();
  },
);

it.each([false, true])('snaps once per horizontal keydown without moving, combat %s', (combat) => {
  const t = table(combat, undefined, false);
  const position = t.scene.camera.position.clone();
  const before = t.ui.view.value;
  t.ui.snapTurn.value = true;
  const key = (key: string, repeat = false) =>
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key, repeat }));
  expect(t.hint.textContent).toContain('Facing north · ');
  key('ArrowRight');
  t.frames(1);
  expect(t.hint.textContent).toContain('Facing northeast · ');
  expect(t.ui.walkFacing.value?.heading).toBe('northeast');
  const same = t.ui.walkFacing.value;
  key('ArrowRight', true);
  t.frames(16);
  expect(t.ui.walkFacing.value).toBe(same);
  expect(t.hint.textContent).toContain('Facing northeast · ');
  t.target.dispatchEvent(Object.assign(new Event('keyup'), { key: 'ArrowRight' }));
  key('ArrowLeft');
  t.target.dispatchEvent(Object.assign(new Event('keyup'), { key: 'ArrowLeft' }));
  t.frames(1);
  expect(t.hint.textContent).toContain('Facing north · ');
  t.ui.helpOpen.value = true;
  key('ArrowLeft');
  t.frames(1);
  t.ui.helpOpen.value = false;
  Object.assign(document, { activeElement: { tagName: 'TEXTAREA' } });
  key('ArrowRight');
  t.frames(1);
  Object.assign(document, { activeElement: null });
  t.frames(1);
  expect(t.hint.textContent).toContain('Facing north · ');
  const facing = t.scene.camera.quaternion.clone();
  key('ArrowUp');
  t.frames(2);
  expect(t.scene.camera.quaternion.angleTo(facing)).toBeCloseTo(0.145);
  expect(t.scene.camera.position.distanceTo(position)).toBeCloseTo(0);
  expect(t.sent).toEqual([]);
  expect(t.ui.view.value).toBe(before);
  expect(t.ui.walkFacing.value?.heading).toBe('north');
  t.walk.exit();
  expect(t.ui.walkFacing.value).toBeUndefined();
});
it('stores a personal turning preference independently of walking pace', () => {
  const prefs = new Map([
    ['btb.walkPercent', '50'],
    ['btb.snapTurn', 'invalid'],
  ]);
  const get = () => ({
    getItem: (key: string) => prefs.get(key) ?? null,
    setItem: (key: string, value: string) => {
      prefs.set(key, value);
    },
  });
  const ui = createUiState();
  const stop = rememberSnapTurn(ui.snapTurn, get);
  expect(ui.snapTurn.value).toBe(false);
  ui.snapTurn.value = true;
  stop();
  const fresh = createUiState();
  const end = rememberSnapTurn(fresh.snapTurn, get);
  expect(fresh.snapTurn.value).toBe(true);
  expect(prefs.get('btb.walkPercent')).toBe('50');
  end();
});
function singleStep(feet = 30, factor = 1, rough = false, diagonal = false) {
  const t = table(true, undefined, false);
  const view = t.ui.view.value!,
    turn = view.encounter!.turn!,
    hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
  const dest = { col: 2, row: diagonal ? 1 : 2 };
  t.ui.view.value = {
    ...view,
    creatures: [hero],
    location: {
      ...view.location,
      map: {
        ...view.location.map,
        ...(rough ? { difficultTerrain: [[dest.col, dest.row] as [number, number]] } : {}),
      },
    },
    encounter: {
      ...view.encounter!,
      turn: { ...turn, movementLeftFeet: feet, movementCostFactor: factor, departureRisks: [dest] },
    },
  };
  t.ui.snapTurn.value = true;
  const key = (key: string, repeat = false) =>
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key, repeat }));
  key('ArrowRight');
  if (!diagonal) key('ArrowRight');
  t.frames(1);
  return { ...t, key, dest };
}
it.each([
  [1, false, false, 5],
  [1, true, true, 10],
  [2, true, false, 15],
  [3, false, true, 15],
] as const)(
  'G confirms one step at factor %i, rough %s, diagonal %s, cost %i (#476)',
  (factor, rough, diagonal, feet) => {
    const t = singleStep(feet, factor, rough, diagonal);
    const bearing = diagonal ? 'northeast' : 'east';
    expect(t.hint.textContent).toContain('G · Step ' + bearing + ' · ' + feet + ' ft');
    expect(t.hint.textContent).toContain(' · 0 ft left after moving');
    expect(t.hint.textContent?.includes('+5 ft difficult ground')).toBe(rough);
    if (factor > 1)
      expect(t.hint.textContent).toContain('+' + (factor - 1) * 5 + ' ft crawling or dragging');
    else expect(t.hint.textContent).not.toContain('ft crawling or dragging');
    expect(t.hint.textContent).toContain('Opportunity Attack risk on first step ' + bearing);
    expect(t.hint.textContent).toContain('Avoid with Disengage');
    expect(t.hint.textContent).not.toContain('G may provoke');
    t.key('g', true);
    expect(t.sent).toEqual([]);
    t.key('g');
    t.frames(1);
    t.key('g');
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      type: 'MoveCharacter',
      payload: { characterId: 'hero-1', destination: t.dest, turnId: 10, immediateOnly: true },
    });
    expect(t.scene.camera.position.x).toBeCloseTo(t.start);
    const view = t.ui.view.value!,
      hero = view.creatures[0]!;
    t.ui.view.value = {
      ...view,
      creatures: [{ ...hero, position: { ...hero.position, x: 1500, z: 600 * t.dest.row + 300 } }],
      encounter: { ...view.encounter!, turn: { ...view.encounter!.turn!, movementLeftFeet: 0 } },
    };
    t.frames(1);
    expect(t.scene.camera.position.x).toBeCloseTo(1500 * METERS_PER_UNIT);
    expect(t.hint.textContent).not.toContain('G · Step');
    t.walk.exit();
  },
);
it('keeps an unaffordable step at the source and rejects a stale view or bearing (#476)', () => {
  const t = singleStep(5, 1, true);
  expect(t.hint.textContent).toContain('Step east requires 10 ft');
  expect(t.hint.textContent).toContain('5 ft short · +5 ft difficult ground');
  expect(t.hint.textContent).not.toContain('G · Step');
  t.key('g');
  const view = t.ui.view.value!;
  t.ui.view.value = {
    ...view,
    encounter: { ...view.encounter!, turn: { ...view.encounter!.turn!, movementLeftFeet: 10 } },
  };
  t.key('g');
  t.frames(1);
  expect(t.hint.textContent).toContain('G · Step east · 10 ft');
  expect(t.hint.textContent).toContain('0 ft left after moving');
  expect(t.hint.textContent).not.toContain('ft short');
  t.key('ArrowLeft');
  t.key('g');
  t.key('ArrowRight');
  const encounter = view.encounter!;
  t.ui.view.value = {
    ...view,
    encounter: { ...encounter, roll: { rollId: 4 } as NonNullable<typeof encounter.roll> },
  };
  t.key('g');
  t.frames(1);
  t.key('g');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it.each([false, true])(
  'steps once on difficult ground while exploring, diagonal %s (#544)',
  (diagonal) => {
    const t = singleStep(30, 1, true, diagonal);
    const view = t.ui.view.value!;
    t.ui.view.value = { ...view, encounter: null };
    // Stale tactical prices must never initiate a different exploration step.
    t.key('g');
    t.frames(1);
    const label = 'G · Step ' + (diagonal ? 'northeast' : 'east');
    expect(t.hint.textContent).not.toContain('ft left after moving');
    expect(t.hint.textContent).not.toContain('ft difficult ground');
    expect(t.hint.textContent).toContain(label);
    expect(t.hint.textContent).not.toContain(' ft');
    t.key('g', true);
    expect(t.sent).toEqual([]);
    t.key('g');
    t.frames(1);
    t.key('g');
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      type: 'MoveCharacter',
      payload: { characterId: 'hero-1', destination: t.dest, immediateOnly: true },
    });
    expect(t.sent[0]!.payload).not.toHaveProperty('turnId');
    expect(t.scene.camera.position.x).toBeCloseTo(t.start);
    expect(t.hint.textContent).not.toContain(label);
    t.walk.exit();
  },
);
it.each(['prop', 'stairs', 'exploration prop'] as const)(
  'never offers G to step onto %s (#476)',
  (kind) => {
    const t = singleStep();
    const view = t.ui.view.value!;
    expect(t.hint.textContent).toContain('G · Step east');
    if (kind !== 'stairs')
      Object.assign(t.scene.board, {
        walkFixtures: [
          {
            x: 1500 * METERS_PER_UNIT,
            z: 1500 * METERS_PER_UNIT,
            halfX: 0.02,
            halfZ: 0.25,
            radius: 0.01,
          },
        ],
      });
    t.ui.view.value = {
      ...view,
      ...(kind === 'stairs'
        ? {
            location: { ...view.location, stairs: [{ from: 'study', via: 'hall', label: 'Down' }] },
          }
        : kind === 'exploration prop'
          ? { encounter: null }
          : {}),
    };
    t.frames(1);
    expect(t.hint.textContent).not.toContain('G · Step');
    t.key('g');
    expect(t.sent).toEqual([]);
    t.walk.exit();
  },
);

function passage(condition: 'ally' | 'blocked' | 'down' | 'tiny' = 'ally', feet = 15) {
  const t = table(true, undefined, false);
  const view = t.ui.view.value!;
  const hero = view.creatures.find((c) => c.entityId === 'hero-1')!;
  const guards = [1, 2, 3].map((row) => ({
    ...hero,
    controlledBy: null,
    entityId: 'guard-' + row,
    faction: condition === 'ally' ? ('party' as const) : ('hostile' as const),
    size: condition === 'tiny' ? ('tiny' as const) : ('medium' as const),
    ...(condition === 'down' ? { down: true as const } : {}),
    position: { ...hero.position, x: 1500, z: 600 * row + 300 },
  }));
  const turn = { ...view.encounter!.turn!, movementLeftFeet: feet };
  t.ui.view.value = {
    ...view,
    creatures: [hero, ...guards],
    encounter: { ...view.encounter!, turn },
  };
  t.ui.snapTurn.value = true;
  const key = (key: string, repeat = false) =>
    t.target.dispatchEvent(Object.assign(new Event('keydown'), { key, repeat }));
  key('ArrowRight');
  key('ArrowRight');
  t.frames(1);
  return { ...t, key };
}

it.each([
  ['ally', 10],
  ['down', 15],
  ['tiny', 10],
] as const)('offers a confirmed two-square passage through %s for %i ft (#398)', (kind, cost) => {
  const t = passage(kind, cost);
  expect(t.hint.textContent).toContain('G · Move 2 squares east · ' + cost + ' ft');
  t.key('g', true);
  expect(t.sent).toEqual([]);
  t.key('g');
  t.key('g');
  t.frames(1);
  expect(t.sent).toHaveLength(1);
  expect(t.sent[0]).toMatchObject({
    type: 'MoveCharacter',
    payload: {
      turnId: 10,
      characterId: 'hero-1',
      destination: { col: 3, row: 2 },
      immediateOnly: true,
    },
  });
  expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  expect(t.hint.textContent).not.toContain('G · Move');
  t.walk.exit();
});
function explorePassage(kind: 'ally' | 'escort' | 'guard' | 'prop') {
  const t = passage(kind === 'guard' ? 'blocked' : 'ally');
  const view = t.ui.view.value!;
  if (kind === 'prop')
    Object.assign(t.scene.board, {
      walkFixtures: [
        {
          x: 1500 * METERS_PER_UNIT,
          z: 1500 * METERS_PER_UNIT,
          halfX: 0.02,
          halfZ: 0.25,
          radius: 0.01,
        },
      ],
    });
  t.ui.view.value = {
    ...view,
    encounter: null,
    creatures: view.creatures.map((c) =>
      c.entityId === 'guard-2' && kind === 'escort'
        ? { ...c, faction: 'neutral' as const, escortedBy: 'hero-1' }
        : c,
    ),
  };
  t.frames(1);
  return t;
}

it.each(['ally', 'escort'] as const)(
  'walks past an %s without a tactical price or a predicted landing (#420)',
  (kind) => {
    const t = explorePassage(kind);
    expect(t.hint.textContent).toContain('G · Walk past · 2 squares east');
    expect(t.hint.textContent).not.toContain(' ft');
    t.key('g', true);
    expect(t.sent).toEqual([]);
    t.key('g');
    t.key('g');
    t.frames(2);
    expect(t.scene.camera.position.x).toBeCloseTo(t.start);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      type: 'MoveCharacter',
      payload: { characterId: 'hero-1', destination: { col: 3, row: 2 }, immediateOnly: true },
    });
    expect(t.sent[0]!.payload).not.toHaveProperty('turnId');
    t.reply('accepted');
    const view = t.ui.view.value!;
    t.ui.view.value = {
      ...view,
      creatures: view.creatures.map((c) =>
        c.entityId === 'hero-1' ? { ...c, position: { ...c.position, x: 2100 } } : c,
      ),
    };
    t.frames(1);
    expect(t.scene.camera.position.x).toBeCloseTo(2100 * METERS_PER_UNIT);
    t.walk.exit();
  },
);
it.each(['guard', 'prop'] as const)('keeps a %s solid on an exploration passage (#420)', (kind) => {
  const t = explorePassage(kind);
  expect(t.hint.textContent).not.toContain('G · Walk past');
  t.key('g');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('invalidates an exploration shortcut after a key press, a view change or a pending ruling (#420)', () => {
  const t = explorePassage('ally');
  t.key('w');
  t.key('g');
  t.target.dispatchEvent(Object.assign(new Event('keyup'), { key: 'w' }));
  const view = t.ui.view.value!;
  t.ui.view.value = { ...view, seq: view.seq + 1 };
  t.key('g');
  t.frames(1);
  expect(t.hint.textContent).toContain('G · Walk past');
  t.ui.view.value = {
    ...view,
    attention: { phase: 'presenting', adjudicationId: 1, characterId: 'other' },
  };
  t.key('g');
  t.frames(1);
  t.key('g');
  expect(t.hint.textContent).not.toContain('G · Walk past');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it.each([
  ['blocked', 30, false],
  ['down', 10, false],
  ['down', 15, true],
  ['ally', 10, true],
  ['tiny', 10, true],
] as const)(
  'checks the whole passage before warning for %s with %i ft (#445)',
  (kind, feet, warn) => {
    const t = passage(kind, feet);
    const view = t.ui.view.value!;
    t.ui.view.value = {
      ...view,
      encounter: {
        ...view.encounter!,
        turn: { ...view.encounter!.turn!, departureRisks: [{ col: 2, row: 2 }] },
      },
    };
    t.frames(2);
    expect(t.hint.textContent).not.toContain('risk on first step east');
    expect(t.hint.textContent.includes('Opportunity Attack')).toBe(warn);
    if (warn) expect(t.hint.textContent).toContain('G may provoke');
    t.key('ArrowRight');
    t.frames(1);
    expect(t.hint.textContent).not.toContain('Opportunity Attack');
    expect(t.sent).toEqual([]);
  },
);
it('quotes a Disengage choice only once for visible risks on bearings and G (#811)', () => {
  const t = passage('ally', 10);
  const view = t.ui.view.value!;
  const show = (actionUsed: boolean, bonusUsed: boolean, disengaged = false, feet = 10) => {
    t.ui.view.value = {
      ...view,
      encounter: {
        ...view.encounter!,
        turn: {
          ...view.encounter!.turn!,
          movementLeftFeet: feet,
          actionUsed,
          bonusUsed,
          cunningAction: true,
          disengaged,
          ...(feet >= 10 ? { departureRisks: [{ col: 1, row: 1 }] } : {}),
          routeRisks: [{ from: { col: 2, row: 2 }, to: [{ col: 3, row: 2 }] }],
        },
      },
    };
    t.frames(1);
    return t.hint.textContent ?? '';
  };
  const both = show(false, false);
  expect(both).toContain('risk on first step north');
  expect(both).toContain('G may provoke an Opportunity Attack on step 2');
  expect(both).toContain('Avoid with Disengage or Bonus Disengage');
  expect(both.match(/Avoid with/g)).toHaveLength(1);
  expect(show(true, false)).toContain('Avoid with Bonus Disengage');
  expect(show(true, true)).not.toContain('Avoid with');
  expect(show(false, false, true)).not.toMatch(/Opportunity Attack|Avoid with/);
  expect(show(false, false, false, 5)).not.toMatch(/Opportunity Attack|Avoid with/);
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('warns on a later step across an ally only for an affordable route (#500)', () => {
  const t = passage('ally', 10);
  const view = t.ui.view.value!;
  const from = { col: 2, row: 2 },
    to = { col: 3, row: 2 };
  const show = (feet: number, arrival = to) => {
    t.ui.view.value = {
      ...view,
      encounter: {
        ...view.encounter!,
        turn: {
          ...view.encounter!.turn!,
          movementLeftFeet: feet,
          routeRisks: [{ from, to: [arrival] }],
        },
      },
    };
    t.frames(2);
    return t.hint.textContent;
  };
  expect(show(10)).toContain('G may provoke an Opportunity Attack on step 2');
  expect(show(10)).toContain('step 2 · Avoid with Disengage');
  expect(show(5)).not.toContain('Opportunity Attack');
  expect(show(10, { col: 3, row: 3 })).not.toContain('Opportunity Attack');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('does not offer a blocked passage or allow an occupied landing past the known floor', () => {
  const t = passage('blocked');
  expect(t.hint.textContent).not.toContain('G · Move');
  t.key('g');
  const view = t.ui.view.value!;
  const hero = view.creatures[0]!;
  t.ui.view.value = {
    ...view,
    creatures: [
      hero,
      ...[1, 2].map((row) => ({
        ...hero,
        entityId: 'next-' + row,
        controlledBy: null,
        position: { ...hero.position, z: row === 1 ? 900 : 300 },
      })),
    ],
  };
  t.key('ArrowLeft');
  t.key('ArrowLeft');
  t.frames(1);
  t.key('g');
  expect(t.hint.textContent).not.toContain('G · Move');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('lands across the passage before resuming movement held during confirmation', () => {
  const t = passage('ally', 30);
  t.key('g');
  t.key('w');
  t.reply('accepted');
  t.frames(3);
  expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  const view = t.ui.view.value!;
  const encounter = view.encounter!;
  t.ui.view.value = {
    ...view,
    creatures: view.creatures.map((c) =>
      c.entityId === 'hero-1' ? { ...c, position: { ...c.position, x: 2100 } } : c,
    ),
    encounter: { ...encounter, turn: { ...encounter.turn!, movementLeftFeet: 20 } },
  };
  t.frames(1);
  expect(t.scene.camera.position.x).toBeGreaterThan(2100 * METERS_PER_UNIT);
  expect(t.sent).toHaveLength(1);
  t.walk.exit();
});
it('charges once for overlapping occupied and difficult ground while crawling past a foe (#678)', () => {
  const t = passage('down', 25);
  const view = t.ui.view.value!;
  const encounter = view.encounter!;
  t.ui.view.value = {
    ...view,
    location: { ...view.location, map: { ...view.location.map, difficultTerrain: [[2, 2]] } },
    encounter: {
      ...encounter,
      turn: {
        ...encounter.turn!,
        prone: true,
        movementCostFactor: 2,
        routeRisks: [{ from: { col: 2, row: 2 }, to: [{ col: 3, row: 2 }] }],
      },
    },
  };
  t.frames(1);
  expect(t.hint.textContent).toContain(
    '25 ft · 0 ft left after moving · +10 ft crawling or dragging · +5 ft difficult ground',
  );
  expect(t.hint.textContent).toContain('G may provoke an Opportunity Attack on step 2');
  const current = t.ui.view.value;
  t.ui.view.value = {
    ...current,
    encounter: { ...current.encounter!, turn: { ...current.encounter!.turn!, yours: false } },
  };
  t.frames(1);
  expect(t.hint.textContent).not.toContain('ft difficult ground');
  expect(t.hint.textContent).not.toContain('ft crawling or dragging');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('quotes the full first-person passage and clears the balance when turning away (#602)', () => {
  const t = passage('down', 20);
  expect(t.hint.textContent).toContain('15 ft · 5 ft left after moving');
  expect(t.hint.textContent).toContain('+5 ft difficult ground');
  t.key('ArrowRight');
  t.frames(1);
  expect(t.hint.textContent).not.toContain('15 ft · 5 ft left after moving');
  expect(t.hint.textContent).not.toContain('ft difficult ground');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('offers a single Dash gain on a short passage without making it a legal G move (#804)', () => {
  const t = passage('down', 10);
  const fight = t.ui.view.value!.encounter!;
  const turn = fight.turn!;
  Object.assign(turn, { speedFeet: 20, cunningAction: true });
  t.frames(1);
  expect(t.hint.textContent).toContain('Dash or Bonus Dash · +20 ft');
  expect(t.hint.textContent).not.toContain('G · Move');
  t.key('g');
  turn.actionUsed = true;
  t.frames(1);
  expect(t.hint.textContent).toContain('Bonus Dash · +20 ft');
  expect(t.hint.textContent).not.toContain('Dash or Bonus');
  turn.bonusUsed = true;
  t.frames(1);
  expect(t.hint.textContent).not.toContain('Dash');
  turn.actionUsed = false;
  fight.roll = { rollId: 4 } as NonNullable<typeof fight.roll>;
  t.frames(1);
  expect(t.hint.textContent).not.toContain('Dash');
  fight.roll = null;
  turn.yours = false;
  t.frames(1);
  expect(t.hint.textContent).not.toContain('Dash');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('requires the full cost even as the player holds a direction', () => {
  const t = passage('down', 10);
  expect(t.hint.textContent).toContain('Moving past requires 15 ft');
  expect(t.hint.textContent).toContain('5 ft short');
  t.key('g');
  t.key('w'); // After turning east, D would move south into an open square.
  t.frames(12);
  t.key('g');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});
it('drops a passage when the bearing, roll prompt or turn changes before the keypress', () => {
  const t = passage();
  t.key('ArrowRight');
  t.key('g');
  t.key('ArrowLeft');
  t.frames(1);
  const view = t.ui.view.value!;
  const encounter = view.encounter!;
  t.ui.view.value = {
    ...view,
    encounter: { ...encounter, roll: { rollId: 2 } as NonNullable<typeof encounter.roll> },
  };
  t.key('g');
  t.frames(1);
  t.key('g');
  expect(t.hint.textContent).not.toContain('G · Move');
  t.ui.view.value = view;
  t.frames(1);
  t.ui.view.value = {
    ...view,
    encounter: { ...encounter, turn: { ...encounter.turn!, turnId: 11, yours: false } },
  };
  t.key('g');
  t.frames(1);
  t.key('g');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('waits for the confirmed player view before taking another step', () => {
  const t = table();
  const result = t.session.submit(playerIssuer('p1'), t.sent[0]!, 1);
  expect(result.outcome).toBe('accepted');
  t.reply('accepted');
  t.frames(12);
  expect(t.sent).toHaveLength(1);
  t.ui.view.value = t.session.projectFor('p1');
  const before = t.scene.camera.position.x;
  t.frames(1);
  expect(t.scene.camera.position.x - before).toBeCloseTo(1.9 * 0.05);
  t.frames(19);
  expect(t.sent[1]).toMatchObject({
    type: 'StepCharacter',
    payload: { from: { x: 1237 }, destination: { x: 1611, z: 1500 } },
  });
  t.walk.exit();
  t.frames(80);
  expect(t.sent).toHaveLength(2);
});

it('passes a foe miniature click to the same attack choice as the tracker', () => {
  const { ui } = table(true);
  const submit = vi.fn();
  const attack = vi.fn();
  ui.view.value!.encounter!.combatants.push({
    creatureId: 'foe',
    side: 'foes',
    status: 'fighting',
    health: 'unhurt',
  });
  const board = { pick: () => ({ kind: 'creature', entityId: 'foe' }) };
  const interaction = new BoardInteraction(
    board as unknown as TabletopScene['board'],
    ui,
    { submit } as unknown as GameClient,
    vi.fn(),
    attack,
  );
  interaction.select(new Ray());
  expect(attack).toHaveBeenCalledWith('foe');
  expect(submit).not.toHaveBeenCalled();
});

it('moves the sole explorer on a floor click with no preliminary selection', () => {
  const { ui } = table();
  const submit = vi.fn();
  const destination = { col: 2, row: 2 };
  const board = { pick: () => ({ kind: 'cell', cell: destination }), setPathPreview: vi.fn() };
  const interaction = new BoardInteraction(
    board as unknown as TabletopScene['board'],
    ui,
    { submit } as unknown as GameClient,
    vi.fn(),
  );
  ui.selectedCreatureId.value = null;
  interaction.select(new Ray(), 'aim');
  expect(submit).not.toHaveBeenCalled();
  interaction.select(new Ray());
  expect(submit).toHaveBeenCalledWith({
    type: 'MoveCharacter',
    payload: { characterId: 'hero-1', destination, faceTravel: true },
  });
});
it('discards delayed loads on location changes, discovery and reconnect', () => {
  const { ui } = table();
  const a = ui.view.value!;
  const b = { ...a, location: { ...a.location, id: 'other' } };
  const requests = new WorldRequest();
  const first = requests.begin(a, 'live')!;
  expect(requests.begin(a, 'live')).toBeUndefined();
  const other = requests.begin(b, 'live')!;
  expect(other.crossing).toBe(true);
  expect(first.current()).toBe(false);
  const back = requests.begin(a, 'live')!;
  expect(other.current()).toBe(false);
  expect(first.current()).toBe(false);
  expect(back.current()).toBe(true);
  expect(back.expansion).toBe(false);
  const changed = requests.begin({ ...a, objects: [] }, 'live')!;
  expect(back.current()).toBe(false);
  expect(changed.expansion).toBe(false);
  expect(requests.begin(a, 'live')?.expansion).toBe(true);
  expect(requests.begin(a, 'rotated')?.expansion).toBe(false);
  expect(requests.begin(a, undefined)?.load).toBe(false);
  expect(changed.current()).toBe(false);
  expect(requests.begin(a, 'new')?.load).toBe(true);
  expect(requests.begin(b, 'changed-token')?.crossing).toBe(false);
  expect(
    requests.begin({ ...a, you: { ...a.you, characterIds: ['someone-else'] } }, 'changed-token')
      ?.crossing,
  ).toBe(false);
});

it.each([1, 2, 3])(
  'stops at difficult ground before submitting an unaffordable step at cost factor %i',
  (factor) => {
    const t = table(true, undefined, false);
    const view = t.ui.view.value!;
    const turn = view.encounter!.turn!;
    turn.movementLeftFeet = 5 * factor;
    turn.movementCostFactor = factor;
    t.ui.view.value = {
      ...view,
      seq: view.seq + 1,
      location: { ...view.location, map: { ...view.location.map, difficultTerrain: [[2, 2]] } },
    };
    t.frames(1);
    expect(t.hint.textContent).toContain(`Difficult ground east · ${5 * factor + 5} ft to enter`);
    expect(t.sent).toHaveLength(0);
    t.hold();
    t.frames(20);
    const edge = t.scene.camera.position.x;
    expect(edge).toBeGreaterThan(t.start);
    expect(edge).toBeLessThan(1200 * METERS_PER_UNIT);
    expect(t.hint.textContent).toContain(`needs ${5 * factor + 5} ft · ${5 * factor} ft left`);
    t.frames(20);
    expect(t.scene.camera.position.x).toBeCloseTo(edge);
    expect(t.sent).toHaveLength(0);

    turn.movementLeftFeet += 5;
    t.frames(2);
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      type: 'MoveCharacter',
      payload: { destination: { col: 2, row: 2 }, turnId: 10 },
    });
    expect(t.hint.textContent).toContain('WASD');
  },
);

it.each([true, false])(
  'only quotes adjacent terrain during your own combat turn, combat %s',
  (combat) => {
    const t = table(combat, undefined, false);
    const view = t.ui.view.value!;
    const projected = {
      ...view,
      location: {
        ...view.location,
        map: { ...view.location.map, difficultTerrain: [[2, 2] as [number, number]] },
      },
    };
    t.ui.view.value = projected;
    t.frames(1);
    expect(t.hint.textContent.includes('Difficult ground')).toBe(combat);
    if (combat) {
      t.ui.view.value = view;
      t.frames(1);
      expect(t.hint.textContent).not.toContain('Difficult ground');
      const turn = projected.encounter!.turn!;
      turn.departureRisks = [{ col: 2, row: 2 }];
      t.ui.view.value = projected;
      t.frames(1);
      expect(t.hint.textContent).toContain('Opportunity Attack risk on first step east');
      turn.movementLeftFeet = 5;
      t.frames(1);
      expect(t.hint.textContent).not.toContain('Opportunity Attack');
      turn.movementLeftFeet = 10;
      projected.encounter!.turn!.yours = false;
      t.ui.view.value = projected;
      t.frames(1);
      expect(t.hint.textContent).toContain('Waiting for your turn');
      expect(t.hint.textContent).not.toContain('Opportunity Attack');
      expect(t.hint.textContent).not.toContain('Difficult ground');
    }
    expect(t.sent).toHaveLength(0);
    t.walk.exit();
  },
);

it('explains only your active movement rule and clears it on roll or turn change (#583)', () => {
  const t = table(true, undefined, false);
  const encounter = t.ui.view.value!.encounter!,
    turn = encounter.turn!;
  Object.assign(turn, { prone: true, movementCostFactor: 2, speedFeet: 30 });
  t.frames(1);
  expect(t.hint.textContent).toContain('Crawling · 10 ft per ordinary square');
  Object.assign(turn, { grappling: true, movementCostFactor: 3, movementLeftFeet: 5 });
  t.frames(1);
  expect(t.hint.textContent).toContain('Crawling and dragging · 15 ft per ordinary square');
  expect(t.hint.textContent).toContain('An ordinary step needs 15 ft · 5 ft left · Dash · +30 ft');
  Object.assign(turn, { speedFeet: 0, canEscape: true });
  t.frames(1);
  expect(t.hint.textContent).toContain('Grappled · Speed 0');
  expect(t.hint.textContent).not.toContain('Crawling');
  turn.aimed = true;
  t.frames(1);
  expect(t.hint.textContent).toContain('Steady Aim · Speed 0');
  turn.paralyzed = true;
  t.frames(1);
  expect(t.hint.textContent).toContain('Paralyzed · Speed 0');
  encounter.roll = {
    rollId: 1,
    kind: 'attack',
    creatureId: 'hero-1',
    yours: true,
    deadlineAt: null,
    request: { purpose: 'attack', terms: [{ count: 1, sides: 20 }], modifiers: [] },
  };
  t.frames(1);
  expect(t.hint.textContent).toContain('Waiting for a roll');
  expect(t.hint.textContent).not.toContain('Speed 0');
  encounter.roll = null;
  turn.yours = false;
  t.frames(1);
  expect(t.hint.textContent).toContain('Waiting for your turn');
  expect(t.hint.textContent).not.toContain('Speed 0');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('keeps the eye still with no movement and requires fresh input after a roll', () => {
  const t = table(true, undefined, false);
  const encounter = t.ui.view.value!.encounter!;
  const turn = encounter.turn!;
  turn.movementLeftFeet = 0;
  t.hold();
  t.frames(13);
  expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  expect(t.hint.textContent).toContain('0 ft left');
  turn.movementLeftFeet = 5;
  encounter.roll = {
    rollId: 1,
    kind: 'attack',
    creatureId: 'hero-1',
    yours: true,
    deadlineAt: null,
    request: { purpose: 'attack', terms: [{ count: 1, sides: 20 }], modifiers: [] },
  };
  t.hold();
  t.frames(13);
  expect(t.hint.textContent).toContain('Waiting for a roll');
  encounter.roll = null;
  t.frames(13);
  expect(t.sent).toHaveLength(0);
  expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  t.hold();
  t.frames(13);
  expect(t.sent).toHaveLength(1);
});

it('keeps arrow look when crawling is too expensive', () => {
  const t = table(true, undefined, false);
  const turn = t.ui.view.value!.encounter!.turn!;
  turn.prone = true;
  turn.movementLeftFeet = 5;
  const start = t.scene.camera.quaternion.clone();
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowLeft' }));
  t.hold();
  t.frames(12);
  expect(start.angleTo(t.scene.camera.quaternion)).toBeGreaterThan(0.1);
  expect(t.hint.textContent).toContain('needs 10 ft');
  expect(t.sent).toHaveLength(0);
});

it('binds a walk step to its turn and drops the prediction on turn change', () => {
  const t = table(true);
  expect(t.sent[0]?.payload).toMatchObject({ turnId: 10 });
  const view = t.ui.view.value!;
  const encounter = view.encounter!;
  t.ui.view.value = {
    ...view,
    encounter: {
      ...encounter,
      turn: { ...encounter.turn!, turnId: 11, creatureId: 'other', yours: false },
    },
  };
  t.frames(1);
  expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  t.hold();
  t.frames(25);
  expect(t.sent).toHaveLength(1);
});
it('accepts recovery and familiar controls and refuses an earlier host', () => {
  const t = table();
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const welcome = (protocolVersion: number) =>
      t.receive(
        JSON.stringify({
          type: 'welcome',
          protocolVersion,
          view: t.session.projectFor('p1'),
          hostTime: 1,
        }),
      );
    welcome(PROTOCOL_VERSION - 1);
    expect(t.ui.connection.value).toBe('error');
    welcome(PROTOCOL_VERSION);
    expect(t.ui.connection.value).toBe('connected');
  } finally {
    error.mockRestore();
  }
});
it('looks from the linked familiar without walking the summoner, then returns to the character', () => {
  const t = table();
  t.ui.characterEyeLevel.value = true;
  const view = t.ui.view.value!;
  const actor = view.creatures.find((c) => c.entityId === 'hero-1')!;
  const spirit = {
    ...actor,
    entityId: 'owl',
    name: 'Owl',
    position: { ...actor.position, x: actor.position.x + 10 },
  };
  t.ui.view.value = {
    ...view,
    creatures: [...view.creatures, spirit],
    companions: [
      {
        entityId: 'owl',
        characterId: actor.entityId,
        turn: false,
        steps: [],
        familiar: { form: 'owl', spirit: 'fey' },
        senses: {
          active: true,
          available: false,
          special: 'Darkvision 120 ft',
          canSee: true,
          canHear: true,
        },
      },
    ],
  };
  t.frames(1);
  expect(t.scene.camera.position.y).toBe(0.5);
  expect(t.setCreatureHidden).toHaveBeenLastCalledWith('owl');
  const start = t.scene.camera.position.x;
  t.hold();
  t.frames(20);
  expect(t.sent).toHaveLength(1);
  expect(t.scene.camera.position.x).toBe(start);
  t.ui.characterEyeLevel.value = false;
  t.ui.view.value = view;
  t.frames(1);
  expect(t.setCreatureHidden).toHaveBeenLastCalledWith('hero-1');
  expect(t.scene.camera.position.y).toBe(1.6);
  t.walk.exit();
});

it('clears predicted steps and held input for the whole ruling, including presentation', () => {
  const t = table();
  const view = t.ui.view.value!;
  for (const phase of ['adjudicating', 'presenting'] as const) {
    t.ui.view.value = { ...view, attention: { phase, adjudicationId: 1, characterId: 'other' } };
    t.hold();
    t.frames(25);
    expect(t.sent).toHaveLength(1);
    expect(t.scene.camera.position.x).toBeCloseTo(t.start);
  }
  t.ui.view.value = view;
  t.hold(true);
  t.frames(20);
  expect(t.sent).toHaveLength(1);
  t.hold();
  t.frames(14);
  expect(t.sent).toHaveLength(2);
  t.walk.exit();
});

it.each([
  [false, false],
  [true, false],
  [false, true],
  [true, true],
  [false, 'withdraw'],
  [true, 'withdraw'],
] as const)(
  'uses the shift budget for the selected board move only (drag %s, critical %s)',
  (drag, kind) => {
    const withdraw = kind === 'withdraw',
      critical = kind === true;
    const { ui } = table(true);
    const turn = ui.view.value!.encounter!.turn!;
    turn.movementLeftFeet = 0;
    turn.tacticalShiftFeet = 15;
    if (withdraw) turn.withdraw = { id: 29, feet: 10 };
    if (critical) turn.criticalMove = { id: 44, feet: 10 };
    turn.departureRisks = [{ col: 2, row: 2 }];
    turn.secondWind = 2;
    const submit = vi.fn();
    const combat = createCombatModel({ ui, submit });
    const hero = { kind: 'creature', entityId: 'hero-1' };
    const floor = { kind: 'cell', cell: { col: 2, row: 2 } };
    let piece = drag;
    const board = {
      pick: () => (piece ? hero : floor),
      setHover: vi.fn(),
      setObjectHover: vi.fn(),
      setSelected: vi.fn(),
      setPathPreview: vi.fn(),
    };
    const interaction = new BoardInteraction(
      board as unknown as TabletopScene['board'],
      ui,
      { submit } as unknown as GameClient,
      vi.fn(),
      vi.fn(),
      () => true,
      combat,
    );
    const ray = new Ray();
    combat.chooseShift(withdraw ? 'withdraw' : critical ? 'remarkable-athlete' : 'second-wind');
    if (drag) expect(interaction.beginDrag(ray)).toBe(true);
    piece = false;
    interaction.hover(ray, 'mouse');
    expect(board.setPathPreview).toHaveBeenLastCalledWith([floor.cell], true);
    expect(ui.tooltip.value?.text).toContain(
      critical || withdraw ? '10 ft available' : '15 ft available',
    );
    expect(ui.tooltip.value?.text).toContain(
      withdraw ? 'Withdraw' : critical ? 'Remarkable Athlete' : 'Tactical Shift',
    );
    expect(ui.tooltip.value?.text).not.toContain('Opportunity Attack');
    expect(ui.tooltip.value?.text).toContain(critical || withdraw ? '5 ft unused' : '10 ft unused');
    expect(submit).not.toHaveBeenCalled();
    if (drag) interaction.drop(ray);
    else interaction.select(ray, 'mouse');
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith({
      type: 'CombatAction',
      payload: {
        turnId: 10,
        characterId: 'hero-1',
        action: withdraw ? 'withdraw' : critical ? 'remarkable-athlete' : 'second-wind',
        ...(critical ? { criticalMoveId: 44 } : {}),
        ...(withdraw ? { withdrawId: 29 } : {}),
        destination: floor.cell,
      },
    });
    expect(combat.shifting.value).toBe(false);
    interaction.hover(ray, 'mouse');
    expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
  },
);

it.each([true, false])(
  'rechecks a combat route on drag=%s and never submits a short or blocked move (#807)',
  (drag) => {
    const t = passage('ally', 15);
    const ui = t.ui;
    const original = ui.view.value!;
    const encounter = original.encounter!;
    const turn = { ...encounter.turn!, speedFeet: 30 };
    const landing = { col: 3, row: 2 },
      occupied = { col: 2, row: 2 };
    const view = {
      ...original,
      location: {
        ...original.location,
        map: { ...original.location.map, difficultTerrain: [[3, 2] as [number, number]] },
      },
      encounter: { ...encounter, turn },
    };
    ui.view.value = view;
    const submit = vi.fn();
    let piece = true,
      cell = landing;
    const board = {
      pick: () => (piece ? { kind: 'creature', entityId: 'hero-1' } : { kind: 'cell', cell }),
      setHover: vi.fn(),
      setObjectHover: vi.fn(),
      setSelected: vi.fn(),
      setPathPreview: vi.fn(),
    };
    const interaction = new BoardInteraction(
      board as unknown as TabletopScene['board'],
      ui,
      { submit } as unknown as GameClient,
      vi.fn(),
    );
    const ray = new Ray();
    const begin = () => {
      piece = true;
      if (drag) expect(interaction.beginDrag(ray)).toBe(true);
      else interaction.select(ray, 'mouse');
      piece = false;
      interaction.hover(ray, 'mouse');
    };
    const finish = () => (drag ? interaction.drop(ray) : interaction.select(ray, 'mouse'));
    begin();
    expect(ui.tooltip.value?.text).toContain('15 ft to move');
    expect(ui.tooltip.value?.text).toContain('0 ft left after moving');
    ui.view.value = {
      ...view,
      encounter: { ...encounter, turn: { ...turn, movementLeftFeet: 10 } },
    };
    finish();
    expect(ui.notices.value.at(-1)?.text).toContain('5 ft short · Dash · +30 ft');
    expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
    expect(ui.tooltip.value).toBeNull();
    ui.view.value = view;
    begin();
    ui.view.value = {
      ...view,
      encounter: { ...view.encounter, roll: { rollId: 1 } as NonNullable<typeof encounter.roll> },
    };
    finish();
    expect(ui.notices.value.at(-1)?.text).toBe('Finish the pending roll first.');
    ui.view.value = view;
    cell = occupied;
    begin();
    finish();
    expect(ui.notices.value.at(-1)?.text).toContain('unoccupied');
    expect(submit).not.toHaveBeenCalled();
    cell = landing;
    begin();
    finish();
    expect(submit).toHaveBeenCalledOnce();
    expect(submit).toHaveBeenCalledWith({
      type: 'MoveCharacter',
      payload: { turnId: 10, characterId: 'hero-1', destination: landing, faceTravel: true },
    });
    t.walk.exit();
  },
);

it.each(['click', 'drag', 'shift', 'same map', 'exploring'])(
  'checks a visible threshold before the picked destination with %s (#809)',
  (mode) => {
    const exploring = mode === 'exploring',
      same = mode === 'same map',
      shifting = mode === 'shift',
      drag = mode === 'drag';
    const t = table(!exploring, undefined, false);
    const ui = t.ui;
    const view = ui.view.value!;
    const map: MapView = {
      width: 5,
      height: 3,
      rows: ['#####', '#####', '#AABA'],
      regions: [
        { key: 'A', id: 'hall', name: 'Hall' },
        { key: 'B', id: 'step', name: 'Step' },
      ],
      walls: [],
    };
    const stairs = [{ from: 'hall', via: 'step', label: 'Stairs', acrossMaps: !same }];
    if (shifting)
      Object.assign(view.encounter!.turn!, {
        tacticalShiftFeet: 15,
        secondWind: 2,
        movementLeftFeet: 0,
      });
    ui.view.value = {
      ...view,
      creatures: view.creatures.filter((c) => c.entityId === 'hero-1'),
      location: { ...view.location, map, stairs },
    };
    const submit = vi.fn();
    const combat = createCombatModel({ ui, submit });
    let piece = true,
      cell = { col: 4, row: 2 };
    const board = {
      pick: () => (piece ? { kind: 'creature', entityId: 'hero-1' } : { kind: 'cell', cell }),
      setHover: vi.fn(),
      setObjectHover: vi.fn(),
      setSelected: vi.fn(),
      setPathPreview: vi.fn(),
    };
    const interaction = new BoardInteraction(
      board as unknown as TabletopScene['board'],
      ui,
      { submit } as unknown as GameClient,
      vi.fn(),
      vi.fn(),
      () => true,
      combat,
    );
    const ray = new Ray();
    if (drag) expect(interaction.beginDrag(ray)).toBe(true);
    else interaction.select(ray, 'mouse');
    if (shifting) combat.chooseShift('second-wind');
    piece = false;
    interaction.hover(ray, 'mouse');
    if (exploring || same) {
      expect(board.setPathPreview).toHaveBeenLastCalledWith(
        [{ col: 2, row: 2 }, { col: 3, row: 2 }, cell],
        true,
      );
      interaction.select(ray, 'mouse');
      expect(submit).toHaveBeenCalledExactlyOnceWith({
        type: 'MoveCharacter',
        payload: {
          characterId: 'hero-1',
          destination: cell,
          faceTravel: true,
          ...(!exploring ? { turnId: 10 } : {}),
        },
      });
    } else {
      const warning = 'Finish combat before changing maps.';
      expect(ui.tooltip.value?.text).toBe(warning);
      expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
      expect(board.setHover).toHaveBeenLastCalledWith(cell, false);
      if (drag) interaction.drop(ray);
      else interaction.select(ray, 'mouse');
      expect(ui.notices.value.at(-1)?.text).toBe(warning);
      expect(submit).not.toHaveBeenCalled();
      if (shifting) expect(combat.shifting.value).toBe('second-wind');
      cell = { col: 2, row: 2 };
      interaction.hover(ray, 'mouse');
      expect(board.setPathPreview).toHaveBeenLastCalledWith([cell], true);
      interaction.select(ray, 'mouse');
      expect(submit).toHaveBeenCalledExactlyOnceWith({
        type: shifting ? 'CombatAction' : 'MoveCharacter',
        payload: {
          characterId: 'hero-1',
          destination: cell,
          turnId: 10,
          ...(shifting ? { action: 'second-wind' } : { faceTravel: true }),
        },
      });
    }
    t.walk.exit();
  },
);

it('keeps the last projected departure at step twelve and flags longer routes (#811)', () => {
  const t = table(true, undefined, false);
  const turn = t.ui.view.value!.encounter!.turn!;
  const route = Array.from({ length: 13 }, (_, i) => ({ col: i + 1, row: 2 }));
  turn.movementLeftFeet = 65;
  turn.routeRisks = [{ from: route[10]!, to: [route[11]!] }];
  const limit = 'Opportunity Attack preview covers only the first 12 squares';
  expect(boardRiskHint(turn, route.slice(0, 12))).toBe(
    ' · Step 12 may provoke an Opportunity Attack · Avoid with Disengage',
  );
  expect(boardRiskHint(turn, route)).toContain(limit);
  turn.routeRisks = [{ from: route[11]!, to: [route[12]!] }];
  expect(boardRiskHint(turn, route)).toBe(' · ' + limit);
  turn.disengaged = true;
  expect(boardRiskHint(turn, route)).toBe('');
  turn.disengaged = false;
  turn.yours = false;
  expect(boardRiskHint(turn, route)).toBe('');
  t.walk.exit();
});

it('quotes the earliest risky step on the actual board route (#500)', () => {
  const { ui } = passage('ally', 10);
  const turn = ui.view.value!.encounter!.turn!;
  const from = { col: 2, row: 2 },
    to = { col: 3, row: 2 };
  turn.routeRisks = [{ from, to: [to] }];
  let piece = true;
  const board = {
    pick: () => (piece ? { kind: 'creature', entityId: 'hero-1' } : { kind: 'cell', cell: to }),
    setHover: vi.fn(),
    setObjectHover: vi.fn(),
    setSelected: vi.fn(),
    setPathPreview: vi.fn(),
  };
  const submit = vi.fn();
  const interaction = new BoardInteraction(
    board as unknown as TabletopScene['board'],
    ui,
    { submit } as unknown as GameClient,
    vi.fn(),
  );
  const ray = new Ray();
  expect(interaction.beginDrag(ray)).toBe(true);
  piece = false;
  interaction.hover(ray, 'mouse');
  expect(ui.tooltip.value?.text).toContain('Step 2 may provoke an Opportunity Attack');
  expect(ui.tooltip.value?.text).toContain('Avoid with Disengage');
  Object.assign(turn, { actionUsed: true, cunningAction: true });
  interaction.hover(ray, 'mouse');
  expect(ui.tooltip.value?.text).toContain('Avoid with Bonus Disengage');
  turn.bonusUsed = true;
  turn.departureRisks = [from];
  interaction.hover(ray, 'mouse');
  expect(ui.tooltip.value?.text).toContain('First step may provoke an Opportunity Attack');
  expect(ui.tooltip.value?.text).not.toContain('Avoid with');
  turn.disengaged = true;
  interaction.hover(ray, 'mouse');
  expect(ui.tooltip.value?.text).not.toContain('Opportunity Attack');
  expect(submit).not.toHaveBeenCalled();
});
it('reprices a drag and its cover when the map is replaced at the same sequence (#676)', () => {
  const { ui, walk } = table(true);
  const initial = ui.view.value!;
  initial.encounter!.turn!.movementLeftFeet = 5;
  const submit = vi.fn();
  const cell = { col: 2, row: 2 };
  let piece = true;
  const board = {
    pick: () => (piece ? { kind: 'creature', entityId: 'hero-1' } : { kind: 'cell', cell }),
    setHover: vi.fn(),
    setObjectHover: vi.fn(),
    setSelected: vi.fn(),
    setPathPreview: vi.fn(),
  };
  const interaction = new BoardInteraction(
    board as unknown as BoardView,
    ui,
    { submit } as unknown as GameClient,
    vi.fn(),
  );
  const ray = new Ray();
  expect(interaction.beginDrag(ray)).toBe(true);
  piece = false;
  interaction.hover(ray, 'mouse');
  expect(board.setPathPreview).toHaveBeenLastCalledWith([cell], true);
  ui.view.value = {
    ...initial,
    location: {
      ...initial.location,
      map: { ...initial.location.map, difficultTerrain: [[2, 2]], threeQuartersCover: [[2, 2]] },
    },
  };
  interaction.hover(ray, 'mouse');
  expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
  expect(ui.tooltip.value?.text).toContain('Three-Quarters Cover across this square');
  expect(ui.tooltip.value?.text).toContain('5 ft short');
  interaction.drop(ray);
  expect(submit).not.toHaveBeenCalled();
  walk.exit();
});

it('excludes protected moves and names a remaining shortfall after a single Dash (#804)', () => {
  const t = table(true, undefined, false);
  const turn = t.ui.view.value!.encounter!.turn!;
  Object.assign(turn, { movementLeftFeet: 5, movementCostFactor: 2, speedFeet: 10 });
  const route = {
    cells: [
      { col: 2, row: 2 },
      { col: 3, row: 2 },
    ],
    costFeet: 20,
  };
  const quote = (special = false) => routePrice(route, turn, 5, special);
  expect(quote()).toContain('15 ft short · Dash · +10 ft · Still 5 ft short');
  expect(quote(true)).not.toContain('Dash');
  Object.assign(turn, { aimed: true });
  expect(quote()).not.toContain('Dash');
  Object.assign(turn, { aimed: false, speedFeet: 0 });
  expect(quote()).not.toContain('Dash');
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('prices a dragged path against the current turn and cancels it if the turn ends', () => {
  const { ui } = table(true);
  const turn = ui.view.value!.encounter!.turn!;
  turn.movementLeftFeet = 5;
  turn.movementCostFactor = 2;
  turn.speedFeet = 25;
  const view = ui.view.value!;
  ui.view.value = {
    ...view,
    location: { ...view.location, map: { ...view.location.map, difficultTerrain: [[2, 2]] } },
  };
  const submit = vi.fn();
  const hero = { kind: 'creature', entityId: 'hero-1' };
  const floor = { kind: 'cell', cell: { col: 2, row: 2 } };
  let piece = true;
  const board = {
    pick: () => (piece ? hero : floor),
    setHover: vi.fn(),
    setObjectHover: vi.fn(),
    setSelected: vi.fn(),
    setPathPreview: vi.fn(),
  };
  const interaction = new BoardInteraction(
    board as unknown as TabletopScene['board'],
    ui,
    { submit } as unknown as GameClient,
    vi.fn(),
  );
  const ray = new Ray();
  expect(interaction.beginDrag(ray)).toBe(true);
  piece = false;
  interaction.hover(ray, 'mouse');
  expect(board.setPathPreview).toHaveBeenLastCalledWith(null, false);
  expect(ui.tooltip.value?.text).toContain('Difficult terrain · 1 square · 15 ft to move');
  expect(ui.tooltip.value?.text).toContain('+5 ft crawling or dragging · +5 ft difficult ground');
  expect(ui.tooltip.value?.text).toContain('10 ft short');
  expect(ui.tooltip.value?.text).toContain('Dash · +25 ft');
  interaction.drop(ray);
  expect(submit).not.toHaveBeenCalled();
  turn.movementLeftFeet = 20;
  piece = true;
  expect(interaction.beginDrag(ray)).toBe(true);
  piece = false;
  interaction.hover(ray, 'mouse');
  expect(board.setPathPreview).toHaveBeenLastCalledWith([floor.cell], true);
  expect(ui.tooltip.value?.text).not.toContain('Dash');
  expect(ui.tooltip.value?.text).toContain('5 ft left after moving');
  turn.turnId++;
  interaction.drop(ray);
  expect(submit).not.toHaveBeenCalled();
  piece = true;
  expect(interaction.beginDrag(ray)).toBe(true);
  piece = false;
  interaction.drop(ray);
  expect(submit).toHaveBeenCalledWith({
    type: 'MoveCharacter',
    payload: { characterId: 'hero-1', destination: floor.cell, turnId: 11, faceTravel: true },
  });
});

it('keeps fixed-point rounding on the legal side of both negative and positive edges', () => {
  expect(
    walkPosition({ x: -0.0001, z: 1.524 - 0.0001, yaw: Math.PI / 2 }, { col: -1, row: 0 }, 1, 7),
  ).toEqual({ x: -1, y: 7, z: 599, heading: 270 });
});
it('commits a short stop before returning to the table and restores the accepted point on entry', () => {
  const t = table();
  const predicted = t.scene.camera.position.x;
  t.reply('rejected');
  t.frames(1);
  expect(t.scene.camera.position.x).toBeLessThan(predicted);
  expect(t.scene.camera.position.x).toBeGreaterThan(t.start);
  t.frames(4);
  t.hold();
  t.frames(2);
  t.walk.exit();
  expect(t.sent).toHaveLength(2);
  expect(t.session.submit(playerIssuer('p1'), t.sent[1]!, 3).outcome).toBe('accepted');
  t.ui.view.value = t.session.projectFor('p1');
  t.walk.enter();
  t.frames(1);
  expect(t.scene.camera.position.x).toBeCloseTo(975 * METERS_PER_UNIT, 6);
  t.walk.exit();
});

it.each([
  ['[data-adventure-panel]', true],
  ['[data-adventure-panel]', false],
  ['[data-scroll-panel]', true],
  ['[data-scroll-panel]', false],
] as const)('keeps %s navigation separate from arrow look, snap %s (#709, #729)', (panel, snap) => {
  const t = table(false, undefined, false);
  t.ui.snapTurn.value = snap;
  let inside = true;
  Object.assign(t.target, {
    closest: (selector: string) => (inside && selector === panel ? {} : null),
  });
  const start = t.scene.camera.quaternion.clone();
  const press = () => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), {
      key: 'ArrowRight',
    });
    t.target.dispatchEvent(event);
    t.frames(4);
    return event.defaultPrevented;
  };
  expect(press()).toBe(false);
  expect(t.scene.camera.quaternion.equals(start)).toBe(true);
  inside = false;
  expect(press()).toBe(true);
  expect(t.scene.camera.quaternion.equals(start)).toBe(false);
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it('leaves O available outside combat without releasing the cursor (#706)', () => {
  const t = table(false, undefined, false);
  const exit = vi.fn();
  Object.assign(document, { pointerLockElement: t.target, exitPointerLock: exit });
  t.target.dispatchEvent(Object.assign(new Event('keydown'), { key: 'o' }));
  expect(exit).not.toHaveBeenCalled();
  expect(t.sent).toEqual([]);
  t.walk.exit();
});

it.each(['i', 'M', 'j', 'B', 'k', 'L', 'o'])(
  'stops held movement and frees the cursor for %s without selecting a target (#447, #577)',
  (key) => {
    const t = table(key === 'o', undefined, false);
    const exit = vi.fn();
    Object.assign(document, { pointerLockElement: t.target, exitPointerLock: exit });
    t.hold();
    const press = (extra: KeyboardEventInit) =>
      t.target.dispatchEvent(Object.assign(new Event('keydown'), { key, ...extra }));
    press({ ctrlKey: true });
    press({ repeat: true });
    press({ isComposing: true });
    t.ui.helpOpen.value = true;
    press({});
    t.ui.helpOpen.value = false;
    expect(exit).not.toHaveBeenCalled();
    const inspect = Object.assign(new Event('keydown', { cancelable: true }), { key });
    t.target.dispatchEvent(inspect);
    expect(inspect.defaultPrevented).toBe(false);
    expect(exit).toHaveBeenCalledOnce();
    t.frames(20);
    expect(t.scene.camera.position.x).toBeCloseTo(t.start);
    expect(t.aim).not.toHaveBeenCalled();
    expect(t.sent).toEqual([]);
    t.walk.exit();
  },
);
it('aims at the crosshair only while the browser has granted capture', () => {
  const t = table();
  Object.assign(document, { pointerLockElement: t.target, exitPointerLock: vi.fn() });
  t.target.dispatchEvent(Object.assign(new Event('pointerdown'), { button: 0 }));
  expect(t.aim).toHaveBeenCalledOnce();
  t.walk.exit();
});
it('follows an external displacement inside one square without writing an old prediction back', () => {
  const t = table();
  t.reply('rejected');
  t.frames(5);
  t.hold();
  t.frames(2);
  const view = t.ui.view.value!;
  t.ui.view.value = {
    ...view,
    creatures: view.creatures.map((c) =>
      c.entityId === 'hero-1' ? { ...c, position: { ...c.position, x: 825 } } : c,
    ),
  };
  t.frames(5);
  expect(t.scene.camera.position.x).toBeCloseTo(825 * METERS_PER_UNIT, 6);
  t.walk.exit();
  expect(t.sent).toHaveLength(1);
});

it('keeps a procedural fallback at the table and releases the old walk on pack loss', () => {
  const t = table();
  Object.assign(t.scene, { worldPresentation: undefined });
  t.frames(1);
  expect(t.walk.active).toBe(false);
  expect(t.walk.available()).toBe(false);
  t.walk.enter();
  t.hold();
  t.frames(12);
  expect(t.walk.active).toBe(false);
  expect(t.sent).toHaveLength(1);
  expect(t.scene.camera.fov).toBe(50);
});

it('keeps the live eye, miniature, save and replay together across a free step and a tabletop return', () => {
  const t = table();
  const board = new BoardView(createSharedMaterials());
  const actor = 'hero-1';
  const { session, scene, walk, client } = t;
  Object.assign(scene, { board, setGameMaster: vi.fn() });
  const stop = syncSceneWithView(scene, client, t.content.gameMasters);
  const update = (since: number) =>
    t.receive(
      JSON.stringify({
        type: 'update',
        view: session.projectFor('p1'),
        events: session.eventsFor('p1', since),
        hostTime: 1,
      }),
    );
  const saveAndRestore = () => {
    const restored = restoreSession(createSaveFile(session), t.content);
    if (!restored.ok) throw new Error(restored.problems.join(', '));
    expect(restored.session.getState()).toEqual(session.getState());
    return restored.session;
  };
  const replay = createGameSession(session.world, session.getState(), [...session.getEventLog()]);
  const deliver = (cmd: Command) => {
    const since = session.getState().lastSeq;
    const result = session.submit(playerIssuer('p1'), cmd, since + 1);
    expect(result.outcome).toBe('accepted');
    for (const batch of result.batches) replay.replay(batch);
    t.receive(
      JSON.stringify({ type: 'command-result', commandId: cmd.id, outcome: result.outcome }),
    );
    update(since);
    board.update(1);
    expect(replay.getState()).toEqual(session.getState());
  };
  const compare = () => {
    t.frames(1);
    const point = session.getState().creatures[actor]!.position;
    const eye = board.mapFrame.worldToLocal(scene.camera.position.clone());
    const mini = board.creatureFramePosition(actor)!;
    for (const axis of ['x', 'z'] as const) {
      expect(Math.round(eye[axis] / METERS_PER_UNIT)).toBe(point[axis]);
      expect(Math.round(mini[axis] / METERS_PER_UNIT)).toBe(point[axis]);
    }
    expect(eye.y).toBeCloseTo(1.6);
  };
  try {
    update(session.getState().lastSeq);
    t.target.dispatchEvent(Object.assign(new Event('keyup'), { key: 'd' }));
    deliver(t.sent[0]!);
    expect(session.getState().creatures[actor]!.position).toMatchObject({ x: 1237, z: 1500 });
    compare();
    walk.exit();
    saveAndRestore();
    client.submit({
      type: 'MoveCharacter',
      payload: { characterId: actor, faceTravel: true, destination: { col: 1, row: 2 } },
    });
    deliver(t.sent[1]!);
    const returned = session.getState().creatures[actor]!.position;
    expect(returned).toMatchObject({ x: 900, z: 1500, heading: 270 });
    expect(Math.round(board.creatureFramePosition(actor)!.x / METERS_PER_UNIT)).toBe(returned.x);
    const view = saveAndRestore().projectFor('p1');
    t.receive(
      JSON.stringify({ type: 'welcome', protocolVersion: PROTOCOL_VERSION, view, hostTime: 2 }),
    );
    walk.enter();
    compare();
    expect(t.sent).toHaveLength(2);
  } finally {
    walk.exit();
    stop();
    board.dispose();
  }
});
