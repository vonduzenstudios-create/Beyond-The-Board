import {
  DesktopPointer,
  KEY_BINDINGS,
  KeyboardShortcuts,
  OrbitCamera,
  XrControllers,
} from '@btb/input';
import {
  createRenderer,
  createSharedMaterials,
  DESKTOP_VIEW,
  loadWorldPack,
  worldPackBase,
  WorldPresentation,
  PerfMonitor,
  TabletopScene,
  XrSessionController,
} from '@btb/rendering';
import {
  App,
  characterSheet,
  createCombatModel,
  createCharacterChoiceModel,
  createGmSelectionModel,
  createPlayModel,
  createHandoutReader,
  createUiState,
  ownTemplateId,
  type CharacterSheet,
} from '@btb/ui';
import {
  characterResourceLimits,
  partyCharacterIds,
  type Adventure,
  type ContentBundle,
  type RawContentFile,
} from '@btb/content';
import type { RollMethod } from '@btb/rules';
import { computed, effect } from '@preact/signals';
import { h, render } from 'preact';
import { Timer, Vector3 } from 'three';
import { installXrEmulatorIfRequested } from '../dev/xr-emulator';
import { startLocalGame } from '../local/local-game';
import { GameClient } from '../net/game-client';
import { WalkMode } from '../walk/walk-mode';
import { Arrival } from './arrival';
import { SpeechDirector, spokenPacing } from '../speech/director';
import { browserEngine } from '../speech/engine';
import { localSettingsStore } from '../speech/settings';
import type { Transport } from '../net/transport';
import { serverUrlFromLocation, WebSocketTransport } from '../net/websocket-transport';
import { applyBoardIntent } from '../interaction/board-controls';
import { BoardInteraction } from '../interaction/board-interaction';
import { loadBundledContent } from './content';
import { syncSceneWithView } from './scene-sync';
import { wireXrMode } from './xr-mode';

export interface BootstrapTargets {
  readonly container: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly uiRoot: HTMLElement;
  /**
   * The door preview page (task #90): local play only, on its own neutral fixture, with the board
   * framed on the revealed rooms. Never the game server, never another adventure.
   */
  readonly preview?: { readonly adventure: RawContentFile; readonly adventureId: string };
}

/**
 * Phase 3 plays with a single player: in this browser with the mock GM and a bundled public
 * adventure (`?adventure=<id>`, the test dungeon by default), or on the game server
 * (`?server=ws://127.0.0.1:8787`), where the GM can run on Claude (ADR 0021) and the adventure,
 * public or private, comes from the server (ADR 0024 §6): the client then reads no adventure
 * content at all.
 */
const DEFAULT_LOCAL_ADVENTURE = 'proving-grounds';
const ROLL_METHOD_KEY = 'btb.rollMethod';

/** Bundled adventures someone can play: those with at least one party character. */
function playableAdventures(content: ContentBundle): Adventure[] {
  return [...content.adventures.values()].filter(
    (adventure) => partyCharacterIds(adventure).length > 0,
  );
}

/** The bundled adventure that local play starts with: the one in the address, or the default. */
function localAdventureId(content: ContentBundle, search: string): string {
  const asked = new URLSearchParams(search).get('adventure');
  return playableAdventures(content).some((adventure) => adventure.id === asked)
    ? asked!
    : DEFAULT_LOCAL_ADVENTURE;
}

/** The player's own default roll method, kept in this browser (ADR 0019). */
const rollPreference = {
  get: (): RollMethod | undefined => {
    try {
      const stored = localStorage.getItem(ROLL_METHOD_KEY);
      return stored === 'manual' || stored === 'virtual' ? stored : undefined;
    } catch {
      return undefined;
    }
  },
  set: (method: RollMethod): void => {
    try {
      localStorage.setItem(ROLL_METHOD_KEY, method);
    } catch {
      // Storage can be unavailable (private windows); the choice then lasts this session.
    }
  },
};

/**
 * Composition root: creates each system and connects them. Systems do not reach for each other;
 * everything they need is passed in here.
 */
