import { z } from 'zod';

export { HexColorSchema } from '@btb/core';

/** 0–100 preference scale for GM personality traits. Not a success probability. */
export const TraitScoreSchema = z.number().int().min(0).max(100);

export const NonEmptyTextSchema = z.string().trim().min(1);
