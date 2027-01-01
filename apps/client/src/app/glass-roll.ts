import type { PerspectiveCamera } from 'three';
import type { CombatDice, GameEvent } from '@btb/protocol';
import type { GestureSample } from '@btb/dice';
import type { DieSides } from '@btb/rules';
import type { ViewUpdate } from '../net/game-client';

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
  return slots.length > 0 && physicalDice(slots) <= 4;
}

function diceOf(event: GameEvent): CombatDice | undefined {
  switch (event.type) {
    case 'CheckRolled':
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

/** One invitation to present an already committed roll. No command or log writer here.
 * The projection only preserves the command id for its owner. Never infer a roll from
 * the transcript, the next prompt, a companion's turn or a reconnect snapshot. */
export class GlassRoll {
  private pending: { id: string; gesture?: readonly GestureSample[] } | undefined;
  private loading: Promise<ThrowAnimation> | undefined;
  private animation: ThrowAnimation | undefined;

  constructor(
    private readonly prepare: (
      dice: CombatDice,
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

  receive({ snapshot, events }: Pick<ViewUpdate, 'snapshot' | 'events'>): void {
    if (snapshot) return this.skip();
    if (!this.pending) return;
    for (const event of events) {
      if (event.causedBy !== this.pending.id) continue;
      const dice = diceOf(event);
      if (!dice || dice.method !== 'virtual' || dice.initiatedBy !== 'player') continue;
      const { gesture } = this.pending;
      this.pending = undefined;
      const request = gesture ? this.prepare(dice, gesture) : this.prepare(dice);
      this.loading = request;
      void request.then(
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
      break;
    }
  }

  draw(dt: number): void {
    if (this.animation && !this.animation.draw(dt)) this.skip();
  }

  skip(): void {
    this.pending = undefined;
    this.loading = undefined;
    this.animation?.dispose();
    this.animation = undefined;
  }
}
