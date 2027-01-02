import { DesktopPointer, KeyboardShortcuts } from '@btb/input';
import {
  BoardView,
  createSharedMaterials,
  type TabletopScene,
  type WorldPresentation,
} from '@btb/rendering';
import {
  BoxGeometry,
  CircleGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from 'three';
import { afterEach, expect, it, vi } from 'vitest';
import { Arrival } from '../src/app/arrival';
import { PortalControls } from '../src/interaction/portal-controls';
import { panelNavigationKey } from '../src/interaction/panel-navigation';

afterEach(() => vi.unstubAllGlobals());

it('fits the glass during a throw and returns to the same seat and map transform afterward', () => {
  const { camera, portal, board, send } = table();
  send('wheel', 500, 350, 0, -120);
  send('pointerdown', 400, 420, 2);
  send('pointermove', 480, 395, 2);
  send('pointerup', 480, 395, 2);
  const seat = camera.matrixWorld.clone();
  const map = board.getTransform();
  portal.setThrowView(true);
  portal.update(0.016);
  expect(camera.matrixWorld.equals(seat)).toBe(false);
  expect(new Vector3(1.2, 0.8, 0).project(camera).x).toBeLessThan(0.3);
  expect(new Vector3(0, 0.8, -1.2).project(camera).y).toBeLessThan(0.84);
  portal.setThrowView(false);
  portal.update(0.016);
  expect(camera.matrixWorld.equals(seat)).toBe(true);
  expect(board.getTransform()).toEqual(map);
});

function table(claim = false, eyeY = 1.66) {
  const window = new EventTarget();
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', {});
  const canvas = Object.assign(new EventTarget(), {
    focus: vi.fn(),
    setPointerCapture: vi.fn(),
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 800 }),
  }) as unknown as HTMLCanvasElement;
  const camera = new PerspectiveCamera(55, 1.5, 0.02, 60);
  const board = new BoardView(createSharedMaterials());
  board.setFitArea({ centerX: 0, centerZ: 0, width: 45, depth: 45, surface: 2.4 });
  const anchor = new Group();
  anchor.add(board.root);
  const mask = new Mesh(
    new CircleGeometry(1.2 / Math.cos(Math.PI / 8), 8, Math.PI / 8),
    new MeshBasicMaterial(),
  );
  mask.rotation.x = -Math.PI / 2;
  mask.position.y = 0.8;
  mask.updateMatrixWorld();
  board.portalMask = mask;
  const world = {
    boardAnchor: anchor,
    activeSceneId: 'room',
    manifest: {
      hall: {
        seat: { eye: [0, eyeY, 2.15], target: [0, 0.96, 0] },
        portal: { center: [0, 0.8, 0], depth: 0.42, apothem: 1.2 },
      },
    },
  } as unknown as WorldPresentation;
  const scene = { board, camera, worldPresentation: world } as unknown as TabletopScene;
  const handlers = {
    beginDrag: vi.fn(() => claim),
    drop: vi.fn(),
    cancelDrag: vi.fn(),
    select: vi.fn(),
    hover: vi.fn(),
    cancel: vi.fn(),
  };
  const pointer = new DesktopPointer(canvas, camera, handlers);
  let enabled = true;
  const portal = new PortalControls(
    scene,
    canvas,
    () => enabled,
    () => undefined,
    pointer.cancelPress,
    () => ({ width: 0.65, height: 0.92 }),
  );
  portal.attach(world, true);
  const key = (key: string) => window.dispatchEvent(Object.assign(new Event('keydown'), { key }));
  function send(type: string, x: number, y: number, button = 0, deltaY = 0, shiftKey = false) {
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        pointerId: 1,
        clientX: x,
        clientY: y,
        button,
        deltaY,
        shiftKey,
      }),
    );
  }
  function project(p: Vector3) {
    const v = board.mapFrame.localToWorld(p.clone()).project(camera);
    return [(v.x + 1) * 600, (1 - v.y) * 400] as const;
  }
  return {
    board,
    world,
    camera,
    anchor,
    handlers,
    portal,
    key,
    send,
    project,
    disable: () => {
      enabled = false;
    },
  };
}

