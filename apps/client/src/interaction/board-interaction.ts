import type { PointerIntentHandlers, PointerSource } from '@btb/input';
import type { CreatureView, PlayerView } from '@btb/protocol';
import type { BoardPick, BoardView } from '@btb/rendering';
import { firstRiskStep, movementPreview, routePrice } from './movement-preview';
import {
  cellKey,
  gridMapFromView,
  isFloor,
  type GridCell,
  type GridMap,
  type PathResult,
} from '@btb/spatial';
import type { UiState, CombatModel } from '@btb/ui';
import { Raycaster, type Ray } from 'three';
import type { GameClient } from '../net/game-client';
import { stairDestination, COMBAT_STAIRS, isCombatExit } from '../walk/stair-step';

/**
 * Selecting miniatures, previewing paths and requesting moves; pointing at a visible door or
 * feature names it, and clicking it chooses it as a target of the next action (the same as its
 * target chip; a second click lets it go). Which door the player means, walking up to it and
 * opening it stay with the session. Path previews run the same pathfinding
 * and occupancy rules on the projected board. The session checks the actual route.
 */
export class BoardInteraction implements PointerIntentHandlers {
  private readonly raycaster = new Raycaster();
  private map: GridMap | undefined;
  private drag?:
    | {
        id: string;
        board: string;
        session: string;
        x: number;
        z: number;
        turn: number | undefined;
        shifting: CombatModel['shifting']['value'];
      }
    | undefined;
  private mapKey = '';
  private mapSource: PlayerView['location']['map'] | undefined;
  private pointer = { x: 0, y: 0 };

  constructor(
    private readonly board: BoardView,
    private readonly ui: UiState,
    private readonly client: GameClient,
    /** Toggles an object as a target of the action being written (the play model's chips). */
    private readonly toggleTarget: (objectId: string) => void,
    private readonly attackFoe?: (targetId: string) => void,
    private readonly canDrag: () => boolean = () => true,
    private readonly shift?: Pick<CombatModel, 'shifting' | 'chooseShift'>,
  ) {
    window.addEventListener(
      'pointermove',
      (event) => {
        this.pointer = { x: event.clientX, y: event.clientY };
      },
      true,
    );
  }

  beginDrag(ray: Ray): boolean {
    const view = this.ui.view.value;
    if (!view || view.attention || !this.canDrag()) return false;
    const pick = this.pick(ray);
    if (pick?.kind !== 'creature') return false;
    const actor = view.creatures.find(
      (c) => c.entityId === pick.entityId && c.controlledBy === view.you.playerId,
    );
    if (!actor || actor.down || !view.you.characterIds.includes(actor.entityId)) return false;
    if (
      view.encounter &&
      (view.encounter.turn?.creatureId !== actor.entityId || view.encounter.roll)
    )
      return false;
    if (view.you.characterIds[0] !== actor.entityId) this.client.focusCharacter(actor.entityId);
    this.setSelected(actor.entityId);
    this.drag = {
      id: actor.entityId,
      board: view.location.id,
      session: view.sessionId,
      x: actor.position.x,
      z: actor.position.z,
      turn: view.encounter?.turn?.turnId,
      shifting: this.shift?.shifting.value ?? false,
    };
    return true;
  }

  cancelDrag(): void {
    this.drag = undefined;
    this.ui.tooltip.value = null;
    this.board.setHover(null, true);
    this.board.setPathPreview(null, true);
  }

  drop(ray: Ray): void {
    const drag = this.drag;
    this.cancelDrag();
    const view = this.ui.view.value;
    if (
      !drag ||
      !view ||
      !this.canDrag() ||
      view.attention ||
      view.sessionId !== drag.session ||
      view.location.id !== drag.board ||
      drag.shifting !== (this.shift?.shifting.value ?? false) ||
      view.encounter?.turn?.turnId !== drag.turn
    )
      return;
    const actor = this.selectedCreature(view);
    if (
      !actor ||
      actor.entityId !== drag.id ||
      actor.position.x !== drag.x ||
      actor.position.z !== drag.z
    )
      return;
    const pick = this.pick(ray);
    if (pick?.kind !== 'cell' || !pick.cell) return;
    const destination = stairDestination(view, this.mapFor(view), actor, pick.cell);
    // The actual figure never leaves its acknowledged position during a preview.
    this.submitMove(view, actor, destination, true);
  }

