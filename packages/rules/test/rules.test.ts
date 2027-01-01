import { describe, expect, it } from 'vitest';
import {
  canManeuverAgainst,
  canMoveThroughOccupant,
  nimblePassage,
  sizeAllowsPassage,
  DEFAULT_CAMPAIGN_SETTINGS,
  footprintCells,
  grappleCostsExtra,
  resolveCampaignSettings,
  spaceFeet,
} from '../src';

describe('creature size (SRD 5.2.1)', () => {
  it('checks size categories for unarmed maneuvers (#586)', () => {
    expect(canManeuverAgainst('tiny', 'medium')).toBe(false);
    expect(canManeuverAgainst('small', 'medium')).toBe(true);
    expect(canManeuverAgainst('small', 'large')).toBe(false);
    expect(canManeuverAgainst('medium', 'large')).toBe(true);
    expect(canManeuverAgainst('gargantuan', 'gargantuan')).toBe(true);
    expect(canManeuverAgainst('large', 'tiny')).toBe(true);
  });
  it.each([
    ['small', 'tiny', false, false],
    ['large', 'small', false, false],
    ['medium', 'small', false, true],
    ['medium', 'small', true, false],
    ['medium', 'medium', false, true],
    ['medium', 'medium', true, false],
    ['small', 'medium', true, true],
    ['medium', 'large', true, true],
  ] as const)('dragging as %s against %s, Fast Wrestler %s', (actor, target, fast, extra) => {
    expect(grappleCostsExtra(actor, target, fast)).toBe(extra);
  });
  it('maps sizes to space and grid footprint', () => {
    expect(spaceFeet('tiny')).toBe(2.5);
    expect(footprintCells('tiny')).toBe(1);
    expect(footprintCells('medium')).toBe(1);
    expect(footprintCells('large')).toBe(2);
    expect(footprintCells('huge')).toBe(3);
    expect(footprintCells('gargantuan')).toBe(4);
  });
});

describe('moving through occupied spaces (SRD 5.2.1)', () => {
  it('allows allies and blocks hostile creatures', () => {
    expect(canMoveThroughOccupant('ally')).toBe(true);
    expect(canMoveThroughOccupant('hostile')).toBe(false);
    expect(nimblePassage('small', 'tiny')).toBe(false);
    expect(nimblePassage('small', 'small')).toBe(false);
    expect(nimblePassage('small', 'medium')).toBe(true);
    expect(nimblePassage('small', 'huge')).toBe(true);
    expect(sizeAllowsPassage('small', 'tiny')).toBe(true);
    expect(sizeAllowsPassage('tiny', 'small')).toBe(false);
    expect(sizeAllowsPassage('medium', 'large')).toBe(false);
    expect(sizeAllowsPassage('medium', 'huge')).toBe(true);
    expect(sizeAllowsPassage('large', 'small')).toBe(true);
  });
});

describe('campaign settings', () => {
  it('applies host overrides on top of GM defaults', () => {
    const resolved = resolveCampaignSettings(DEFAULT_CAMPAIGN_SETTINGS, { difficulty: 'brutal' });
    expect(resolved).toEqual({ ...DEFAULT_CAMPAIGN_SETTINGS, difficulty: 'brutal' });
  });
});