it.each([-1, 0, 1] as const)(
  'keeps the chosen seat through arrival and the glass reveal, height %i (#695)',
  (height) => {
    const { board, world, camera, portal } = table();
    const entrance = { eye: [3, 1.8, 6], target: [1, 1, 0] } as const;
    const lean = { eye: [0, 1.85, 1.25], target: [0, 0.5, -0.1] } as const;
    const authored = world.manifest.hall.seat;
    const eye = [...authored.eye],
      target = [...authored.target];
    portal.setTableHeight(height);
    portal.update(0.016);
    const position = camera.position.clone(),
      facing = camera.quaternion.clone();
    let framing = board.getTransform();
    const check = () => {
      expect(camera.position.distanceTo(position)).toBeCloseTo(0, 8);
      expect(camera.quaternion.angleTo(facing)).toBeCloseTo(0, 5);
      expect(board.getTransform()).toEqual(framing);
    };
    expect(position.y).toBeCloseTo(1.66 - height * 0.12);
    for (const skip of [true, false]) {
      const seat = portal.seatPose(world);
      expect(seat.target).toEqual(target);
      const walk = new Arrival(camera, entrance, seat, 5, check);
      walk.update(1);
      if (skip) walk.skip();
      else walk.update(4);
      expect(walk.finished).toBe(true);
      check();
      portal.attach(world, true);
      // Recentring derives the fit from scale / zoom, which can round the last digit.
      const reset = board.getTransform();
      expect(reset.zoom).toBeCloseTo(framing.zoom, 12);
      expect(reset).toEqual({ ...framing, zoom: reset.zoom });
      framing = reset;
      check();
      const reveal = vi.fn();
      const opening = Arrival.introduction(camera, portal.seatPose(world), lean, reveal, check);
      check();
      opening.update(7.5);
      expect(camera.position.toArray()).toEqual(lean.eye);
      expect(reveal).toHaveBeenLastCalledWith(1);
      if (skip) opening.skip();
      else opening.update(6);
      expect(opening.finished).toBe(true);
      check();
      portal.update(0.016);
      check();
      expect(authored.eye).toEqual(eye);
      expect(authored.target).toEqual(target);
    }
  },
);

it.each([-1, 1] as const)(
  'adjusts only the seated table height and keeps the cursor aligned (%i, #679)',
  (height) => {
    const { board, camera, handlers, portal, project, key, send } = table();
    const original = camera.matrixWorld.clone();
    const seat = camera.position.clone();
    const mask = board.portalMask!.matrixWorld.clone();
    const start = board.getTransform();
    portal.setTableHeight(height);
    portal.update(0.016);
    expect(camera.position.y).toBeCloseTo(seat.y - 0.12 * height);
    expect(camera.position.x).toBe(seat.x);
    expect(camera.position.z).toBe(seat.z);
    expect(board.portalMask!.matrixWorld.equals(mask)).toBe(true);
    expect(board.getTransform()).toEqual(start);
    const adjusted = camera.matrixWorld.clone();
    const point = new Vector3(0.9, 0, 0.4);
    const [x, y] = project(point);
    send('wheel', x, y, 0, -100);
    expect(project(point)[0]).toBeCloseTo(x);
    expect(project(point)[1]).toBeCloseTo(y);
    const zoomed = board.getTransform();
    expect(zoomed.zoom).toBeGreaterThan(start.zoom);
    key('t');
    const overhead = camera.matrixWorld.clone();
    portal.setTableHeight(0);
    portal.update(0.016);
    expect(camera.matrixWorld.equals(overhead)).toBe(true);
    key('t');
    expect(camera.matrixWorld.equals(original)).toBe(true);
    portal.setThrowView(true);
    portal.update(0.016);
    const throwing = camera.matrixWorld.clone();
    portal.setTableHeight(height);
    portal.update(0.016);
    expect(camera.matrixWorld.equals(throwing)).toBe(true);
    portal.setThrowView(false);
    portal.update(0.016);
    expect(camera.matrixWorld.equals(adjusted)).toBe(true);
    expect(board.getTransform()).toEqual(zoomed);
    expect(handlers.select).not.toHaveBeenCalled();
  },
);