  hover(ray: Ray, source: PointerSource): void {
    const view = this.ui.view.value;
    const pick = this.pick(ray);
    this.updateTooltip(view, pick, source);
    this.board.setObjectHover(pick?.kind === 'object' ? pick.objectId : null);
    if (pick?.kind === 'object') {
      this.board.setHover(null, true);
      this.board.setPathPreview(null, true);
      return;
    }
    const selected = this.selectedCreature(view);
    if (!view || view.attention || !selected || !pick) {
      this.board.setHover(pick?.kind === 'cell' ? pick.cell : null, true);
      this.board.setPathPreview(null, true);
      return;
    }
    const cell = pick.cell;
    if (!cell) return;
    const grid = this.mapFor(view);
    const destination = stairDestination(view, grid, selected, cell);
    const exit = isCombatExit(view, grid, destination);
    const path = exit ? null : this.previewPath(view, selected, destination);
    if (exit || path?.crossesMap) {
      this.board.setHover(cell, false);
      this.board.setPathPreview(null, false);
      if (source === 'mouse' && pick.kind === 'cell')
        this.ui.tooltip.value = { text: COMBAT_STAIRS, x: this.pointer.x, y: this.pointer.y };
      return;
    }
    const valid = path?.withinBudget ?? false;
    this.board.setHover(cell, valid);
    this.board.setPathPreview(valid && path ? path.cells : null, valid);
    if (source === 'mouse' && pick.kind === 'cell' && path && view.encounter?.turn) {
      const key = cellKey(cell);
      const slow = grid.difficultTerrain?.has(key);
      const cover = grid.halfCover?.has(key);
      const stronger = grid.threeQuartersCover?.has(key);
      const turn = view.encounter.turn;
      const risky = valid && !this.shift?.shifting.value ? firstRiskStep(turn, path.cells) : 0;
      this.ui.tooltip.value = {
        text:
          (this.shift?.shifting.value === 'withdraw'
            ? 'Withdraw · '
            : this.shift?.shifting.value === 'remarkable-athlete'
              ? 'Remarkable Athlete · '
              : this.shift?.shifting.value
                ? 'Tactical Shift · '
                : '') +
          (slow ? 'Difficult terrain · ' : '') +
          (stronger
            ? 'Three-Quarters Cover across this square · '
            : cover
              ? 'Half Cover across this square · '
              : '') +
          routePrice(path, turn, this.budget(turn), !!this.shift?.shifting.value) +
          (risky === 1
            ? ' · First step may provoke an Opportunity Attack'
            : risky
              ? ' · Step ' + risky + ' may provoke an Opportunity Attack'
              : ''),
        x: this.pointer.x,
        y: this.pointer.y,
      };
    }
  }

  select(ray: Ray, source?: PointerSource | 'aim'): void {
    const view = this.ui.view.value;
    const pick = this.pick(ray);
    if (!view || !pick || (source === 'aim' && pick.kind === 'cell')) return;
    this.ui.inspectedCreatureId.value = null;
    if (this.shift?.shifting.value && pick.kind !== 'cell') {
      this.ui.notify('Choose an open space on the board or cancel the move.');
      return;
    }
    if (pick.kind === 'object') {
      if (view.objects.some((object) => object.id === pick.objectId)) {
        this.toggleTarget(pick.objectId);
      }
      return;
    }
    if (pick.kind === 'creature') {
      const creature = view.creatures.find((c) => c.entityId === pick.entityId);
      // On your turn in a fight, a click on a foe attacks it with the chosen attack (ADR 0035).
      const foe = view.encounter?.combatants.find(
        (c) => c.creatureId === pick.entityId && c.side === 'foes' && c.status === 'fighting',
      );
      if (foe && view.encounter?.turn?.yours && !view.encounter.roll && this.attackFoe) {
        this.attackFoe(foe.creatureId);
        return;
      }
      if (!creature) return;
      if (creature.controlledBy === view.you.playerId) {
        if (view.you.characterIds.length > 1) this.client.focusCharacter(creature.entityId);
        this.setSelected(creature.entityId);
        this.ui.inspectedCreatureId.value = creature.entityId;
        return;
      }
      this.ui.inspectedCreatureId.value = creature.entityId;
      return;
    }
    const selected = this.selectedCreature(view);
    const cell = pick.cell;
    if (!selected || !cell) {
      if (!selected) this.ui.notify('Choose your miniature before moving.');
      return;
    }
    // On the character's own turn in a fight, the move names that turn (ADR 0035); off its turn
    // (or while Initiative is rolled) a combatant does not move at all.
    if (view.attention) {
      return this.refuseMove('Movement is paused until the Game Master finishes.');
    }
    const turn = view.encounter?.turn;
    const fighting = view.encounter?.combatants.some(
      (c) => c.creatureId === selected.entityId && c.status !== 'fled',
    );
    if (fighting && turn?.creatureId !== selected.entityId) {
      return this.refuseMove('In a fight you move on your turn.');
    }
    this.submitMove(view, selected, stairDestination(view, this.mapFor(view), selected, cell));
  }

