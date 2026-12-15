import { describe, expect, it } from 'vitest';
import {
  canMoveThroughOccupant,
  DEFAULT_CAMPAIGN_SETTINGS,
  footprintCells,
  resolveCampaignSettings,
  spaceFeet,
} from '../src';

describe('creature size (SRD 5.2.1)', () => {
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
  });
});

describe('campaign settings', () => {
  it('applies host overrides on top of GM defaults', () => {
    const resolved = resolveCampaignSettings(DEFAULT_CAMPAIGN_SETTINGS, { difficulty: 'brutal' });
    expect(resolved).toEqual({ ...DEFAULT_CAMPAIGN_SETTINGS, difficulty: 'brutal' });
  });
});
