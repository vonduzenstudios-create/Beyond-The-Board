import { z } from 'zod';

/**
 * Stable identifiers. Content ids are authored by hand (kebab-case); runtime ids such as command
 * ids are generated. Both are plain strings so they serialize without ceremony.
 */
export const ContentIdSchema = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Content ids are lowercase kebab-case, e.g. "magnus"');

export const RuntimeIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_.:-]+$/, 'Runtime ids use letters, digits and _ . : -');

/** Id of a content record such as a GM profile, creature template, adventure or location. */
export type ContentId = string;
/** Id of a creature or object that exists in a running session. */
export type EntityId = string;
/** Id of a connected player (a person, not a character). */
export type PlayerId = string;
/** Client-generated id that makes command submission idempotent. */
export type CommandId = string;