  private refuseMove(message: string): void {
    this.ui.tooltip.value = null;
    this.board.setPathPreview(null, false);
    this.board.setHover(null, false);
    this.ui.notify(message);
  }

  private submitMove(
    view: PlayerView,
    selected: CreatureView,
    destination: GridCell,
    fromDrag = false,
  ): void {
    if (isCombatExit(view, this.mapFor(view), destination)) {
      return this.refuseMove(COMBAT_STAIRS);
    }
    const turn = view.encounter?.turn;
    this.ui.inspectedCreatureId.value = null;
    if (this.shift?.shifting.value) {
      const action = this.shift.shifting.value;
      const critical = action === 'remarkable-athlete' ? turn?.criticalMove : undefined;
      const withdraw = action === 'withdraw' ? turn?.withdraw : undefined;
      const path = this.previewPath(view, selected, destination);
      if (path?.crossesMap) return this.refuseMove(COMBAT_STAIRS);
      if (
        !turn?.yours ||
        turn.creatureId !== selected.entityId ||
        !(action === 'withdraw'
          ? withdraw
          : action === 'remarkable-athlete'
            ? critical
            : turn.tacticalShiftFeet) ||
        !path?.withinBudget
      ) {
        this.ui.notify('Choose an open space within half your Speed.');
        return;
      }
      this.shift.chooseShift(false);
      this.board.setPathPreview(null, true);
      this.client.submit({
        type: 'CombatAction',
        payload: {
          characterId: selected.entityId,
          turnId: turn.turnId,
          action,
          ...(critical ? { criticalMoveId: critical.id } : {}),
          ...(withdraw ? { withdrawId: withdraw.id } : {}),
          destination,
        },
      });
      return;
    }
    // Re-price the actual click or drop, never a previously hovered route.
    // Exploration clicks, including noncombatants, still go straight to the host.
    const acting = turn?.creatureId === selected.entityId;
    if (acting || fromDrag) {
      if (acting && view.encounter?.roll) return this.refuseMove('Finish the pending roll first.');
      if (acting && !turn?.yours) return this.refuseMove('In a fight you move on your turn.');
      const path = this.previewPath(view, selected, destination);
      if (path?.crossesMap) return this.refuseMove(COMBAT_STAIRS);
      if (!path) return this.refuseMove('Choose an unoccupied space within reach.');
      if (!path.withinBudget && turn)
        return this.refuseMove(routePrice(path, turn, turn.movementLeftFeet, false));
    }
    this.client.submit({
      type: 'MoveCharacter',
      payload: {
        characterId: selected.entityId,
        destination,
        faceTravel: true,
        ...(turn?.creatureId === selected.entityId ? { turnId: turn.turnId } : {}),
      },
    });
    this.board.setPathPreview(null, true);
  }

  cancel(): void {
    this.shift?.chooseShift(false);
    this.drag = undefined;
    this.ui.inspectedCreatureId.value = null;
    this.ui.tooltip.value = null;
    this.setSelected(null);
    this.board.setHover(null, true);
    this.board.setPathPreview(null, true);
    this.board.setObjectHover(null);
  }

  /** Selects one of your miniatures, as a click on it would (your turn in a fight starts so). */
  selectCreature(entityId: string): void {
    this.setSelected(entityId);
  }

  private setSelected(entityId: string | null): void {
    this.ui.selectedCreatureId.value = entityId;
    this.board.setSelected(entityId);
  }

