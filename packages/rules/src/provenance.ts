import { z } from 'zod';

/**
 * Where a mechanic comes from. Every rule, setting and ruling in the game carries one of these so
 * players and developers can tell official rules from everything else (PROJECT_VISION.md §5).
 */
export const ProvenanceSchema = z.enum([
  /** Official System Reference Document 5.2.1 (CC-BY-4.0). */
  'srd-5.2.1',
  /** An optional rule that the SRD itself offers. */
  'srd-optional',
  /** Defined by this game for campaign configuration (difficulty modes, lethality, ...). */
  'campaign',
  /** A discretionary ruling issued by an AI GM within validated bounds. */
  'gm-ruling',
  /** Original content created for Beyond the Board. */
  'homebrew',
  /** A temporary, scoped exception granted under the Rule of Cool. */
  'rule-of-cool',
  /** Engine behavior the SRD does not specify, chosen by this project and documented. */
  'implementation',
]);
export type Provenance = z.infer<typeof ProvenanceSchema>;
