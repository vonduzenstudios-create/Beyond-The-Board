import type {
  Command,
  CombatDice,
  EncounterOutcome,
  EncounterView,
  PendingCombatRoll,
  PlayerView,
  TranscriptItem,
} from '@btb/protocol';
import { computed, signal, type ReadonlySignal } from '@preact/signals-core';
import { UNITS_PER_CELL } from '@btb/core';
import { footprintCells } from '@btb/rules';
import type { UiState } from './ui-state';

/**
 * The fight as the combat panel shows it (ADR 0035): Initiative order with how hurt everyone
 * looks, whose turn it is, your attacks and the buttons for your turn. The session decides every
 * outcome; this only offers choices and sends them. DOM-free, like the play model.
 */

/** A command as the model sends it: the client adds the id. */
type CommandInput = Command extends infer C ? (C extends Command ? Omit<C, 'id'> : never) : never;

export interface CombatOrder {
  readonly kind: 'combat';
  readonly label: string;
  /** Missing when the player must choose a target or wait. Never send a guess. */
  readonly command?: Extract<
    CommandInput,
    { type: 'CombatAttack' | 'CombatDash' | 'EndTurn' | 'StartEncounter' }
  >;
}

/** Short direct orders use the same turn-bound commands as the buttons. No
 * partial matches on questions, dialogue, negation or compound requests. */
