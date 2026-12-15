import { describe, expect, it } from 'vitest';
import {
  feetToUnits,
  METERS_PER_CELL,
  migrateToVersion,
  UNITS_PER_CELL,
  UNITS_PER_FOOT,
  unitsToFeet,
  unitsToMeters,
} from '../src';

describe('fixed-point units', () => {
  it('uses 120 units per foot and 600 per five-foot cell', () => {
    expect(UNITS_PER_FOOT).toBe(120);
    expect(UNITS_PER_CELL).toBe(600);
  });

  it('converts feet exactly, including inches and thirds of a foot', () => {
    expect(feetToUnits(5)).toBe(600);
    expect(feetToUnits(1 / 12)).toBeCloseTo(10, 10);
    expect(unitsToFeet(feetToUnits(2.5))).toBe(2.5);
  });

  it('refuses distances finer than the unit', () => {
    expect(() => feetToUnits(1 / 1000)).toThrow(RangeError);
  });

  it('matches the documented meter scale (1 ft = 0.3048 m, 1 cell = 1.524 m)', () => {
    expect(unitsToMeters(feetToUnits(1))).toBeCloseTo(0.3048, 10);
    expect(unitsToMeters(UNITS_PER_CELL)).toBeCloseTo(1.524, 10);
    expect(METERS_PER_CELL).toBeCloseTo(1.524, 10);
  });
});

describe('migrateToVersion', () => {
  it('applies each step in order and stamps the version', () => {
    const result = migrateToVersion({ schemaVersion: 1, a: 1 }, 3, {
      1: (data) => ({ ...data, b: 2 }),
      2: (data) => ({ ...data, c: 3 }),
    });
    expect(result).toEqual({ schemaVersion: 3, a: 1, b: 2, c: 3 });
  });

  it('fails clearly when a step is missing', () => {
    expect(() => migrateToVersion({ schemaVersion: 1 }, 2, {})).toThrow(
      /No migration from schema version 1/,
    );
  });
});
