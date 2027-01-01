import type { ResourceLimits } from '@btb/content';
import { EXPENDED_MAX } from '@btb/protocol';
import { absorbDamage, type Survival } from '@btb/rules';
import type { ExpendedResources, ResourceRef, TranscriptItem } from '@btb/protocol';

export function survivalText(survival: Survival): string {
  if (survival.status === 'dead') return 'Dead';
  if (survival.status === 'stable') return 'Stable · Unconscious';
  return (
    'Dying · Death saves · ' +
    survival.successes +
    '/3 successes · ' +
    survival.failures +
    '/3 failures'
  );
}

/**
 * Your character's tracked resources (C5b, ADR 0032): current Hit Points, spell slots and limited
 * uses, from the derived limits (content) and what the view says is spent. Honor system: the
 * player records and corrects them; the session only checks the limits. DOM-free, so a VR panel
 * can present the same model later.
 */
export interface TrackedResource {
  readonly resource: ResourceRef;
  /** "Hit Points", "Level 1 spell slots", "Second Wind". */
  readonly label: string;
  readonly maximum: number;
  readonly expended: number;
  /** What is left: current Hit Points, unspent slots or uses. */
  readonly remaining: number;
}

export interface ResourceTracker {
  readonly characterId: string;
  readonly hitPoints: TrackedResource;
  readonly temporaryHp: number;
  /** Spell levels the character has slots of, lowest first. */
  readonly spellSlots: readonly TrackedResource[];
  readonly uses: readonly TrackedResource[];
}

export function resourceTracker(
  characterId: string,
  limits: ResourceLimits,
  expended: ExpendedResources | undefined,
  temporaryHp = 0,
  hitPointBonus = 0,
): ResourceTracker {
  const tracked = (resource: ResourceRef, label: string, maximum: number): TrackedResource => {
    const spent = Math.min(maximum, spentOf(expended, resource));
    return { resource, label, maximum, expended: spent, remaining: maximum - spent };
  };
  return {
    characterId,
    hitPoints: tracked(
      { kind: 'hit-points' },
      'Hit Points',
      limits.hitPointMaximum + hitPointBonus,
    ),
    temporaryHp,
    spellSlots: limits.spellSlots.flatMap((count, index) =>
      count > 0
        ? [
            tracked(
              { kind: 'spell-slot', level: index + 1 },
              `Level ${index + 1} spell slots`,
              count,
            ),
          ]
        : [],
    ),
    uses: limits.uses.map((entry) =>
      tracked({ kind: 'uses', resourceId: entry.id }, entry.name, entry.uses),
    ),
  };
}

/** Damage and replacement are each one absolute correction. A stale sheet
 * cannot spend a newer pool or restore damage taken since the edit. */
export function hpCorrection(
  tracker: ResourceTracker,
  action: 'damage' | 'temporary',
  value: number,
): { resource: ResourceRef; expended: number } | undefined {
  if (!Number.isInteger(value) || value < 0 || value > EXPENDED_MAX) return;
  const { hitPoints, temporaryHp: from } = tracker;
  const dealt = absorbDamage(value, from);
  const to = action === 'damage' ? dealt.temporary : value;
  const priorLoss = hitPoints.expended;
  const expended =
    action === 'damage' ? Math.min(hitPoints.maximum, priorLoss + dealt.loss) : priorLoss;
  if (from === to && priorLoss === expended) return;
  return {
    resource: {
      kind: 'hit-points',
      temporary: { from, to, priorLoss, ...(action === 'damage' ? { damage: true as const } : {}) },
    },
    expended,
  };
}

function spentOf(expended: ExpendedResources | undefined, resource: ResourceRef): number {
  if (!expended) return 0;
  switch (resource.kind) {
    case 'hit-points':
      return expended.hitPointsLost;
    case 'spell-slot':
      return expended.spellSlots[String(resource.level)] ?? 0;
    case 'uses':
      return expended.uses[resource.resourceId] ?? 0;
  }
}

/**
 * The amount spent that leaves `remaining`, kept within 0 and the maximum; undefined when it
 * would change nothing (so no command is sent).
 */
export function expendedFor(tracked: TrackedResource, remaining: number): number | undefined {
  if (!Number.isFinite(remaining)) return undefined;
  const clamped = Math.max(0, Math.min(tracked.maximum, Math.round(remaining)));
  const expended = tracked.maximum - clamped;
  return expended === tracked.expended ? undefined : expended;
}

/**
 * A correction as the table's record reads it: "Durra: Hit Points 30 of 44 (was 44)",
 * "Ithriel: Level 1 spell slots 3 of 4 left (was 4)".
 */
export function resourceCorrectionText(
  item: Extract<TranscriptItem, { kind: 'resource' }>,
  character: string,
): string {
  const now = item.maximum - item.to;
  const was = item.maximum - item.from;
  const left = item.resource.kind === 'hit-points' ? '' : ' left';
  const hp = `${item.label} ${now} of ${item.maximum}${left} (was ${was})`;
  const temporary = item.resource.kind === 'hit-points' ? item.resource.temporary : undefined;
  if (temporary && temporary.from !== temporary.to) {
    const balance = `Temporary HP ${temporary.to} (was ${temporary.from})`;
    return `${character}: ${item.from === item.to ? '' : hp + ' · '}${balance}.`;
  }
  return `${character}: ${hp}.`;
}
