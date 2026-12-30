import { dirname, join } from 'node:path';
import { readdirSync } from 'node:fs';
import { loadContent, mergeRawContent } from '@btb/content';
import { PRIVATE_CANARY } from '@btb/tools/bundle-secrecy';
import { PUBLIC_CONTENT_ROOT, readAllContent, readContentFolder } from '@btb/tools/content-files';
import { afterEach, describe, expect, it } from 'vitest';
import { startGameServer, type GameServer } from '../src/server';
import { TestClient, selectGm, tempSessionDir } from './helpers';

const fixtures = join(import.meta.dirname, '../../../tools/fixtures');
const demos = ['demo-fighter', 'demo-rogue', 'demo-cleric', 'demo-wizard'];
const yard = readContentFolder(join(fixtures, 'character-choice'));
const base = readAllContent(PUBLIC_CONTENT_ROOT, join(fixtures, 'private-content'));
const loaded = loadContent(mergeRawContent(base, yard));
if (!loaded.ok) throw new Error(loaded.problems.map((p) => p.message).join('\n'));
const content = loaded.bundle;

// A development scenario on real WebSockets and durable saves. No provider or spend store.
const running = new Set<GameServer>();
afterEach(async () => {
  for (const server of running) await server.close();
  running.clear();
});
let counter = 0;
async function start(sessionDir = tempSessionDir(), first = 'training-yard') {
  const server = await startGameServer({
    content,
    sessionDir,
    port: 0,
    tickMs: 60000,
    newSession: (adventureId = first) => ({
      sessionId: 'training-' + ++counter,
      adventureId,
      seed: 17,
      players: [
        {
          playerId: 'host',
          displayName: 'Host',
          isHost: true,
          characterIds: [adventureId === 'training-yard' ? 'trainee' : 'hero'],
        },
        {
          playerId: 'guest',
          displayName: 'Guest',
          isHost: false,
          characterIds: adventureId === 'training-yard' ? ['partner'] : [],
        },
      ],
    }),
    log: () => undefined,
  });
  running.add(server);
  const host = await TestClient.connect(server.port, 'host');
  const view = (await host.next('welcome')).view;
  return { server, host, sessionDir, view };
}

async function choose(client: TestClient, characterId: string, templateId: string) {
  const id = 'pick-' + ++counter;
  client.send({ id, type: 'ChooseCharacter', payload: { characterId, templateId } });
  return client.result(id);
}