it('limits height changes at a low seat and preserves the authored view at Default (#679)', () => {
  const { portal, camera, anchor } = table(false, 1.2);
  expect(anchor.rotation.x).toBeCloseTo(0);
  portal.setTableHeight(1);
  portal.update(0.016);
  expect(camera.position.y).toBeCloseTo(1.14);
  expect(anchor.rotation.x).toBeGreaterThan(0);
  portal.setTableHeight(0);
  portal.update(0.016);
  expect(camera.position.y).toBeCloseTo(1.2);
  expect(anchor.rotation.x).toBeCloseTo(0);
});

it('keeps a raised table above the minimum viewing angle and restores the prior tilt (#679)', () => {
  const { portal, camera, anchor, key, disable } = table();
  for (let i = 0; i < 12; i++) key('pagedown');
  const original = anchor.rotation.x;
  portal.setTableHeight(1);
  portal.update(0.016);
  const elevation = Math.atan2(camera.position.y - 0.8, 2.15);
  expect(((elevation + anchor.rotation.x) * 180) / Math.PI).toBeCloseTo(12.8);
  expect(anchor.rotation.x).toBeGreaterThan(original);
  portal.setTableHeight(0);
  portal.update(0.016);
  expect(anchor.rotation.x).toBeCloseTo(original);
  // Adjusting tilt at the lower height can take it beyond the default seat's limits.
  portal.setTableHeight(-1);
  portal.update(0.016);
  key('pagedown');
  expect(anchor.rotation.x).toBeLessThan(original);
  portal.setTableHeight(0);
  portal.update(0.016);
  expect(anchor.rotation.x).toBeCloseTo(original);
  disable();
  portal.suspend(true);
  camera.position.set(4, 1.4, -2);
  portal.setTableHeight(-1);
  portal.update(0.016);
  expect(camera.position.toArray()).toEqual([4, 1.4, -2]);
  expect(anchor.rotation.x).toBe(0);
});

it('drags and scales the ground under the cursor without moving the seat or clicking on a return drag', () => {
  const { board, camera, handlers, send, project } = table();
  const seat = camera.matrixWorld.clone();
  const point = new Vector3(0.9, 0, 0.4);
  const [x, y] = project(point);
  send('pointerdown', x, y);
  send('pointermove', x + 90, y);
  expect(project(point)[0]).toBeCloseTo(x + 90);
  send('pointermove', x, y);
  send('pointerup', x, y);
  expect(handlers.select).not.toHaveBeenCalled();
  const before = board.getTransform().zoom;
  send('wheel', x, y, 0, -100);
  expect(board.getTransform().zoom).toBeCloseTo(before * Math.exp(0.212));
  expect(project(point)[0]).toBeCloseTo(x);
  expect(project(point)[1]).toBeCloseTo(y);
  expect(camera.matrixWorld.equals(seat)).toBe(true);
  send('pointerdown', x, y);
  send('pointerup', x, y);
  expect(handlers.select).toHaveBeenCalledOnce();
});

it('keeps click jitter still and cancels a press when another input moves the map', () => {
  const { board, handlers, send, key } = table();
  const home = board.getTransform();
  send('pointerdown', 680, 399);
  send('pointermove', 684, 402);
  send('pointerup', 684, 402);
  expect(board.getTransform()).toEqual(home);
  expect(handlers.select).toHaveBeenCalledOnce();
  send('pointerdown', 680, 399);
  send('wheel', 680, 399, 0, 160);
  send('pointerup', 680, 399);
  send('pointerdown', 680, 399);
  key('t');
  send('pointerup', 680, 399);
  expect(handlers.select).toHaveBeenCalledOnce();
});

