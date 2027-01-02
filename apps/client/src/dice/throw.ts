import { MINIATURE_SCALE, type ThrowFloor } from './floor';
import {
  DEFAULT_TABLE,
  DEFAULT_GESTURE,
  throwFromGesture,
  type GestureSample,
  DiceTable,
  createD10,
  createDie,
  groupThrows,
  initPhysics,
  planGroupRoll,
  randomThrow,
  splitPercentile,
  vec,
  visualOrientation,
  type DieRequest,
} from '@btb/dice';
import type { CombatDice } from '@btb/protocol';
import type { TabletopScene } from '@btb/rendering';
import {
  CanvasTexture,
  CircleGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  type Camera,
  type WebGLRenderer,
} from 'three';
import type { DiceWork, DisplayDice, ThrowAnimation } from '../app/glass-roll';
import { CRIMSON, IVORY, createDieMesh } from './die-mesh';

const EDGE = 0.2; // metres from the centre to a flat edge, independent of map scale
const tray = {
  ...DEFAULT_TABLE.tray,
  outline: 'octagon' as const,
  width: EDGE * 2,
  depth: EDGE * 2,
};

/** Savage Attacker, SRD p. 87. The log keeps one complete weapon set first,
 * then any separate damage dice. Match the entire sequence so repeated faces
 * cannot mark both sets. For identical sets the session keeps the first. */
function weaponSets(result: CombatDice) {
  const n = result.savageSetSize;
  if (
    !n ||
    result.rawDice.length < 2 * n ||
    result.kept.length < n ||
    result.rawDice.slice(0, 2 * n).some((d) => d.sides === 100)
  )
    return undefined;
  const matches = (start: number) =>
    result.rawDice.slice(start, start + n).every((d, i) => d.value === result.kept[i]);
  const winner = matches(0) ? 'A' : matches(n) ? 'B' : undefined;
  return winner ? { n, winner } : undefined;
}

/** An Advantage or Disadvantage pair can be followed by bonus dice.
 * Require the whole committed sequence, including each trailing face,
 * before marking either d20. Never infer a kept die from the total. */
function d20Choice({ rawDice, kept, savageSetSize }: CombatDice) {
  const [a, b, ...extra] = rawDice;
  if (
    savageSetSize ||
    a?.sides !== 20 ||
    b?.sides !== 20 ||
    kept.length !== 1 + extra.length ||
    (kept[0] !== a.value && kept[0] !== b.value) ||
    extra.some((d, i) => d.sides === 20 || d.sides === 100 || d.value !== kept[i + 1])
  )
    return;
  return { face: kept[0], tie: a.value === b.value };
}

function dieStyle(set: string | undefined, index: number) {
  return (set ? set === 'A' : index % 2 === 0) ? IVORY : CRIMSON;
}

/** The 65 mm margin fits the release circle plus the outer die
 * radius even for eight of the largest standard dice. */
export function cupRelease(samples: readonly GestureSample[], random: () => number) {
  return throwFromGesture(samples, samples.at(-1)?.t ?? 0, tray, random, {
    ...DEFAULT_GESTURE,
    wallMargin: 0.065,
    maxSpeed: 1.6,
  });
}