export function combatOrder(
  text: string,
  view: PlayerView,
  selected?: string,
): CombatOrder | undefined {
  const line = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[.!]$/, '')
    .replace(/^i /, '');
  const fight = view.encounter;
  if (!fight) {
    const actor = view.creatures.find((c) => view.you.characterIds.includes(c.entityId) && !c.down);
    if (
      actor &&
      /^(?:roll initiative|start combat)$/.test(line) &&
      view.creatures.some((c) => c.faction === 'hostile' && !c.down)
    )
      return {
        kind: 'combat',
        label: 'Roll initiative',
        command: { type: 'StartEncounter', payload: { characterId: actor.entityId } },
      };
    return;
  }
  const dash = /^(?:dash|(?:take|use) (?:the )?dash action)$/.test(line);
  const end = /^end (?:my |the )?turn$/.test(line);
  const attack =
    /^(attack|shoot|stab|strike|hit) (?:the )?(?:(nearest|closest) )?([\p{L}\d #·'-]+?)(?: with (?:my |the )?([\p{L} '-]+))?$/u.exec(
      line,
    );
  if (
    attack &&
    /\b(?:if|when|unless|then|after|before|and|or|not|without|until|instead)\b/.test(line)
  )
    return;
  if (!dash && !end && !attack) return;
  const wait = (label: string): CombatOrder => ({ kind: 'combat', label });
  const turn = fight.turn;
  if (fight.roll) return wait('Finish the pending roll first.');
  if (!turn?.yours) return wait('Wait for your turn.');
  const payload = { characterId: turn.creatureId, turnId: turn.turnId };
  if (end) return { kind: 'combat', label: 'End turn', command: { type: 'EndTurn', payload } };
  if (dash)
    return turn.actionUsed
      ? wait('Action spent. Move or end your turn.')
      : { kind: 'combat', label: 'Dash', command: { type: 'CombatDash', payload } };
  if (!attack) return;
  const [, verb, nearest, subject, weapon] = attack;
  const slot = /^(?:(.+?) (?:in )?)??(?:slot |#|· ?)?(\d+)$/.exec(subject!);
  const noun = slot ? slot[1] : subject;
  const targets = fight.combatants.flatMap((c, index) => {
    if (c.side !== 'foes' || c.status !== 'fighting') return [];
    const creature = view.creatures.find((v) => v.entityId === c.creatureId);
    if (!creature) return [];
    const name = creature.name.toLowerCase();
    if (
      noun &&
      !['it', 'foe', 'enemy'].includes(noun) &&
      name !== noun &&
      !name.endsWith(' ' + noun)
    )
      return [];
    return [{ creature, number: index + 1 }];
  });
  if (!targets.length && noun) return;
  let matches = targets;
  if (nearest) {
    const actor = view.creatures.find((c) => c.entityId === turn.creatureId);
    // For larger footprints let the player select a slot. Distances are
    // only for identifying the intended foe, never deciding attack legality.
    if (
      !actor ||
      footprintCells(actor.size) > 1 ||
      targets.some((t) => footprintCells(t.creature.size) > 1)
    )
      return wait('Choose a target by its initiative number.');
    const cell = (n: number) => Math.floor(n / UNITS_PER_CELL);
    const distance = (t: (typeof targets)[number]) =>
      Math.max(
        Math.abs(cell(actor.position.x) - cell(t.creature.position.x)),
        Math.abs(cell(actor.position.z) - cell(t.creature.position.z)),
      );
    const min = Math.min(...targets.map(distance));
    matches = targets.filter((t) => distance(t) === min);
  }
  if (slot) matches = matches.filter((t) => t.number === Number(slot[2]));
  if (!matches.length) return wait('No matching foe in that slot. Check the initiative order.');
  if (matches.length > 1)
    return wait('Which target? Use slot ' + matches.map((t) => t.number).join(' or ') + '.');
  const target = matches[0]!;
  const attacks = fight.attacks.filter(
    (a) =>
      (!weapon || a.name.toLowerCase() === weapon) &&
      (verb !== 'shoot' || a.type === 'ranged') &&
      (verb !== 'stab' || a.type === 'melee'),
  );
  const choice = attacks.length === 1 ? attacks[0] : attacks.find((a) => a.attackId === selected);
  if (turn.actionUsed) return wait('Action spent. Move or end your turn.');
  if (!choice) return wait('Choose a weapon from the combat panel or name it after “with”.');
  return {
    kind: 'combat',
    label: choice.name + ' → ' + target.creature.name + ' · ' + target.number,
    command: {
      type: 'CombatAttack',
      payload: { ...payload, targetId: target.creature.entityId, attackId: choice.attackId },
    },
  };
}

type CombatItem = Extract<
  TranscriptItem,
  { kind: 'encounter' | 'initiative' | 'attack' | 'damage' | 'fled' }
>;

const OUTCOMES: Readonly<Record<EncounterOutcome, string>> = {
  victory: 'the foes are beaten',
  'foes-fled': 'the foes fled',
  defeat: 'your side has fallen',
  stopped: 'the fight was stopped',
};

function diceText(dice: CombatDice): string {
  const kept = dice.kept.join(' + ');
  const mod =
    dice.modifierTotal === 0
      ? ''
      : dice.modifierTotal > 0
        ? ` + ${dice.modifierTotal}`
        : ` − ${-dice.modifierTotal}`;
  const rolled =
    dice.rawDice.length > dice.kept.length
      ? ` (rolled ${dice.rawDice.map((d) => d.value).join(', ')})`
      : '';
  const how = dice.method === 'manual' ? ', own dice' : dice.initiatedBy === 'system' ? '' : '';
  return `${kept}${mod} = ${dice.total}${rolled}${how}`;
}

/** One line of the table's record for a combat transcript item. */
export function combatLogText(item: CombatItem, nameOf: (id: string) => string): string {
  switch (item.kind) {
    case 'encounter':
      return item.change === 'started'
        ? `Roll Initiative! ${item.name} begins.`
        : `The fight is over: ${OUTCOMES[item.outcome ?? 'stopped']}.`;
    case 'initiative':
      return `${nameOf(item.creatureId)} rolls Initiative: ${diceText(item.dice)}.`;
    case 'attack': {
      const edge =
        item.edge === 'advantage'
          ? ' with Advantage'
          : item.edge === 'disadvantage'
            ? ' with Disadvantage'
            : '';
      const result = item.critical ? 'a Critical Hit!' : item.hit ? 'a hit.' : 'a miss.';
      const ac = item.armorClass !== undefined ? ` against AC ${item.armorClass}` : '';
      return `${nameOf(item.attackerId)} attacks ${nameOf(item.targetId)} with ${item.attackName}${edge}: ${diceText(item.dice)}${ac}, ${result}`;
    }
    case 'damage': {
      const how = item.dice ? ` (${diceText(item.dice)})` : '';
      const down = item.down ? ` ${nameOf(item.targetId)} goes down.` : '';
      return `${nameOf(item.targetId)} takes ${item.amount} ${item.damageType} damage${how}.${down}`;
    }
    case 'fled':
      return `${nameOf(item.creatureId)} flees the fight.`;
  }
}

/** "Initiative", "Shortsword attack on the rat", "Shortsword damage". */
export function combatRollLabel(roll: PendingCombatRoll, view: PlayerView | undefined): string {
  const name = (id: string | undefined) =>
    view?.creatures.find((creature) => creature.entityId === id)?.name ?? 'the target';
  switch (roll.kind) {
    case 'initiative':
      return 'Initiative';
    case 'attack':
      return `${roll.attackName ?? 'Attack'} against ${name(roll.targetId)}`;
    case 'damage':
      return `${roll.attackName ?? ''} damage${roll.critical ? ' (Critical Hit: dice doubled)' : ''}`.trim();
  }
}

export interface CombatantRow {
  readonly creatureId: string;
  readonly name: string;
  readonly side: 'party' | 'foes';
  readonly initiative: number | undefined;
  readonly status: 'fighting' | 'down' | 'fled';
  readonly health: 'unhurt' | 'hurt' | 'bloodied' | 'down';
  readonly hitPoints: { readonly current: number; readonly maximum: number } | undefined;
  readonly armorClass: number | undefined;
  readonly active: boolean;
  readonly yours: boolean;
}

export interface CombatModel {
  readonly encounter: ReadonlySignal<EncounterView | undefined>;
  readonly rows: ReadonlySignal<readonly CombatantRow[]>;
  /** The line under the title: whose turn, or what everyone is waiting for. */
  readonly status: ReadonlySignal<string>;
  /** Your character whose turn it is, when it is your turn and nothing is waiting to be rolled. */
  readonly yourTurn: ReadonlySignal<string | undefined>;
  /** The attack a click on a foe uses: the one chosen, else the first. */
  readonly attackId: ReadonlySignal<string | undefined>;
  readonly chooseAttack: (attackId: string) => void;
  /** Foes you could attack now (the session checks reach). */
  readonly targets: ReadonlySignal<readonly { readonly id: string; readonly name: string }[]>;
  /** A visible hostile creature and no fight yet: you may start one. */
  readonly canStart: ReadonlySignal<boolean>;
  readonly isHost: ReadonlySignal<boolean>;
  readonly start: () => void;
  readonly attack: (targetId: string) => void;
  readonly dash: () => void;
  readonly endTurn: () => void;
  readonly stop: () => void;
}

export function createCombatModel(deps: {
  readonly ui: UiState;
  readonly submit: (command: CommandInput) => void;
}): CombatModel {
  const view = () => deps.ui.view.value;
  const encounter = computed(() => view()?.encounter ?? undefined);
  const nameOf = (id: string) =>
    view()?.creatures.find((creature) => creature.entityId === id)?.name ?? id;
  const mine = (id: string) => {
    const current = view();
    return (
      current?.creatures.find((c) => c.entityId === id)?.controlledBy === current?.you.playerId
    );
  };
  const chosenAttack = signal<string | undefined>(undefined);

  const rows = computed<readonly CombatantRow[]>(() => {
    const current = encounter.value;
    if (!current) return [];
    return current.combatants.map((c) => ({
      creatureId: c.creatureId,
      name: nameOf(c.creatureId),
      side: c.side,
      initiative: c.initiative,
      status: c.status,
      health: c.health,
      hitPoints: c.hitPoints,
      armorClass: c.armorClass,
      active: current.turn?.creatureId === c.creatureId,
      yours: mine(c.creatureId),
    }));
  });

  const yourTurn = computed(() => {
    const current = encounter.value;
    if (!current?.turn?.yours || current.roll) return undefined;
    return current.turn.creatureId;
  });

  const attackId = computed(() => {
    const attacks = encounter.value?.attacks ?? [];
    const chosen = chosenAttack.value;
    return attacks.some((a) => a.attackId === chosen) ? chosen : attacks[0]?.attackId;
  });

  const status = computed(() => {
    const current = encounter.value;
    if (!current) return '';
    if (current.roll) {
      const who = nameOf(current.roll.creatureId);
      return current.roll.yours ? 'Your roll.' : `Waiting for ${who} to roll.`;
    }
    if (current.round === 0) return 'Rolling Initiative…';
    const turn = current.turn;
    if (!turn) return '';
    if (turn.yours) {
      const action = turn.actionUsed ? 'action used' : 'action ready';
      return `Round ${current.round}. Your turn: ${turn.movementLeftFeet} ft of movement left, ${action}.`;
    }
    return `Round ${current.round}. ${nameOf(turn.creatureId)}’s turn.`;
  });

  const targets = computed(() => {
    const current = encounter.value;
    if (!current) return [];
    return current.combatants
      .filter((c) => c.side === 'foes' && c.status === 'fighting')
      .map((c) => ({ id: c.creatureId, name: nameOf(c.creatureId) }));
  });

  /** The character of yours who would start a fight: the first one who is up. */
  const ownCharacter = () => {
    const current = view();
    return current?.creatures.find((c) => c.controlledBy === current.you.playerId && !c.down)
      ?.entityId;
  };

  const canStart = computed(() => {
    const current = view();
    if (!current || current.encounter) return false;
    return (
      ownCharacter() !== undefined &&
      current.creatures.some((c) => c.faction === 'hostile' && !c.down)
    );
  });

  return {
    encounter,
    rows,
    status,
    yourTurn,
    attackId,
    chooseAttack(id) {
      chosenAttack.value = id;
    },
    targets,
    canStart,
    isHost: computed(() => view()?.you.isHost ?? false),
    start() {
      const characterId = ownCharacter();
      if (characterId) deps.submit({ type: 'StartEncounter', payload: { characterId } });
    },
    attack(targetId) {
      const characterId = yourTurn.value;
      const chosen = attackId.value;
      const turnId = encounter.value?.turn?.turnId;
      if (!characterId || !chosen || !turnId) return;
      // The turn id binds the choice to this turn: sent late, it is refused, not replayed.
      deps.submit({
        type: 'CombatAttack',
        payload: { characterId, targetId, attackId: chosen, turnId },
      });
    },
    dash() {
      const characterId = yourTurn.value;
      const turnId = encounter.value?.turn?.turnId;
      if (characterId && turnId)
        deps.submit({ type: 'CombatDash', payload: { characterId, turnId } });
    },
    endTurn() {
      const characterId = yourTurn.value;
      const turnId = encounter.value?.turn?.turnId;
      if (characterId && turnId) deps.submit({ type: 'EndTurn', payload: { characterId, turnId } });
    },
    stop() {
      const current = encounter.value;
      if (current)
        deps.submit({ type: 'EndEncounter', payload: { encounterId: current.encounterId } });
    },
  };
}
