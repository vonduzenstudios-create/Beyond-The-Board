import { z } from 'zod';

/**
 * The closed vocabulary of consequence categories a GM ruling may use (PROJECT_VISION.md §7,
 * "Rule of Cool implementation"). A GM profile lists the categories it may use; campaign
 * settings bound their magnitude. Mechanical effects for each category arrive with the AI GM
 * work in Phase 3; until then this list only constrains profile data.
 */
export const RulingCategorySchema = z.enum([
  'npc-attitude',
  'faction',
  'recruit-companion',
  'rename-entity',
  'relationship',
  'temporary-effect',
  'distraction',
  'quest-path',
  'promise',
  'narrative-event',
  'discovery',
  'environment',
]);
export type RulingCategory = z.infer<typeof RulingCategorySchema>;
