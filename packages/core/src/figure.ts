import { z } from 'zod';

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Colors are #rrggbb');

/**
 * A data description of a figure's look, used for placeholder GM avatars and miniatures until
 * real models exist. Renderers map each field to procedural geometry; swapping in a GLB later
 * replaces the builder, not this data. In core because both content (templates, GM profiles) and
 * the protocol (a creature's miniature in the player view, ADR 0024 §6) carry it.
 */
export const FigureAccessorySchema = z.enum([
  'beard',
  'spectacles',
  'rulebook',
  'wizard-hat',
  'hood',
  'fractured-crown',
  'circlet',
  'cape',
  'lute',
  'sword',
  'shield',
  'staff',
]);

export const FigureEffectSchema = z.enum([
  'floating-parchment',
  'floating-books',
  'glowing-runes',
  'magical-threads',
  'oversized-dice',
  'spectral-flames',
  'floating-dice',
  'miniature-worlds',
]);

export const FigureSchema = z.object({
  build: z.enum(['slender', 'average', 'broad', 'small', 'skeletal']),
  form: z.enum(['rat', 'spirit']).optional(),
  heightMeters: z.number().min(0.5).max(3.5),
  outfit: z.enum(['robe', 'armor', 'tunic']),
  ears: z.enum(['round', 'pointed', 'large']).default('round'),
  palette: z.object({
    primary: HexColorSchema,
    secondary: HexColorSchema,
    accent: HexColorSchema,
    skin: HexColorSchema,
  }),
  accessories: z.array(FigureAccessorySchema).default([]),
  effects: z.array(FigureEffectSchema).default([]),
});

export type Figure = z.infer<typeof FigureSchema>;
export type FigureAccessory = z.infer<typeof FigureAccessorySchema>;
export type FigureEffect = z.infer<typeof FigureEffectSchema>;
