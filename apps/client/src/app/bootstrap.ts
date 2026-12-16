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
  createGmSelectionModel,
  createPlayModel,
  createUiState,
  newHandouts,
  ownTemplateId,
  type CharacterSheet,
} from '@btb/ui';
import {
  characterResourceLimits,
  partyCharacterIds,
  type Adventure,
  type ContentBundle,
} from '@btb/content';
import type { PlayerView } from '@btb/protocol';
import type { RollMethod } from '@btb/rules';
import { computed, effect } from '@preact/signals';
import { h, render } from 'preact';
import { Timer, Vector3 } from 'three';
import { installXrEmulatorIfRequested } from '../dev/xr-emulator';
import { startLocalGame } from '../local/local-game';
import { GameClient } from '../net/game-client';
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
export async function bootstrap({ container, canvas, uiRoot }: BootstrapTargets): Promise<void> {
  await installXrEmulatorIfRequested();

  const ui = createUiState();
  const content = loadBundledContent();

  // Spoken narration (interim playtesting aid, ADR 0022): client-side only, never sent anywhere.
  const speech = new SpeechDirector(
    { engine: browserEngine(), settings: localSettingsStore() },
    (text) => ui.notify(text, 'warning'),
  );

  // Game session (on the server, or in this browser) and the client end of the protocol.
  const serverUrl = serverUrlFromLocation(window.location.search);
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
    const adventureId = localAdventureId(content, window.location.search);
    // One player, playing the whole party.
    const characters = partyCharacterIds(content.adventures.get(adventureId)!);
    ui.adventures.value = playableAdventures(content)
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
  client.onUpdate((update) => speech.receiveUpdate(update));
  client.onNarration((chunk) =>
    speech.receiveNarration(chunk.adjudicationId, chunk.delta, chunk.done),
  );

  // Presentation.
  const renderer = createRenderer(canvas);
  const materials = createSharedMaterials();
  const scene = new TabletopScene(materials);
  syncSceneWithView(scene, client, content.gameMasters);

  // Input.
  const interaction = new BoardInteraction(scene.board, ui, client);
  const pointer = new DesktopPointer(canvas, scene.camera, interaction);
  const orbit = new OrbitCamera(scene.camera, canvas, DESKTOP_VIEW.target);
  const controllers = new XrControllers(renderer, scene.rig, interaction);
  const xr = new XrSessionController(renderer);
  wireXrMode({ xr, scene, ui, orbit, pointer, controllers });

  // The location's world pack, when the game host serves one (ADR 0034): the hall, the portal and
  // the place itself. Without one the procedural tavern and map stay.
  if (serverUrl) {
    let asked: string | undefined;
    effect(() => {
      const view = ui.view.value;
      if (!view || asked === view.location.id) return;
      asked = view.location.id;
      loadWorldPack(worldPackBase(serverUrl, view.location.id))
        .then((pack) => {
          if (!pack || scene.worldPresentation) return;
          const world = new WorldPresentation(pack, scene.board);
          scene.useWorld(world);
          const latest = ui.view.value;
          if (latest) world.sync(latest);
          const { seat } = pack.manifest.hall;
          orbit.setView(new Vector3(...seat.eye), new Vector3(...seat.target));
          orbit.setDistanceLimits(0.4, 4.5);
        })
        .catch((error: unknown) => {
          console.error('[world] could not load the world pack', error);
          ui.notify(
            'Could not load the 3D world for this place. Showing the plain board.',
            'warning',
          );
        });
    });
  }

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

  // The grid is contextual: shown while a character is selected, or when toggled on.
  effect(() =>
    scene.board.setGridVisible(ui.gridVisible.value || ui.selectedCreatureId.value !== null),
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
  // A handout someone just learned of is worth a notice; the journal drawer holds the text.
  let lastView: PlayerView | undefined;
  effect(() => {
    const view = ui.view.value;
    if (!view) return;
    for (const handout of newHandouts(lastView, view)) ui.notify(`New handout: ${handout.title}`);
    lastView = view;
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
      profiles: content.gameMasters,
      keyBindings: KEY_BINDINGS,
      play,
      character,
      newGame,
      voice: speech,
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
        resetBoard: () => applyBoardIntent(scene.board, { kind: 'reset' }),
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

  if (import.meta.env.DEV) exposeDevScreenHelpers(scene, canvas);

  const timer = new Timer();
  timer.connect(document);
  renderer.setAnimationLoop((timestamp) => {
    perf.beginFrame(performance.now());
    timer.update(timestamp);
    const dt = Math.min(timer.getDelta(), 0.1);
    orbit.update();
    controllers.update();
    scene.update(dt);
    renderer.render(scene.scene, scene.camera);
    perf.endFrame(performance.now(), renderer);
  });
}

/** Dev-only helpers for browser automation: where on screen a cell or miniature is drawn. */
function exposeDevScreenHelpers(scene: TabletopScene, canvas: HTMLCanvasElement): void {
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
      screenOfCell: (col: number, row: number) =>
        toScreen(scene.board.worldPointForCell({ col, row })),
      screenOfCreature: (entityId: string) => toScreen(scene.board.worldPointForCreature(entityId)),
    },
  });
}