export async function bootstrap({
  container,
  canvas,
  uiRoot,
  preview,
}: BootstrapTargets): Promise<void> {
  await installXrEmulatorIfRequested();

  const ui = createUiState();
  const content = loadBundledContent(preview ? [preview.adventure] : []);

  // Spoken narration (interim playtesting aid, ADR 0022): client-side only, never sent anywhere.
  const speech = new SpeechDirector(
    { engine: browserEngine(), settings: localSettingsStore() },
    (text) => ui.notify(text, 'warning'),
  );

  // Game session (on the server, or in this browser) and the client end of the protocol.
  const serverUrl = preview ? undefined : serverUrlFromLocation(window.location.search);
  let transport: Transport;
  let newGame: (adventureId?: string) => void;
  if (serverUrl) {
    let dropped = false;
    transport = new WebSocketTransport(serverUrl, {
      onOpen: () => {
        if (dropped) ui.notify('Reconnected to the game server.');
        dropped = false;
      },
      onDrop: () => {
        if (!dropped) ui.notify('Lost the connection to the game server. Reconnecting…', 'warning');
        dropped = true;
      },
    });
    // The server sets the old session aside and welcomes everyone to the new one; the page then
    // reloads (below) so nothing of the old playthrough is carried over.
    newGame = (adventureId) =>
      client.control({ type: 'new-game', ...(adventureId ? { adventureId } : {}) });
    effect(() => {
      ui.adventures.value = ui.server.value?.adventures ?? [];
    });
  } else {
    // With speech on, narration holds the table's attention for as long as it takes to say.
    const voice = speech.settings.value;
    const adventureId = preview?.adventureId ?? localAdventureId(content, window.location.search);
    // One player, playing the whole party.
    const characters = partyCharacterIds(content.adventures.get(adventureId)!);
    ui.adventures.value = playableAdventures(content)
      .filter((adventure) => !preview || adventure.id === preview.adventureId)
      .map(({ id, title }) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
    const local = startLocalGame(content, adventureId, characters, {
      ...(voice.enabled && speech.availability.value !== 'unsupported'
        ? { pacing: spokenPacing(voice) }
        : {}),
    });
    transport = local.transport;
    // A fresh page is a fresh session: back to choosing a GM, nothing carried over.
    newGame = (picked) => {
      local.stop();
      const next = new URL(window.location.href);
      if (picked !== undefined) next.searchParams.set('adventure', picked);
      if (next.href === window.location.href) window.location.reload();
      else window.location.assign(next.href);
    };
  }
  const client = new GameClient(transport, ui);
  client.onSessionChange(() => window.location.reload());
  let speaker: string | null | undefined;
  client.onUpdate((update) => {
    if (update.snapshot || speaker !== update.view.gameMasterId) ui.subtitle.value = null;
    speaker = update.view.gameMasterId;
    speech.receiveUpdate(update);
  });
  client.onNarration((chunk) =>
    speech.receiveNarration(chunk.adjudicationId, chunk.delta, chunk.done),
  );

  // Presentation.
  const renderer = createRenderer(canvas);
  const materials = createSharedMaterials();
  const scene = new TabletopScene(materials);
  // The preview frames the revealed rooms where the desktop camera looks, clear of the panel on
  // the right of the screen.
  let framed = false;
  const frameBoard = (): void =>
    scene.board.setTransform(
      scene.board.framedTransform(0.85, { x: DESKTOP_VIEW.target.x, z: 0 }, 0.45),
    );
  syncSceneWithView(scene, client, content.gameMasters, {
    // The preview frames the revealed rooms on the table each time the map changes.
    // Once, at the start: after that the view is the player's own, and a door opening or a room
    // coming into view never moves it (art direction: everyone keeps their own framing).
    onRevealed: preview
      ? () => {
          if (framed) return;
          framed = true;
          frameBoard();
        }
      : undefined,
  });

  // The fight (ADR 0035): its panel and a click on a foe both go through this model.
  const combat = createCombatModel({ ui, submit: (command) => client.submit(command) });

  // Input. Clicking a door or feature toggles it as a target, like its chip (the play model is
  // created below; the board is only clicked once the page is running).
  const interaction = new BoardInteraction(
    scene.board,
    ui,
    client,
    (objectId) => play.toggleTarget(objectId),
    combat,
  );
  const pointer = new DesktopPointer(canvas, scene.camera, interaction);
  // Your turn in a fight selects your character, so a click on the board moves it.
  effect(() => {
    const yours = combat.yourTurn.value;
    if (yours) interaction.selectCreature(yours);
  });
  const orbit = new OrbitCamera(scene.camera, canvas, DESKTOP_VIEW.target);
  const controllers = new XrControllers(renderer, scene.rig, interaction);
  const xr = new XrSessionController(renderer);
  wireXrMode({ xr, scene, ui, orbit, pointer, controllers });
  let arrival: Arrival | undefined;
  const walk = new WalkMode({
    cameraReady: () =>
      (!arrival || arrival.finished) && !characterChoice.open.value && !gmSelection.open.value,
    scene,
    ui,
    client,
    canvas,
    setOrbitEnabled: (enabled) => orbit.setEnabled(enabled),
  });

  // The location's world pack, when the game host serves one (ADR 0034): the hall, the portal and
  // the place itself. Without one the procedural tavern and map stay.
  let generation = 0;
  if (serverUrl) {
    let asked: string | undefined;
    effect(() => {
      const view = ui.view.value;
      const token = ui.server.value?.worldToken;
      const key =
        view && token && ui.connection.value === 'connected'
          ? JSON.stringify([
              token,
              view.sessionId,
              view.location.id,
              view.location.map.regions.map((r) => r.id).sort(),
              view.objects.map((o) => o.id).sort(),
            ])
          : undefined;
      if (key === asked) return;
      asked = key;
      const request = ++generation;
      walk.exit();
      arrival = undefined;
      ui.arriving.value = false;
      if (scene.worldPresentation) {
        scene.clearWorld();
        orbit.setDistanceLimits(0.5, 6);
        orbit.setView(DESKTOP_VIEW.position, DESKTOP_VIEW.target);
        orbit.setEnabled(true);
      }
      if (!view || !key || !token) return;
      loadWorldPack(worldPackBase(serverUrl, view.location.id), fetch, token)
        .then((pack) => {
          if (!pack || request !== generation || pack.manifest.locationId !== view.location.id)
            return;
          const world = new WorldPresentation(pack, scene.board);
          scene.useWorld(world);
          const latest = ui.view.value;
          if (latest) world.sync(latest);
          const { seat, arrival: entrance } = pack.manifest.hall;
          const sit = (): void => {
            orbit.setView(new Vector3(...seat.eye), new Vector3(...seat.target));
            orbit.setDistanceLimits(0.4, 4.5);
            orbit.setEnabled(true);
          };
          // A table nobody has sat down at yet: walk in from the door to your seat.
          if (latest && !latest.gameMasterId && latest.chronicle.length === 0) {
            orbit.setEnabled(false);
            ui.arriving.value = true;
            speech.announce('welcome', TABLE_WELCOME);
            const welcome = { speaker: TABLE_HOST, text: TABLE_WELCOME };
            ui.subtitle.value = welcome;
            arrival = new Arrival(scene.camera, entrance, seat, 5, () => {
              sit();
              ui.arriving.value = false;
              // Seated: the welcome makes way for the choices.
              setTimeout(() => {
                if (ui.subtitle.value === welcome) ui.subtitle.value = null;
              }, 1500);
            });
            const entranceAnimation = arrival;
            const skip = (): void => {
              if (arrival === entranceAnimation) entranceAnimation.skip();
            };
            canvas.addEventListener('pointerdown', skip, { once: true });
          } else {
            sit();
          }
        })
        .catch((error: unknown) => {
          if (request !== generation) return;
          console.error('[world] could not load the world pack', error);
          ui.notify(
            'Could not load the 3D world for this place. Showing the plain board.',
            'warning',
          );
        });
    });
  }

  // The GM's greeting and portal introduction: captioned and spoken while the view leans in over
  // the portal (slice #95).
  client.onGmSpeech(({ kind, gameMasterId, text }) => {
    if (ui.view.value?.gameMasterId !== gameMasterId) return;
    const profile = content.gameMasters.get(gameMasterId);
    ui.subtitle.value = { speaker: profile?.name ?? 'Your Game Master', text };
    speech.announce(kind, text);
    if (kind !== 'introduction') return;
    const peer = scene.worldPresentation?.manifest.hall.portal;
    if (peer && !walk.active && (!arrival || arrival.finished)) {
      const [cx, cy, cz] = peer.center;
      const from = {
        eye: scene.camera.position.toArray(),
        target: [cx, cy - 0.2, cz] as [number, number, number],
      };
      const lean = {
        eye: [cx, cy + 1.05, cz + 1.25] as [number, number, number],
        target: [cx, cy - 0.3, cz - 0.1] as [number, number, number],
      };
      orbit.setEnabled(false);
      arrival = new Arrival(scene.camera, from, lean, 3, () => {
        orbit.setView(new Vector3(...lean.eye), new Vector3(...lean.target));
        orbit.setEnabled(true);
      });
    }
  });

  const toggleGrid = (): void => {
    ui.gridVisible.value = !ui.gridVisible.value;
  };
  const togglePerf = (): void => {
    ui.perfVisible.value = !ui.perfVisible.value;
  };
  new KeyboardShortcuts({
    board: (intent) => applyBoardIntent(scene.board, intent),
    toggle: (intent) => (intent === 'grid' ? toggleGrid() : togglePerf()),
    cancel: () => interaction.cancel(),
  });

  // The grid is contextual: shown while a character is selected, during a fight, or when
  // toggled on.
  effect(() =>
    scene.board.setGridVisible(
      ui.gridVisible.value ||
        ui.selectedCreatureId.value !== null ||
        combat.encounter.value !== undefined,
    ),
  );
  effect(() => {
    scene.perfPanel.mesh.visible = ui.perfVisible.value && ui.xrStatus.value === 'active';
  });

  // Interface.
  const play = createPlayModel({
    ui,
    submit: (command) => {
      // Acting cuts off whoever is talking.
      speech.noteLocalCommand(command.type);
      client.submit(command);
    },
    preferences: rollPreference,
    hostNow: () => client.hostNow(),
    // Party templates are public content (the loader insists), so the limits are derived here too.
    resourceLimits: (templateId) => {
      const template = content.creatures.get(templateId);
      return template ? characterResourceLimits(template, content) : undefined;
    },
  });
  client.onUpdate((update) => play.receive(update.events));
  // Targets chosen by chip, by click or guessed from the words are marked on the board alike.
  effect(() => scene.board.setTargetedObjects(play.targetIds.value));
  client.onNarration((chunk) =>
    play.receiveNarration(chunk.adjudicationId, chunk.delta, chunk.done),
  );
  // Your character's card, from the template the view names: party templates are public content
  // (the loader insists), so this works for private adventures too.
  let sheet: { key: string; value: CharacterSheet | undefined } | undefined;
  const character = computed(() => {
    const own = ownTemplateId(ui.view.value);
    const key = own ? `${own.entityId}|${own.templateId}` : '';
    if (sheet?.key !== key) {
      const template = own && content.creatures.get(own.templateId);
      sheet = {
        key,
        value: own && template ? characterSheet(own.entityId, template, content) : undefined,
      };
    }
    return sheet.value;
  });
  // A handout someone just learned of comes into view, once (task #87); the Handouts list
  // reopens it.
  const handouts = createHandoutReader();
  effect(() => handouts.receive(ui.view.value));
  // Who you play, where the adventure offers a choice (slice S3). Options are public templates, so
  // the cards come from bundled content, private adventures included.
  const characterChoice = createCharacterChoiceModel({
    view: ui.view,
    describe: (templateId) => {
      const template = content.creatures.get(templateId);
      if (!template) return undefined;
      const details = characterSheet(templateId, template, content).details;
      return {
        templateId,
        name: template.name,
        line: details
          ? [details.classLine, details.species, details.background]
              .filter((part) => part !== undefined)
              .join(' · ')
          : '',
        ...(details
          ? {
              hitPoints: details.hitPointMaximum.total,
              armorClass: details.armorClass.total,
            }
          : {}),
      };
    },
    chooseCharacter: (characterId, templateId) =>
      client.submit({ type: 'ChooseCharacter', payload: { characterId, templateId } }),
  });
  const gmSelection = createGmSelectionModel({
    profiles: [...content.gameMasters.values()],
    scenarios: [...content.comparisonScenarios.values()],
    view: ui.view,
    selectGameMaster: (gameMasterId) =>
      client.submit({ type: 'SelectGameMaster', payload: { gameMasterId } }),
  });
  render(
    h(App, {
      ui,
      gmSelection,
      characterChoice,
      profiles: content.gameMasters,
      keyBindings: KEY_BINDINGS,
      play,
      combat,
      character,
      newGame,
      voice: speech,
      handouts,
      actions: {
        ...(serverUrl
          ? {
              selectGmModel: (profile: string) =>
                client.control({ type: 'select-gm-model', profile }),
            }
          : {}),
        changeGameMaster: () => gmSelection.reopen(),
        toggleGrid,
        togglePerf,
        toggleHelp: () => {
          ui.helpOpen.value = !ui.helpOpen.value;
        },
        resetBoard: () =>
          preview ? frameBoard() : applyBoardIntent(scene.board, { kind: 'reset' }),
        enterVr: () => {
          xr.enter().catch((error: unknown) => {
            console.error('[xr] could not start a session', error);
            ui.notify('Could not start VR. See the console for details.', 'warning');
          });
        },
      },
    }),
    uiRoot,
  );

  // Sizing and the frame loop. The same loop drives desktop and XR frames.
  const resize = (): void => {
    if (renderer.xr.isPresenting) return;
    const { clientWidth, clientHeight } = container;
    renderer.setSize(clientWidth, clientHeight, false);
    scene.setAspect(clientWidth, clientHeight);
  };
  new ResizeObserver(resize).observe(container);
  resize();

  const perf = new PerfMonitor();
  perf.subscribe((snapshot) => {
    if (ui.perfVisible.value) ui.perf.value = snapshot;
    if (scene.perfPanel.mesh.visible) scene.perfPanel.draw(snapshot);
  });

  if (import.meta.env.DEV || preview) exposeDevScreenHelpers(scene, canvas, walk);
  if (import.meta.env.DEV) {
    // Browser automation of whole play-throughs (dev builds only): the view and plain commands.
    Object.assign((window as unknown as { btbDev: object }).btbDev, {
      view: () => ui.view.value,
      submit: (command: Parameters<GameClient['submit']>[0]) => client.submit(command),
    });
  }

  const timer = new Timer();
  timer.connect(document);
  renderer.setAnimationLoop((timestamp) => {
    perf.beginFrame(performance.now());
    timer.update(timestamp);
    const dt = Math.min(timer.getDelta(), 0.1);
    if (arrival && !arrival.finished) arrival.update(dt);
    else if (!walk.active) orbit.update();
    controllers.update();
    scene.update(dt);
    walk.update(dt);
    renderer.render(scene.scene, scene.camera);
    perf.endFrame(performance.now(), renderer);
  });
}

/** Who speaks before a GM is chosen: the table itself. */
const TABLE_HOST = 'The table';
const TABLE_WELCOME =
  'Welcome, traveller. Come in out of the night and take your seat. Your Game Master will be with you in a moment.';

/** Dev-only helpers for browser automation: where on screen a cell or miniature is drawn. */
function exposeDevScreenHelpers(
  scene: TabletopScene,
  canvas: HTMLCanvasElement,
  walk: WalkMode,
): void {
  const toScreen = (point: Vector3 | undefined): { x: number; y: number } | undefined => {
    if (!point) return undefined;
    const ndc = point.project(scene.camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + ((ndc.x + 1) / 2) * rect.width,
      y: rect.top + ((1 - ndc.y) / 2) * rect.height,
    };
  };
  const existing = (window as unknown as { btbDev?: object }).btbDev ?? {};
  Object.assign(window, {
    btbDev: {
      ...existing,
      scene,
      walk,
      screenOfCell: (col: number, row: number) =>
        toScreen(scene.board.worldPointForCell({ col, row })),
      screenOfCreature: (entityId: string) => toScreen(scene.board.worldPointForCreature(entityId)),
      screenOfObject: (objectId: string) => toScreen(scene.board.worldPointForObject(objectId)),
      door: (objectId: string) => {
        const view = scene.board.objectView(objectId);
        return view && 'panelAngle' in view
          ? { angle: view.panelAngle, panel: view.panelVisible, state: view.currentState }
          : undefined;
      },
      walls: () => [...scene.board.drawnWalls],
      walking: (entityId: string) => scene.board.creatureWalking(entityId),
    },
  });
}