describe('Training Yard character selection', () => {
  it.each(demos)(
    'restores %s in place and locks the selection when play begins',
    async (templateId) => {
      const { server, host, sessionDir, view } = await start();
      expect(view.characterChoices).toEqual([
        { characterId: 'trainee', templateId: demos[0], options: demos },
      ]);
      const position = view.creatures.find((c) => c.entityId === 'trainee')!.position;
      // Select the default explicitly after a switch to exercise it as a real choice too.
      if (templateId === demos[0])
        expect((await choose(host, 'trainee', 'demo-rogue')).outcome).toBe('accepted');
      expect((await choose(host, 'trainee', templateId)).outcome).toBe('accepted');
      const picked = await host.next(
        'update',
        (u) => u.view.characterChoices[0]?.templateId === templateId,
      );
      expect(picked.events).toContainEqual(expect.objectContaining({ type: 'CharacterChosen' }));
      expect(content.creatures.get(templateId)?.character?.classes[0]?.level).toBe(5);
      await host.close();
      const again = await TestClient.connect(server.port, 'host');
      expect((await again.next('welcome')).view.characterChoices[0]?.templateId).toBe(templateId);
      again.send(selectGm('aldric', 'begin'));
      expect((await again.result('begin')).outcome).toBe('accepted');
      await again.close();
      await server.close();
      running.delete(server);

      const restored = await start(sessionDir, 'proving-grounds');
      expect(restored.server.opened.created).toBe(false);
      expect(restored.view).toMatchObject({
        sessionId: view.sessionId,
        adventureId: 'training-yard',
        gameMasterId: 'aldric',
        characterChoices: [],
      });
      expect(restored.view.creatures.find((c) => c.entityId === 'trainee')).toMatchObject({
        templateId,
        position,
      });
      expect(
        (
          await choose(
            restored.host,
            'trainee',
            templateId === demos[0] ? 'demo-wizard' : 'demo-fighter',
          )
        ).outcome,
      ).toBe('rejected');
      expect(restored.server.session.getState().creatures.trainee?.templateId).toBe(templateId);
      await restored.host.close();
    },
  );

  it('enforces ownership and separate public lists without revealing private templates', async () => {
    const { host, server, view } = await start();
    const guest = await TestClient.connect(server.port, 'guest');
    const second = (await guest.next('welcome')).view;
    expect(second.characterChoices).toEqual([
      {
        characterId: 'partner',
        templateId: 'demo-cleric',
        options: ['demo-cleric', 'demo-wizard'],
      },
    ]);
    expect((await choose(host, 'partner', 'demo-wizard')).outcome).toBe('rejected');
    expect((await choose(guest, 'trainee', 'demo-wizard')).outcome).toBe('rejected');
    expect((await choose(guest, 'partner', 'demo-rogue')).outcome).toBe('rejected');
    const unknown = await choose(host, 'trainee', 'not-a-template');
    expect(unknown.outcome).toBe('rejected');
    for (const key of ['canary-keeper', 'crypt-warden', 'demo-wizard-3', 'test-rogue']) {
      const result = await choose(host, 'trainee', key);
      expect(result.outcome).toBe('rejected');
      expect(result.rejection).toEqual(unknown.rejection);
      expect(JSON.stringify(result)).not.toContain(key);
    }
    expect(JSON.stringify([view, second])).not.toContain(PRIVATE_CANARY);
    expect(server.session.getState().sessionId).toBe(view.sessionId);
    expect((await choose(guest, 'partner', 'demo-wizard')).outcome).toBe('accepted');
    expect(server.session.getState().creatures.trainee?.templateId).toBe('demo-fighter');
    await guest.close();
    await host.close();
  });

  it('rejects a private character even if an author lists it as eligible', () => {
    const privateHero = {
      path: '[private]/creatures/unpublished.json',
      origin: 'private' as const,
      data: { ...content.creatures.get('demo-rogue')!, id: 'unpublished' },
    };
    const raw = { ...base, creatures: [...base.creatures, privateHero] };
    const altered = structuredClone(yard);
    const scenario = altered.adventures[0]!.data as {
      placements: { characterOptions: string[] }[];
    };
    scenario.placements[0]!.characterOptions.push('unpublished');
    const invalid = loadContent(mergeRawContent(raw, altered));
    expect(invalid.ok ? [] : invalid.problems.map((p) => p.message)).toContainEqual(
      expect.stringContaining('offers private creature "unpublished"'),
    );
  });

  it('refuses inline picks before a new-game request can archive an existing game', async () => {
    const { server, host, sessionDir, view } = await start(undefined, 'proving-grounds');
    expect(view.characterChoices).toEqual([]);
    expect(view.creatures.find((c) => c.entityId === 'hero')?.templateId).toBe('test-adventurer');
    expect((await choose(host, 'hero', 'demo-fighter')).outcome).toBe('rejected');
    host.send(selectGm('aldric', 'begin'));
    await host.result('begin');
    host.socket.send(
      JSON.stringify({
        type: 'new-game',
        adventureId: 'training-yard',
        characterTemplates: { trainee: 'canary-keeper' },
      }),
    );
    // A following command on the same socket proves the rejection left the session usable.
    const response = await choose(host, 'hero', 'demo-cleric');
    expect(response.outcome).toBe('rejected');
    expect(server.session.getState().sessionId).toBe(view.sessionId);
    expect(server.session.getState().gameMasterId).toBe('aldric');
    expect((await host.next('error')).message).toBe('Malformed message.');
    expect(readdirSync(dirname(sessionDir)).some((name) => name.includes('.ended-'))).toBe(false);
    host.control({ type: 'new-game', adventureId: 'training-yard' });
    const next = (await host.next('welcome')).view;
    expect(next.sessionId).not.toBe(view.sessionId);
    expect(next.characterChoices[0]?.options).toEqual(demos);
    await host.close();
  });
});
