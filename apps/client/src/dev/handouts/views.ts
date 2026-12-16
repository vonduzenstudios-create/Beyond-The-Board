import type { PlayerView } from '@btb/protocol';
import { DEFAULT_CAMPAIGN_SETTINGS } from '@btb/rules';

/**
 * Neutral player views for the handout demonstration page (task #87). Made-up text, no adventure
 * content: the page shows only how the play panel presents handouts, never what one says.
 */
export type DemoHandout = PlayerView['handouts'][number];

export const NOTE: DemoHandout = {
  id: 'demo-note',
  title: 'A folded note',
  text: 'Meet me by the old well at dusk.\n\nCome alone.',
  private: true,
};
export const MAP: DemoHandout = {
  id: 'demo-map',
  title: 'A rough map',
  text: 'Three rooms in a row, the last one marked with a cross.',
  private: false,
};
export const LETTER: DemoHandout = {
  id: 'demo-letter',
  title: 'A sealed letter',
  text: 'The bearer may pass the gate.',
  private: false,
};

export function demoView(sessionId: string, handouts: readonly DemoHandout[]): PlayerView {
  return {
    seq: handouts.length + 1,
    sessionId,
    adventureId: 'demo',
    you: { playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero'] },
    players: [{ playerId: 'host', displayName: 'Host', isHost: true, characterIds: ['hero'] }],
    gameMasterId: 'demo-gm',
    campaignSettings: { effective: DEFAULT_CAMPAIGN_SETTINGS, overrides: {} },
    location: {
      id: 'room',
      name: 'Room',
      map: {
        width: 1,
        height: 1,
        rows: ['A'],
        regions: [{ key: 'A', id: 'hall', name: 'Hall' }],
        walls: [],
      },
    },
    creatures: [],
    objects: [],
    objectives: [],
    adventureState: [],
    ending: null,
    attention: null,
    adjudication: null,
    queue: [],
    journal: handouts.map((handout) => ({
      kind: 'discovery',
      title: handout.title,
      text: 'Something was found.',
      private: handout.private,
    })),
    handouts: [...handouts],
    chronicle: [],
    transcript: [
      {
        seq: 1,
        private: false,
        item: {
          kind: 'room',
          locationId: 'room',
          regionId: 'hall',
          regionName: 'Hall',
          mode: 'first',
          text: 'A plain hall with a bench. The Yard lies east of you.',
        },
      },
    ],
  } as unknown as PlayerView;
}