it('turns around a visible raised face and ignores a hidden roof above it', () => {
  const { board, camera, anchor, handlers, send, project, key } = table();
  key('pageup');
  const face = new Mesh(new BoxGeometry(1, 2, 0.4), new MeshBasicMaterial());
  face.position.set(2, 1, 0);
  const roof = new Mesh(new BoxGeometry(10, 4, 6), new MeshBasicMaterial());
  roof.visible = false;
  board.mapFrame.add(face, roof);
  anchor.updateMatrixWorld(true);
  const seat = camera.matrixWorld.clone();
  const point = new Vector3(2, 1.4, 0.2);
  const [x, y] = project(point);
  send('pointerdown', x, y, 2);
  send('pointermove', x + 100, y, 2);
  send('pointerup', x + 100, y, 2);
  expect(board.getTransform().yaw).toBeCloseTo(0.655);
  expect(project(point)[0]).toBeCloseTo(x);
  expect(project(point)[1]).toBeCloseTo(y);
  expect(camera.matrixWorld.equals(seat)).toBe(true);
  expect(handlers.cancel).not.toHaveBeenCalled();
});

it('tilts the diorama with Shift drag without displacing the seat or breaking pan and zoom', () => {
  const { board, camera, anchor, key, send, portal, project, handlers } = table();
  const pose = camera.matrixWorld.clone();
  const lens = camera.projectionMatrix.clone();
  const mask = board.portalMask!.matrixWorld.clone();
  const point = new Vector3(0.9, 0, 0.4);
  const flat = project(point);
  send('pointerdown', 560, 440, 0, 0, true);
  send('pointermove', 560, 510, 0, 0, true);
  send('pointerup', 560, 510, 0, 0, true);
  const pitch = (70 * 0.173 * Math.PI) / 180;
  expect(anchor.rotation.x).toBeCloseTo(pitch);
  expect(handlers.select).not.toHaveBeenCalled();
  expect(camera.matrixWorld.equals(pose)).toBe(true);
  expect(camera.projectionMatrix.equals(lens)).toBe(true);
  expect(board.portalMask!.matrixWorld.equals(mask)).toBe(true);
  const [x, y] = project(point);
  expect(y).not.toBeCloseTo(flat[1]);
  send('pointerdown', x, y);
  send('pointermove', x + 20, y - 20);
  send('pointerup', x + 20, y - 20);
  expect(project(point)[0]).toBeCloseTo(x + 20);
  expect(project(point)[1]).toBeCloseTo(y - 20);
  send('wheel', x + 20, y - 20, 0, -120);
  expect(project(point)[0]).toBeCloseTo(x + 20);
  expect(project(point)[1]).toBeCloseTo(y - 20);
  portal.suspend(true);
  expect(anchor.rotation.x).toBe(0);
  portal.update(0.016);
  expect(anchor.rotation.x).toBeCloseTo(pitch);
  key('home');
  expect(anchor.rotation.x).toBeCloseTo(0);
  expect(camera.matrixWorld.equals(pose)).toBe(true);
});

it('fits overhead beside the panel and tilts only the world in either view', () => {
  const { board, camera, anchor, key, send, portal } = table();
  const home = camera.position.clone();
  key('pageup');
  const pitch = anchor.rotation.x;
  expect(pitch).toBeGreaterThan(0);
  key('t');
  const top = camera.matrixWorld.clone();
  expect(anchor.rotation.x).toBeCloseTo(0);
  send('pointerdown', 560, 440, 2);
  send('pointermove', 560, 370, 2);
  send('pointerup', 560, 370, 2);
  expect(anchor.rotation.x).toBeLessThan(0);
  expect(camera.matrixWorld.equals(top)).toBe(true);
  const map = board.getTransform();
  const center = new Vector3(0, 0.8, 0).project(camera);
  expect(center.x).toBeCloseTo(-0.35);
  expect(center.y).toBeCloseTo(-0.08);
  for (const aspect of [1.5, 2, 0.9]) {
    camera.aspect = aspect;
    portal.update(0.016);
    const right = new Vector3(1.2, 0.8, 0).project(camera);
    const up = new Vector3(0, 0.8, -1.2).project(camera);
    expect(right.x).toBeLessThan(0.3);
    expect(up.y).toBeLessThan(0.84);
    expect(Math.max((right.x - center.x) / 0.65, (up.y - center.y) / 0.92)).toBeCloseTo(0.97);
  }
  key('t');
  expect(anchor.rotation.x).toBeCloseTo(pitch);
  expect(camera.position.distanceTo(home)).toBeLessThan(1e-8);
  expect(board.getTransform()).toEqual(map);
  portal.detach();
  expect(anchor.rotation.x).toBe(0);
});

