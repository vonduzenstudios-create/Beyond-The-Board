import type { PerspectiveCamera } from 'three';
import { recoveryRoll, type CombatDice, type GameEvent, type PlayerView } from '@btb/protocol';
import type { GestureSample } from '@btb/dice';
import type { DieSides } from '@btb/rules';
import type { ViewUpdate } from '../net/game-client';

/** Transient desktop measurements for one throw. Never keep the faces or actor. */
export interface DiceWork {
  bodies: number;
  peak: number;
  ms: number;
}

export function diceWorkSample(work: DiceWork | undefined, playing: boolean) {
  // Playback uses the recorded poses after all dynamic bodies have been removed.
  return work && work.peak && (work.bodies || playing) ? { ...work } : null;
}

export interface ThrowAnimation {
  readonly camera?: PerspectiveCamera;
  readonly valid?: () => boolean;
  draw(dt: number): boolean;
  dispose(): void;
}

export function physicalDice(slots: readonly DieSides[]): number {
  return slots.reduce((count, sides) => count + (sides === 100 ? 2 : 1), 0);
}

/** Keep a group together. Larger pools still have both normal ways to roll. */
export function fitsGlass(slots: readonly DieSides[]): boolean {
  return slots.length > 0 && physicalDice(slots) <= 8;
}

export type DisplayDice = CombatDice & { readonly mindIndex?: number };
function diceOf(event: GameEvent): DisplayDice | undefined {
  switch (event.type) {
    case 'CheckRolled': {
      const p = event.payload;
      if (!p.tacticalMindDie) return p;
      // The committed total already includes this bonus as a modifier.
      // Only the presentation splits it into a separate physical die.
      return {
        ...p,
        rawDice: [...p.rawDice, { sides: 10, value: p.tacticalMindDie }],
        kept: [...p.kept, p.tacticalMindDie],
        modifierTotal: p.modifierTotal - p.tacticalMindDie,
        mindIndex: p.rawDice.length,
      };
    }
    case 'InitiativeRolled':
    case 'CombatHealing':
    case 'AttackRolled':
      return event.payload;
    case 'DamageDealt':
      return event.payload.dice;
    default:
      return undefined;
  }
}

/** Observers can opt in only for a projected public event by a player
 * on this board. Do not infer a roll from the absence of a command id. */
function visibleRoll(event: GameEvent, view: PlayerView) {
  if (!event.watchableRoll || event.causedBy !== undefined) return;
  let actor: string;
  let recoveryDice: CombatDice | undefined;
  switch (event.type) {
    case 'RecoveryChanged':
    case 'SurvivalResolved': {
      const recovery = recoveryRoll(event);
      if (!recovery || !view.creatures.some((c) => c.entityId === event.payload.characterId))
        return;
      actor = recovery.actorId;
      recoveryDice = recovery.dice;
      break;
    }
    case 'CheckRolled':
      actor = event.payload.actorId;
      break;
    case 'InitiativeRolled':
    case 'CombatHealing':
      actor = event.payload.creatureId;
      break;
    case 'AttackRolled':
    case 'DamageDealt':
      if (event.payload.unseen) return;
      actor = event.payload.attackerId;
      break;
    default:
      return;
  }
  const player = view.creatures.find((c) => c.entityId === actor)?.controlledBy;
  if (!player || player === view.you.playerId) return;
  const dice = recoveryDice ?? diceOf(event);
  if (
    dice?.method === 'virtual' &&
    dice.initiatedBy === 'player' &&
    fitsGlass(dice.rawDice.map((d) => d.sides))
  )
    return dice;
  return undefined;
}

/** Present only committed rolls. Command ids are personal and a public
 * invitation is specific to one live update. No command or log writer here. */
export class GlassRoll {
  private pending: { id: string; gesture?: readonly GestureSample[] } | undefined;
  private seen = 0;
  private loading: AbortController | undefined;
  private animation: ThrowAnimation | undefined;
  private work: DiceWork | undefined;

  /** Opt in at the start of preparation. A later panel opening cannot
   * attach to a throw that has already started. */
  measureThrow(): DiceWork {
    this.work = { bodies: 0, peak: 0, ms: 0 };
    return this.work;
  }

  clearMeasurement(): void {
    this.work = undefined;
  }

  get measurement() {
    return diceWorkSample(this.work, this.active);
  }

  constructor(
    private readonly prepare: (
      dice: DisplayDice,
      signal: AbortSignal,
      gesture?: readonly GestureSample[],
    ) => Promise<ThrowAnimation>,
  ) {}

  get active(): boolean {
    return !!this.animation;
  }

  /** The pending command still belongs to this player across a change of
   * perspective. Once the result is known, never start or replay it elsewhere. */
  changePerspective(): void {
    if (this.pending) this.pending = { id: this.pending.id };
    if (this.loading || this.animation) this.skip();
  }

  get camera(): PerspectiveCamera | undefined {
    if (this.animation?.valid && !this.animation.valid()) this.skip();
    return this.animation?.camera;
  }

  expect(id: string, gesture?: readonly GestureSample[]): void {
    this.skip();
    this.pending = { id };
    const samples = gesture?.slice(-32);
    if (
      samples?.length &&
      samples.every(({ x, z, t }) => Number.isFinite(x) && Number.isFinite(z) && Number.isFinite(t))
    ) {
      this.pending.gesture = samples.map(({ x, z, t }) => ({ x, z, t }));
    }
  }

  receive(
    { snapshot, events, view }: Pick<ViewUpdate, 'snapshot' | 'events'> & { view?: PlayerView },
    watch = false,
  ): void {
    if (snapshot) {
      this.seen = view?.seq ?? 0;
      return this.skip();
    }
    const past = this.seen;
    for (const event of events) this.seen = Math.max(this.seen, event.seq ?? 0);
    // Advance even while disabled, skipping or already busy. A batch of
    // damage events may carry the same dice once per target.
    if (!this.pending) {
      if (!watch || !view || this.loading || this.animation) return;
      for (const event of events) {
        if (event.seq <= past) continue;
        const dice = visibleRoll(event, view);
        if (dice) {
          this.play(dice);
          break;
        }
      }
      return;
    }
    for (const event of events) {
      if (event.causedBy !== this.pending.id) continue;
      const dice = diceOf(event);
      if (!dice || dice.method !== 'virtual' || dice.initiatedBy !== 'player') continue;
      const { gesture } = this.pending;
      this.pending = undefined;
      this.play(dice, gesture);
      break;
    }
  }
  private play(dice: DisplayDice, gesture?: readonly GestureSample[]) {
    const request = new AbortController();
    this.loading = request;
    void this.prepare(dice, request.signal, gesture).then(
      (animation) => {
        if (request !== this.loading) return animation.dispose();
        this.loading = undefined;
        this.animation = animation;
      },
      () => {
        // Physics may be unavailable offline. The normal result is already in chat.
        if (request === this.loading) this.skip();
      },
    );
  }

  draw(dt: number): void {
    if (this.animation && !this.animation.draw(dt)) this.skip();
  }

  skip(): void {
    this.clearMeasurement();
    this.pending = undefined;
    this.loading?.abort();
    this.loading = undefined;
    this.animation?.dispose();
    this.animation = undefined;
  }
}