export function* planThrowSteps(
  result: DisplayDice,
  random: () => number,
  floor?: ThrowFloor,
  gesture?: readonly GestureSample[],
  work?: DiceWork,
) {
  const requests = result.rawDice.flatMap(({ sides, value }): DieRequest[] => {
    if (sides !== 100) return [{ shape: createDie(`d${sides}`), target: value }];
    const { tens, units } = splitPercentile(value);
    return [
      { shape: createDie('d%'), target: tens },
      { shape: createD10({ zero: 0 }), target: units },
    ];
  });
  if (requests.length > (floor ? 4 : 8)) throw new Error('Dice group too large for this surface');
  // Human dice keep their dimensions. Move the containment walls inward to
  // the safe patch in the map rather than shrinking the dice to fit the room.
  const size = floor ? floor.side / MINIATURE_SCALE : 0;
  const surface = floor
    ? { ...DEFAULT_TABLE.tray, width: size, depth: size, containmentHeight: 0.052 }
    : tray;
  const table = new DiceTable({ ...DEFAULT_TABLE, tray: surface });
  try {
    // Start below the hall camera's near cut. Only the toss varies, never the result.
    const toss = randomThrow(tray, random, 1.15);
    const release = floor
      ? {
          ...toss,
          position: vec(requests.length === 1 ? -size * 0.12 : 0, 0.033, 0),
          linearVelocity: vec(toss.linearVelocity.x * 0.46, 0.09, toss.linearVelocity.z * 0.6),
        }
      : gesture?.length
        ? cupRelease(gesture, random).params
        : { ...toss, position: vec(-0.108, 0.068, toss.position.z) };
    const throws = groupThrows(
      release,
      requests.map((r) => r.shape),
      random,
    );
    // planGroupRoll yields only inside the simulation with one dynamic
    // body for each expanded request. Attempts never overlap.
    if (work) {
      work.bodies = requests.length;
      work.peak = requests.length;
    }
    const plan = yield* planGroupRoll(table, requests, throws);
    const choice = d20Choice(result);
    const sets = weaponSets(result);
    return plan.dice.map((die, i) => {
      const set = sets && i < 2 * sets.n ? (i < sets.n ? 'A' : 'B') : undefined;
      const kept = sets ? set === sets.winner : !!choice && i < 2 && die.target === choice.face;
      const tie = !!choice && i < 2 && choice.tie;
      return {
        ...die,
        kept,
        tie,
        set,
        caption:
          result.bane && i === result.rawDice.length - 1
            ? 'BANE −d4'
            : i === result.mindIndex
              ? 'MIND d10'
              : set
                ? kept
                  ? set + ' KEPT'
                  : 'SET ' + set
                : tie
                  ? 'TIE'
                  : kept
                    ? 'KEPT'
                    : choice && i >= 2
                      ? 'BONUS ' + die.shape.name
                      : die.shape.name,
      };
    });
  } finally {
    if (work) work.bodies = 0;
    table.dispose();
  }
}

/** The synchronous path is for deterministic trajectory checks. */
export function planThrow(...args: Parameters<typeof planThrowSteps>) {
  const steps = planThrowSteps(...args);
  for (;;) {
    const result = steps.next();
    if (result.done) return result.value;
  }
}

interface FrameClock {
  now(): number;
  request(callback: () => void): number;
  cancel(id: number): void;
}
const browserClock: FrameClock = {
  now: () => performance.now(),
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
};

/** Run complete physics slices until the next frame is due. Every slice
 * resumes one simulation. A hidden tab may never receive another frame,
 * so abort must unwind the generator and dispose its table immediately. */
export function planInFrames<T>(
  steps: Generator<void, T[], void>,
  signal: AbortSignal,
  clock: FrameClock = browserClock,
  work?: DiceWork,
): Promise<T[]> {
  return new Promise((resolve, reject) => {
    let frame: number | undefined;
    function stop(reason: unknown) {
      signal.removeEventListener('abort', aborted);
      if (frame !== undefined) clock.cancel(frame);
      try {
        steps.return([]);
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Dice cleanup failed', { cause: error }));
        return;
      }
      reject(
        reason instanceof Error ? reason : new Error('Dice planning failed', { cause: reason }),
      );
    }
    function aborted() {
      stop(new Error('Dice planning canceled'));
    }
    function run() {
      if (signal.aborted) return;
      frame = undefined;
      try {
        const start = clock.now();
        const until = start + 4;
        let now: number;
        do {
          const result = steps.next();
          if (result.done) {
            if (work) work.ms += clock.now() - start;
            signal.removeEventListener('abort', aborted);
            resolve(result.value);
            return;
          }
          now = clock.now();
        } while (now < until);
        if (work) work.ms += now - start;
        frame = clock.request(run);
      } catch (error) {
        stop(error);
      }
    }
    if (signal.aborted) return aborted();
    signal.addEventListener('abort', aborted, { once: true });
    run();
  });
}

/** A d20 face can be just a few pixels wide. Show the raw dice together on a clear
 * strip of glass, in throw order, with the same colours and kept markers as the meshes. */
