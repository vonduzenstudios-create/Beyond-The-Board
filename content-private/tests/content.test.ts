import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { takeTheJob } from './route';
import { content, PRIVATE_ROOT, Steps, table } from './table';

/**
 * Checks on the module itself, beyond what the engine's loader validates: what a player can see
 * before discovering anything, handouts, the two context richness settings, and fidelity to the
 * manuscript's player slips.
 */
const MODULE = join(PRIVATE_ROOT, 'adventures', 'ratcatcher');
const MANUSCRIPT = readFileSync(join(PRIVATE_ROOT, 'manuscripts', 'Ratcatcher-v1.1.md'), 'utf8');

/** Words that name a secret of the module; none may reach a player before it is found. */
const SECRET_WORDS = [
  'Oswald',
  'wererat',
  'mimic',
  'Bernard',
  'Iven',
  'treasurer',
  'strongroom',
  'culvert',
  'panel',
  'hens',
  'guild',
];

const normalise = (text: string) =>
  text.replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/\s+/g, ' ').trim();

describe('The Ratcatcher module', () => {
  it('gives every speaking role a distinct public delivery and private direction', () => {
    const speakers = content()
      .adventures.get('ratcatcher')!
      .placements.flatMap(({ npc }) => (npc?.knows.length ? [npc] : []));
    expect(speakers.length).toBeGreaterThanOrEqual(9);
    const styles = new Set<string>();
    for (const speaker of speakers) {
      expect(speaker.goals.length).toBeGreaterThan(0);
      expect(speaker.voice.length).toBeGreaterThan(0);
      expect(speaker.limits).toBeTruthy();
      expect(speaker.speechStyle).toBeTruthy();
      expect(speaker.publicRole).toBeTruthy();
      for (const word of SECRET_WORDS)
        expect(speaker.publicRole!.toLowerCase()).not.toContain(word.toLowerCase());
      for (const word of SECRET_WORDS)
        expect(speaker.speechStyle!.toLowerCase()).not.toContain(word.toLowerCase());
      styles.add(speaker.speechStyle!);
    }
    expect(styles.size).toBe(speakers.length);
  });
  it('lets the player choose Tamsin or a level 3 demonstration character (slice S3)', () => {
    const hero = content()
      .adventures.get('ratcatcher')
      ?.placements.find((placement) => placement.entityId === 'hero');
    // Tamsin stays the default, so the walkthroughs and the #71 comparison play as before.
    expect(hero?.templateId).toBe('test-rogue');
    expect(hero?.characterOptions).toEqual([
      'demo-fighter-3',
      'demo-rogue-3',
      'demo-cleric-3',
      'demo-wizard-3',
    ]);
  });

  it('loads as a private adventure with its handouts', () => {
    const bundle = content();
    const adventure = bundle.adventures.get('ratcatcher');
    expect(adventure?.title).toBe('The Ratcatcher');
    expect(adventure?.provenance).toBe('homebrew');
    const handouts = bundle.handouts?.get('ratcatcher') ?? [];
    expect(handouts.map((handout) => handout.id).sort()).toEqual(
      readdirSync(join(MODULE, 'handouts'))
        .map((file) => file.replace(/\.md$/, ''))
        .sort(),
    );
  });

  it('shows a new player nothing secret: no hidden name, room or handout at the start', () => {
    const { t } = table('aldric');
    const view = t.session.projectFor('player');
    const text = JSON.stringify(view);
    // The view does carry the room and its people, so the absence below means something.
    expect(text).toMatch(/\bMabel\b/);
    for (const word of SECRET_WORDS)
      expect(text, word).not.toMatch(new RegExp(`\\b${word}\\b`, 'i'));
    expect(view.handouts).toEqual([]);
  });

  it('hands out the job notice once it is read, and nothing more', async () => {
    const { t, gm } = table('aldric');
    const s = new Steps(t, gm);
    await takeTheJob(s);
    const view = t.session.projectFor('player');
    expect(view.handouts.map((handout) => handout.id)).toEqual(['missing-ratcatcher']);
    const text = JSON.stringify(view);
    for (const word of SECRET_WORDS)
      expect(text, word).not.toMatch(new RegExp(`\\b${word}\\b`, 'i'));
  });

  it('gives each handout the player slip text of manuscript v1.1, word for word', () => {
    const handouts = content().handouts?.get('ratcatcher') ?? [];
    expect(handouts.length).toBeGreaterThan(0);
    for (const handout of handouts) {
      for (const paragraph of handout.text
        .split(/\n\s*\n/)
        .map(normalise)
        .filter(Boolean)) {
        expect(normalise(MANUSCRIPT), `${handout.id}: ${paragraph.slice(0, 40)}`).toContain(
          paragraph,
        );
      }
    }
  });

  it('gives the lean GM context less to read than the full one for the same action', async () => {
    const sizes: Record<string, number> = {};
    for (const richness of ['full', 'lean'] as const) {
      const { t, gm } = table('aldric', richness);
      await new Steps(t, gm).act('Mabel, how did the trouble begin?', 'talk', ['mabel']);
      expect(gm.ruled.length).toBeGreaterThan(0);
      sizes[richness] = JSON.stringify(gm.ruled[0]).length;
    }
    expect(sizes['lean']).toBeLessThan(sizes['full']!);
  });
});