  private pick(ray: Ray): BoardPick | null {
    this.raycaster.ray.copy(ray);
    return this.board.pick(this.raycaster);
  }

  private selectedCreature(view: PlayerView | undefined): CreatureView | undefined {
    const id = this.ui.selectedCreatureId.value;
    if (!view) return undefined;
    const controlled = view.creatures.filter((c) => c.controlledBy === view.you.playerId);
    // Solo exploration needs no preliminary click on a tiny figure. Combat still selects by turn.
    return (
      controlled.find((c) => c.entityId === id) ??
      (!view.encounter
        ? controlled.find((c) => c.entityId === view.you.characterIds[0])
        : undefined)
    );
  }

  private budget(turn: NonNullable<NonNullable<PlayerView['encounter']>['turn']>): number {
    if (this.shift?.shifting.value === 'remarkable-athlete') return turn.criticalMove?.feet ?? 0;
    if (this.shift?.shifting.value === 'withdraw') return turn.withdraw?.feet ?? 0;
    return this.shift?.shifting.value ? (turn.tacticalShiftFeet ?? 0) : turn.movementLeftFeet;
  }

  private previewPath(
    view: PlayerView,
    mover: CreatureView,
    destination: GridCell,
  ): (PathResult & { withinBudget: boolean; crossesMap: boolean }) | null {
    const map = this.mapFor(view);
    if (view.attention || mover.down || view.encounter?.roll || !isFloor(map, destination))
      return null;
    const turn = view.encounter?.turn;
    if (view.encounter && (turn?.creatureId !== mover.entityId || turn.paralyzed)) return null;
    const path = movementPreview(view, mover, map).pathTo(destination);
    if (!path || path.cells.length === 0) return null;
    // The host stops at the first cross-map threshold, even if the pick is beyond it.
    const crossesMap =
      !!turn &&
      !!view.location.stairs?.length &&
      path.cells.some((cell) => isCombatExit(view, map, cell));
    return {
      ...path,
      crossesMap,
      withinBudget: !crossesMap && (!turn || path.costFeet <= this.budget(turn)),
    };
  }

  private mapFor(view: PlayerView): GridMap {
    const key = `${view.sessionId}:${view.location.id}:${view.seq}`;
    // Reconnecting can replace the projection without advancing the sequence.
    if (!this.map || key !== this.mapKey || this.mapSource !== view.location.map) {
      this.map = gridMapFromView(view.location.map);
      this.mapKey = key;
      this.mapSource = view.location.map;
    }
    return this.map;
  }

  private updateTooltip(
    view: PlayerView | undefined,
    pick: BoardPick | null,
    source: PointerSource,
  ): void {
    if (source === 'mouse' && view && pick?.kind === 'object') {
      const object = view.objects.find((candidate) => candidate.id === pick.objectId);
      this.ui.tooltip.value = object
        ? { text: object.name, x: this.pointer.x, y: this.pointer.y }
        : null;
      return;
    }
    if (source === 'mouse' && view && pick?.kind === 'cell') {
      const grid = this.mapFor(view),
        key = cellKey(pick.cell);
      const text = [
        grid.difficultTerrain?.has(key) ? 'Difficult terrain · +5 ft in combat' : '',
        grid.threeQuartersCover?.has(key)
          ? 'Three-Quarters Cover across this square · +5 AC against ranged attacks'
          : grid.halfCover?.has(key)
            ? 'Half Cover across this square · +2 AC against ranged attacks'
            : '',
      ]
        .filter(Boolean)
        .join(' · ');
      this.ui.tooltip.value = text ? { text, x: this.pointer.x, y: this.pointer.y } : null;
      return;
    }
    if (source !== 'mouse' || !view || pick?.kind !== 'creature') {
      this.ui.tooltip.value = null;
      return;
    }
    const creature = view.creatures.find((c) => c.entityId === pick.entityId);
    if (!creature) {
      this.ui.tooltip.value = null;
      return;
    }
    const owner =
      creature.controlledBy === view.you.playerId
        ? ' (yours)'
        : creature.faction === 'hostile'
          ? ' (hostile)'
          : '';
    this.ui.tooltip.value = {
      text: [creature.name + owner, creature.down ? 'Down' : creature.attitude, ...creature.effects]
        .filter(Boolean)
        .join(' · '),
      x: this.pointer.x,
      y: this.pointer.y,
    };
  }
}