it('lets focused panels scroll even with the fallback board shortcuts installed (#709)', () => {
  let inside = true;
  const target = Object.assign(new EventTarget(), {
    closest: (selector: string) => (inside && selector === '[data-adventure-panel]' ? {} : null),
  });
  vi.stubGlobal('window', target);
  const board = vi.fn();
  const keys = new KeyboardShortcuts({
    board,
    toggle: vi.fn(),
    cancel: vi.fn(),
    ignore: panelNavigationKey,
  });
  const down = () =>
    target.dispatchEvent(
      Object.assign(new Event('keydown', { cancelable: true }), { key: 'ArrowDown' }),
    );
  try {
    expect(down()).toBe(true);
    expect(board).not.toHaveBeenCalled();
    inside = false;
    expect(down()).toBe(false);
    expect(board).toHaveBeenCalledWith(expect.objectContaining({ kind: 'pan' }));
  } finally {
    keys.dispose();
  }
});

it.each(['[data-adventure-panel]', '[data-scroll-panel]'])(
  'leaves %s scrolling to the keyboard without sliding or tilting the board (#709, #729)',
  (panel) => {
    const { board, portal, anchor, key } = table();
    key('PageUp');
    const pitch = anchor.rotation.x;
    expect(pitch).toBeGreaterThan(0);
    const start = board.getTransform();
    let inside = true;
    Object.assign(window, {
      closest: (selector: string) => (inside && selector === panel ? {} : null),
    });
    for (const name of ['ArrowDown', 'ArrowLeft', 'PageUp', 'PageDown', 'Home']) {
      const event = Object.assign(new Event('keydown', { cancelable: true }), { key: name });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
      portal.update(0.1);
      expect(board.getTransform()).toEqual(start);
      expect(anchor.rotation.x).toBeCloseTo(pitch, 10);
    }
    inside = false;
    key('Home');
    expect(anchor.rotation.x).toBeCloseTo(0, 10);
  },
);

it('does not leak held keys or drag input through a change of camera owner', () => {
  const { board, camera, key, send, portal, disable } = table();
  key('e');
  portal.update(0.1);
  expect(board.getTransform().yaw).toBeCloseTo(0.174);
  send('pointerdown', 610, 420);
  disable();
  portal.suspend();
  const before = board.getTransform();
  send('pointermove', 800, 560);
  send('wheel', 400, 460, 0, 100);
  key('t');
  portal.update(0.1);
  expect(camera.position.y).toBeCloseTo(1.66);
  expect(board.getTransform()).toEqual(before);
});

it('reserves a miniature drag without panning, releases on cancel and leaves modified drags to the board', () => {
  const { send, board, handlers } = table(true);
  const before = board.getTransform();
  send('pointerdown', 400, 420);
  send('pointermove', 480, 425);
  send('pointerup', 480, 425);
  expect(handlers.drop).toHaveBeenCalledOnce();
  expect(handlers.select).not.toHaveBeenCalled();
  expect(board.getTransform()).toEqual(before);
  send('pointerdown', 400, 420);
  send('pointermove', 480, 425);
  send('pointercancel', 480, 425);
  send('pointerup', 480, 425);
  expect(handlers.cancelDrag).toHaveBeenCalledOnce();
  expect(handlers.drop).toHaveBeenCalledOnce();
  send('pointerdown', 400, 420, 0, 0, true);
  send('pointermove', 500, 420, 0, 0, true);
  send('pointerup', 500, 420, 0, 0, true);
  expect(board.getTransform()).not.toEqual(before);
  expect(handlers.drop).toHaveBeenCalledOnce();
});