export function readoutGrid(count: number) {
  const rows = count > 4 ? 2 : 1;
  const columns = Math.ceil(count / rows);
  return { columns, rows, width: 0.055 * columns, height: 0.023 * rows };
}

function readout(plan: ReturnType<typeof planThrow>) {
  const canvas = document.createElement('canvas');
  const { columns, rows, width, height } = readoutGrid(plan.length);
  canvas.width = 260 * columns;
  canvas.height = 110 * rows;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  plan.forEach(({ shape, target, kept, set, caption }, i) => {
    const style = dieStyle(set, i);
    const row = Math.floor(i / columns);
    const length = Math.min(columns, plan.length - row * columns);
    const x = (i % columns) * 260 + (columns - length) * 130;
    ctx.save();
    ctx.translate(0, row * 110);
    ctx.beginPath();
    ctx.roundRect(x + 7, 5, 246, 100, 28);
    ctx.fillStyle = style.body;
    ctx.fill();
    ctx.strokeStyle = kept ? '#ffd363' : '#47362b';
    ctx.lineWidth = kept ? 10 : 5;
    ctx.stroke();
    ctx.fillStyle = style.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 34px system-ui';
    ctx.fillText(caption, x + 74, 54, 120);
    ctx.font = 'bold 70px Georgia';
    const value = shape.name === 'd%' && target === 0 ? '00' : String(target);
    ctx.fillText(value, x + 181, 56);
    ctx.restore();
  });
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  const strip = new Mesh(
    new PlaneGeometry(width, height),
    new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  strip.rotation.x = -Math.PI / 2;
  strip.renderOrder = 1;
  const ends = plan.map(({ trajectory, shape }) => ({
    point: trajectory.pose(trajectory.frames - 1).position,
    radius: shape.circumradius * 1.26,
  }));
  // Prefer the near edge and allow space for both rows and any kept rings.
  const distance = (z: number) =>
    Math.min(
      ...ends.map(
        ({ point, radius }) =>
          Math.hypot(
            Math.max(0, Math.abs(point.x) - width / 2),
            Math.max(0, Math.abs(z - point.z) - height / 2),
          ) - radius,
      ),
    );
  strip.position.z = [0.14, -0.14, 0.105, -0.105, 0.07, -0.07, 0.035, -0.035, 0].reduce(
    (best, z) => (distance(best) >= 0.008 || distance(best) >= distance(z) ? best : z),
  );
  return strip;
}

/** A second pass in the same frame. Keep the main scene's color and counters.
 * Only a tabletop throw needs fresh depth above the glass. */
export function renderDicePass(
  renderer: WebGLRenderer,
  overlay: Scene,
  camera: Camera,
  onGlass: boolean,
) {
  const { autoClear, info } = renderer;
  const { autoReset } = info;
  try {
    renderer.autoClear = false;
    info.autoReset = false;
    if (onGlass) renderer.clearDepth();
    renderer.render(overlay, camera);
  } finally {
    info.autoReset = autoReset;
    renderer.autoClear = autoClear;
  }
}

/** The hall renders above the portal. First person keeps the scene's depth buffer. */
export async function prepareThrow(
  result: DisplayDice,
  renderer: WebGLRenderer,
  table: TabletopScene,
  signal: AbortSignal,
  walk?: { floor: ThrowFloor; valid: () => boolean },
  gesture?: readonly GestureSample[],
  work?: DiceWork,
): Promise<ThrowAnimation> {
  await initPhysics();
  if (walk && !walk.valid()) throw new Error('Throw surface changed');
  const plan = await planInFrames(
    planThrowSteps(result, Math.random, walk?.floor, gesture, work),
    signal,
    browserClock,
    work,
  );
  signal.throwIfAborted();
  if (walk && !walk.valid()) throw new Error('Throw surface changed');
  const overlay = new Scene();
  const light = new DirectionalLight(0xffefd6, 2.2);
  light.position.set(-2, 5, 2);
  const frame = new Group();
  overlay.add(frame, light, new HemisphereLight(0xfff9eb, 0xbca897, 1.65));
  const radius = EDGE / Math.cos(Math.PI / 8);
  const surfaces: Mesh<CircleGeometry | RingGeometry, MeshBasicMaterial>[] = [];
  function flat(geometry: CircleGeometry | RingGeometry, color: number, opacity: number) {
    const mesh = new Mesh(
      geometry,
      new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
    );
    mesh.rotation.x = -Math.PI / 2;
    surfaces.push(mesh);
    frame.add(mesh);
    return mesh;
  }
  if (!walk) {
    flat(new CircleGeometry(radius, 8, Math.PI / 8), 0x07171e, 0.27);
    flat(new RingGeometry(radius - 0.0015, radius, 8, 1, Math.PI / 8), 0xffd586, 0.9);
  }
  const parts = plan.map((die, i) => {
    const mesh = createDieMesh(die.shape, dieStyle(die.set, i));
    frame.add(mesh);
    const r = die.shape.circumradius;
    const shadow = flat(new CircleGeometry(r, 32), 0x090805, 0.6);
    const ring = die.kept ? flat(new RingGeometry(r * 1.08, r * 1.26, 48), 0xffd363, 1) : undefined;
    return { die, mesh, shadow, ring };
  });
  const duration = Math.max(...plan.map((d) => d.trajectory.duration));
  const strip = readout(plan);
  frame.add(strip);
  let camera = table.camera;
  if (walk) {
    // Keep the lens at the miniature's eye. A temporary camera frames the
    // landing beside the panel without disturbing the player's own look.
    camera = table.camera.clone();
    const map = table.board.mapFrame;
    map.updateWorldMatrix(true, false);
    const scale = map.getWorldScale(new Vector3()).x;
    const { x, z } = walk.floor;
    frame.position.copy(map.localToWorld(new Vector3(x, 0, z)));
    map.getWorldQuaternion(frame.quaternion);
    frame.scale.setScalar(scale * MINIATURE_SCALE);
    camera.lookAt(map.localToWorld(new Vector3(x, 0.7, z)));
    camera.fov = 84;
    camera.updateProjectionMatrix();
    const compact = window.innerWidth <= 760;
    const visible = compact ? 1 : 1 - Math.min(450 / window.innerWidth, 0.46);
    camera.projectionMatrix.elements[8] = 1 - visible;
    camera.projectionMatrix.elements[9] = compact ? -0.33 : 0;
    camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    camera.updateMatrixWorld();
    // The raw values are a readout, never a second roll or chat entry.
    // Keep them facing the eye even when the physical top faces are oblique.
    frame.remove(strip);
    overlay.add(strip);
    strip.material.depthTest = false;
    strip.renderOrder = 10;
    const d = camera.near * 3;
    const height = 2 * d * Math.tan((camera.fov * Math.PI) / 360);
    const stripScale = Math.min(height * 3.0, height * camera.aspect * visible * 3.6);
    strip.scale.setScalar(stripScale);
    strip.quaternion.copy(camera.quaternion);
    strip.position.copy(camera.localToWorld(new Vector3(0, height * (compact ? 0.13 : 0.26), -d)));
  }
  let time = 0;
  return {
    ...(walk ? { camera, valid: walk.valid } : {}),
    draw(dt) {
      const portal = table.worldPresentation?.manifest.hall.portal;
      if (!portal) return false;
      if (!walk) {
        frame.position.set(...portal.center);
        frame.scale.setScalar(portal.apothem / EDGE);
      }
      strip.visible = time >= duration;
      for (const { die, mesh, shadow, ring } of parts) {
        const pose = die.trajectory.sample(time);
        const { x, y, z } = pose.position;
        const q = visualOrientation(pose.orientation, die.symmetry);
        mesh.position.set(x, y, z);
        mesh.quaternion.set(q.x, q.y, q.z, q.w);
        shadow.position.set(x, 0.0001, z);
        shadow.material.opacity = Math.min(0.65, 0.006 / y);
        if (ring) {
          ring.visible = time >= duration;
          ring.position.set(x, 0.0002, z);
        }
      }
      renderDicePass(renderer, overlay, camera, !walk);
      time += dt;
      return time < duration + 2.5;
    },
    dispose() {
      for (const mesh of [strip, ...surfaces, ...parts.map((part) => part.mesh)]) {
        mesh.material.map?.dispose();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  };
}
