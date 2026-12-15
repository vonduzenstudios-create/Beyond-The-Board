import { buildGridMap, MapDefinitionSchema } from '../src';

/**
 *   0123456
 * 0 #######
 * 1 #AAA#B#
 * 2 #AAABB#     doorway between A(3,2) and B(4,2)
 * 3 #AAA#S#     S is secret, joined to B by a secret door
 * 4 #######
 */
export const SMALL_MAP = MapDefinitionSchema.parse({
  layout: ['#######', '#AAA#B#', '#AAABB#', '#AAA#S#', '#######'],
  regions: {
    A: { id: 'room-a', name: 'Room A' },
    B: { id: 'room-b', name: 'Room B' },
    S: { id: 'vault', name: 'Vault', secret: true },
  },
  edges: [
    {
      between: [
        [3, 2],
        [4, 2],
      ],
      kind: 'doorway',
    },
    {
      between: [
        [5, 2],
        [5, 3],
      ],
      kind: 'secret-door',
    },
  ],
});

export const smallGridMap = () => buildGridMap(SMALL_MAP);
