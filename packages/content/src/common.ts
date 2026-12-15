import { z } from 'zod';

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colors are #rrggbb');

/** 0–100 preference scale for GM personality traits. Not a success probability. */
export const TraitScoreSchema = z.number().int().min(0).max(100);

export const NonEmptyTextSchema = z.string().trim().min(1);
