import { loadPublishedWorld, isPublishedLocation } from './published-world';
import { openingFor, recordedEngine, tableWelcome } from '../speech/recordings';
import { openingCaptions } from './opening-captions';
import { WorldRequest } from './world-request';
import { FloorThrowPreview, throwFloor } from '../dice/floor';
import { fitsGlass, GlassRoll, physicalDice } from './glass-roll';
import {
  DesktopPointer,
  KEY_BINDINGS,
  KeyboardShortcuts,
  OrbitCamera,
  XrControllers,
} from '@btb/input';
import {
  createRenderer,
  desktopPixelRatio,
  createSharedMaterials,
  DESKTOP_VIEW,
  loadWorldPack,
  worldPackBase,
  WorldPresentation,
  type LoadedWorldPack,
  PerfMonitor,
  enabledSceneObjects,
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
  trainedTemplate,
  partyCharacterIds,
  type Adventure,
  type ContentBundle,
  type RawContentFile,
} from '@btb/content';
import { remainingHitDice, type RollMethod } from '@btb/rules';
import { computed, effect, signal } from '@preact/signals';
import { h, render } from 'preact';
import { Ray, Timer, Vector3 } from 'three';
import { installXrEmulatorIfRequested } from '../dev/xr-emulator';
import { startLocalGame } from '../local/local-game';
import { GameClient } from '../net/game-client';
import { PortalControls } from '../interaction/portal-controls';
import { panelNavigationKey } from '../interaction/panel-navigation';
import {
  WalkMode,
  rememberWalkingSpeed,
  rememberSnapTurn,
  rememberLookMode,
  rememberFieldOfView,
  rememberEyeLevel,
  rememberPointerLook,
} from '../walk/walk-mode';
import { Arrival } from './arrival';
import { DesktopGpuTimer } from './desktop-gpu-timer';
import {
  rememberResolution,
  rememberFrameLimit,
  rememberBackgroundLimit,
  rememberReadingSize,
  rememberTableHeight,
  DesktopFrameLimit,
} from './desktop-preferences';
import { SpeechDirector } from '../speech/director';
import { browserEngine } from '../speech/engine';
import { localSettingsStore } from '../speech/settings';
import type { Transport } from '../net/transport';
import {
  inviteProtocols,
  serverUrlFromLocation,
  WebSocketTransport,
} from '../net/websocket-transport';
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
 * adventure (`?adventure=<id>`, The Ratcatcher by default), or on the game server
 * (`?server=ws://127.0.0.1:8787`), where the GM can run on Claude (ADR 0021) and the adventure,
 * public or private, comes from the server (ADR 0024 §6): the client then reads no adventure
 * content at all.
 */
export const DEFAULT_LOCAL_ADVENTURE = 'ratcatcher';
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
  rememberResolution(ui.renderPercent);
  rememberFrameLimit(ui.frameLimit);
  rememberBackgroundLimit(ui.limitBackground);
  rememberReadingSize(ui.readingPercent);
  rememberTableHeight(ui.tableHeight);
  rememberWalkingSpeed(ui.walkPercent);
  rememberSnapTurn(ui.snapTurn);
  rememberLookMode(ui.dragLookOnly);
  rememberFieldOfView(ui.walkFov);
  rememberEyeLevel(ui.characterEyeLevel);
  rememberPointerLook(ui);
  const content = loadBundledContent(preview ? [preview.adventure] : []);

  // ADR 0022. The browser can offer local or online speech services.
  const device = browserEngine();
  const speech = new SpeechDirector(
    {
      engine: recordedEngine(device),
      recordings: true,
      dialogueOnly: true,
      settings: localSettingsStore(),
    },
    (text) => ui.notify(text, 'warning'),
  );

  // Game session (on the server, or in this browser) and the client end of the protocol.
  const serverUrl = preview ? undefined : serverUrlFromLocation(window.location.search);
  const invited =
    !preview &&
    (new URLSearchParams(window.location.search).has('invite') ||
      window.location.hash.startsWith('#btb='));
  const protocols = invited ? inviteProtocols(window.location.hash) : undefined;
  if (invited && (!serverUrl || !protocols)) {
    const button = document.querySelector('#entrance button');
    if (button) button.textContent = 'Incomplete invitation. Ask the host for a fresh link.';
    return;
  }
  let published = false;
  let transport: Transport;
  let newGame: (adventureId?: string) => void;
  if (serverUrl) {
    let dropped = false;
    transport = new WebSocketTransport(serverUrl, {
      ...(protocols ? { protocols, readyToSend: () => ui.connection.peek() === 'connected' } : {}),
      onOpen: () => {
        const button = document.querySelector('#entrance button');
        if (invited && button) button.textContent = 'Preparing the table.';
        if (dropped && !invited) ui.notify('Reconnected to the game server.');
        dropped = false;
      },
      onDrop: () => {
        const button = document.querySelector<HTMLButtonElement>('#entrance button');
        if (invited) {
          // Invalidate pending manifest and model results before accepting a new welcome.
          ui.connection.value = 'connecting';
          ui.server.value = undefined;
        }
        if (invited && button) {
          button.disabled = true;
          button.onclick = null;
          button.closest('#entrance')?.classList.remove('hall-ready');
          button.textContent = 'Waiting for the host. Check your invite if this continues.';
        }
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
    const adventureId = preview?.adventureId ?? localAdventureId(content, window.location.search);
    published = !preview && adventureId === DEFAULT_LOCAL_ADVENTURE;
    // One player, playing the whole party.
    const characters = partyCharacterIds(content.adventures.get(adventureId)!);
    ui.adventures.value = playableAdventures(content)
      .filter((adventure) => !preview || adventure.id === preview.adventureId)
      .map(({ id, title }) => ({ id, title }))
      .sort((a, b) => a.title.localeCompare(b.title));
    const local = startLocalGame(content, adventureId, characters, speech.localPacing(!!device));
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
  let arrival: Arrival | undefined;
  let speaker: string | null | undefined;
  client.onUpdate((update) => {
    if (update.snapshot || speaker !== update.view.gameMasterId) {
      if (speaker && arrival && !arrival.finished) arrival.skip();
      ui.subtitle.value = null;
    }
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
    (objectId) => {
      const view = ui.view.value;
      if (
        !view?.encounter &&
        !play.draft.value.trim() &&
        !play.clarification.value &&
        view?.you.characterIds[0] &&
        view.objects.some((o) => o.id === objectId && o.kind === 'door')
      )
        play.useDoor(objectId);
      else play.toggleTarget(objectId);
    },
    (targetId) => play.attackFoe(targetId),
    (): boolean => !walk.active && cameraReady() && !ui.helpOpen.value,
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
  const desktop = () => ui.xrStatus.value !== 'active';
  const cameraReady = () =>
    !ui.view.value?.pausedByHost &&
    desktop() &&
    (!arrival || arrival.finished) &&
    !ui.arriving.value &&
    !characterChoice.open.value &&
    !gmSelection.open.value;
  const portal: PortalControls = new PortalControls(
    scene,
    canvas,
    () => cameraReady() && !walk.active && !ui.helpOpen.value,
    () => {
      const view = ui.view.value;
      const mine = view?.creatures.filter((c) => c.controlledBy === view.you.playerId);
      return (
        mine?.find((c) => c.entityId === ui.selectedCreatureId.value)?.entityId ??
        view?.you.characterIds[0] ??
        mine?.[0]?.entityId
      );
    },
    pointer.cancelPress,
    () => {
      const rect = canvas.getBoundingClientRect();
      const panel = uiRoot.querySelector('.play')?.getBoundingClientRect();
      const bar = uiRoot.querySelector('.hud')?.getBoundingClientRect();
      const right =
        panel && panel.width && panel.left > rect.left + rect.width * 0.35
          ? panel.left
          : rect.right;
      const top = bar && bar.height ? bar.bottom : rect.top;
      return {
        width: (right - rect.left) / rect.width,
        height: Math.max(0.5, (rect.bottom - top) / rect.height),
      };
    },
  );
  effect(() => portal.setTableHeight(ui.tableHeight.value));
  const glassAvailable = signal(false);
  const onFloor = signal(false);
  const clearThrowCount = signal(0);
  const glass: GlassRoll = new GlassRoll(async (dice, signal, gesture) => {
    const work = ui.perfVisible.peek() && desktop() ? glass.measureThrow() : undefined;
    const walking = walk.active;
    const { prepareThrow } = await import('../dice/throw');
    if (walking !== walk.active) throw new Error('Perspective changed');
    signal.throwIfAborted();
    if (!walking) return prepareThrow(dice, renderer, scene, signal, undefined, gesture, work);
    const eye = walk.throwEye,
      view = ui.view.peek();
    const count = physicalDice(dice.rawDice.map((d) => d.sides));
    const floor = eye && view && throwFloor(view, eye, scene.board.walkFixtures, count);
    if (!floor || !eye || !view) {
      // Initiative can move an opponent before the first animation frame.
      if (eye && view) ui.notify('The landing is no longer clear. Your roll is in the log.');
      throw new Error('No clear floor');
    }
    let verified = view;
    const pack = scene.worldPresentation;
    return prepareThrow(
      dice,
      renderer,
      scene,
      signal,
      {
        floor,
        valid: () => {
          const next = walk.throwEye,
            current = ui.view.peek();
          if (
            !current ||
            current.location.id !== view.location.id ||
            pack !== scene.worldPresentation ||
            next?.id !== eye.id ||
            next.x !== eye.x ||
            next.z !== eye.z ||
            next.yaw !== eye.yaw
          )
            return false;
          if (verified === current) return true;
          const area = throwFloor(current, next, scene.board.walkFixtures, count);
          if (!area || area.x !== floor.x || area.z !== floor.z || area.side !== floor.side)
            return false;
          verified = current;
          return true;
        },
      },
      undefined,
      work,
    );
  });
  client.onUpdate((update) => {
    if (update.focusChanged) glass.receive({ ...update, snapshot: true });
    else
      glass.receive(
        update,
        ui.watchRolls.peek() &&
          !walk.active &&
          glassAvailable.peek() &&
          !document.hidden &&
          !play.rollPrompt.peek() &&
          !ui.helpOpen.peek() &&
          !ui.arriving.peek(),
      );
  });
  // Aiming with the player's regular camera while the throw camera is in
  // use would target something other than what is under the cursor.
  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!walk.active || !glass.active) return;
      event.stopImmediatePropagation();
      event.preventDefault();
      pointer.cancelPress();
      glass.skip();
    },
    { capture: true },
  );
  client.onSessionChange(() => glass.skip());
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || (event.code === 'KeyT' && event.defaultPrevented)) glass.skip();
  });
  document.addEventListener('visibilitychange', () => glass.skip());
  const walk: WalkMode = new WalkMode({
    throwing: () => glass.active,
    skipThrow: () => {
      if (!glass.active) return false;
      glass.skip();
      return true;
    },
    aim: () =>
      interaction.select(
        new Ray(
          scene.camera.getWorldPosition(new Vector3()),
          scene.camera.getWorldDirection(new Vector3()),
        ),
        'aim',
      ),
    useDoor: (id, actor) => play.useDoor(id, actor),
    canTalk: (id) =>
      !play.blocked.value &&
      !play.clarification.value &&
      play.targets.value.some((t) => t.kind === 'creature' && t.id === id),
    doorsBlocked: () => !!play.blocked.value,
    talk: (id) => {
      if (
        play.blocked.value ||
        play.clarification.value ||
        !play.targets.value.some((t) => t.id === id)
      )
        return;
      play.chosenRoute.value = 'intent';
      play.chosenIntent.value = 'talk';
      play.chosenTargets.value = [id];
      document.getElementById('play-text')?.focus();
    },
    cameraReady,
    scene,
    ui,
    client,
    canvas,
    onModeChange: () => {
      pointer.cancelPress();
      glass.changePerspective();
      onFloor.value = walk.active;
      ui.tooltip.value = null;
      scene.board.setObjectHover(null);
      portal.suspend(walk.active);
    },
    cancelPress: pointer.cancelPress,
  });
  wireXrMode({
    xr,
    scene,
    ui,
    orbit,
    pointer,
    controllers,
    beforeChange: () => {
      walk.exit();
      if (scene.worldPresentation) portal.detach();
    },
  });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The opening is shared by the static build and connected tables. The latter still receive
  // only the host's filtered geometry and must invalidate requests when discovery changes.
  const gate = document.getElementById('entrance');
  const enter = gate?.querySelector('button');
  const gated = published || invited;
  if (!gated) gate?.remove();
  if (invited) gate?.querySelector('#haiku-help')?.remove();
  const installWorld = (pack: LoadedWorldPack, reset = true): void => {
    const world = new WorldPresentation(pack, scene.board);
    scene.useWorld(world);
    ui.perf.value = undefined;
    const latest = ui.view.peek();
    if (latest) world.sync(latest);
    // Only the plain board uses the orbit camera. At the octagon the
    // camera stays seated and each player moves their own map.
    orbit.setEnabled(false);
    const { arrival: entrance } = pack.manifest.hall;
    const sit = (): void => {
      if (walk.active) {
        world.setWalking(true);
        portal.suspend(true);
      } else if (desktop()) portal.attach(world, reset);
      pointer.setEnabled(desktop());
      ui.arriving.value = false;
    };
    if (!latest || latest.gameMasterId || latest.chronicle.length > 0 || renderer.xr.isPresenting) {
      gate?.remove();
      sit();
      return;
    }
    world.glass.close(reduced);
    pointer.setEnabled(false);
    ui.arriving.value = true;
    scene.camera.position.set(...entrance.eye);
    scene.camera.lookAt(...entrance.target);
    const arrive = (): void => {
      gate?.remove();
      speech.playRecordings('welcome', [tableWelcome]);
      const welcome = { speaker: 'Aldric the Lawgiver', text: tableWelcome.text };
      ui.subtitle.value = welcome;
      arrival = new Arrival(scene.camera, entrance, portal.seatPose(world), 5, () => {
        sit();
        setTimeout(() => {
          speech.afterSpeech(() => {
            if (ui.subtitle.peek() === welcome) ui.subtitle.value = null;
          });
        }, 1500);
      });
      if (reduced) arrival.skip();
    };
    if (gated && enter && gate?.isConnected) {
      // The first real hall frame enables the button and uncovers the canvas.
      enter.onclick = arrive;
    } else arrive();
  };
  const failedWorld = (error: unknown): void => {
    if (invited && gate?.isConnected && enter) {
      enter.textContent = 'World unavailable. Reconnect to the host';
      enter.disabled = false;
      enter.onclick = () => window.location.reload();
      return;
    }
    gate?.remove();
    ui.arriving.value = false;
    console.error('[world] could not load the world pack', error);
    ui.notify('Could not load the 3D world for this place. Showing the plain board.', 'warning');
  };
  if (published) {
    ui.arriving.value = true;
    void loadPublishedWorld()
      .then((pack) => {
        if (!isPublishedLocation(ui.view.peek()?.location.id))
          throw new Error('Unexpected opening location');
        installWorld(pack);
      })
      .catch(failedWorld);
  }
  const requests = new WorldRequest();
  let framedLocation: string | undefined;
  if (serverUrl) {
    effect(() => {
      const view = ui.view.value;
      const token = ui.connection.value === 'connected' ? ui.server.value?.worldToken : undefined;
      const request = requests.begin(view, token);
      if (!request) return;
      const location =
        view && token ? JSON.stringify([view.sessionId, view.location.id, token]) : undefined;
      const sameLocation = !!location && location === framedLocation;
      if (!sameLocation) framedLocation = undefined;
      // Keep the existing projection while loading newly discovered scenery. A revoked
      // token or a shrinking projection must still clear immediately.
      const preserve = sameLocation && request.expansion && !!scene.worldPresentation;
      if (request.crossing) walk.changeBoard(view?.you.characterIds[0], true);
      else if (!preserve) walk.exit();
      arrival = undefined;
      ui.arriving.value = false;
      if (!preserve && scene.worldPresentation) {
        portal.detach();
        scene.clearWorld();
        ui.perf.value = undefined;
        orbit.setDistanceLimits(0.5, 6);
        orbit.setView(DESKTOP_VIEW.position, DESKTOP_VIEW.target);
        orbit.setEnabled(!renderer.xr.isPresenting);
        pointer.setEnabled(!renderer.xr.isPresenting);
      }
      if (!view || !request.load || !token) return;
      loadWorldPack(worldPackBase(serverUrl, view.location.id), fetch, token)
        .then((pack) => {
          if (!request.current()) return;
          if (!pack || pack.manifest.locationId !== view.location.id) {
            if (!preserve) walk.exit();
            if (invited) failedWorld(new Error('World unavailable'));
            return;
          }
          if (preserve) scene.clearWorld();
          installWorld(pack, !sameLocation);
          framedLocation = location;
        })
        .catch((error: unknown) => {
          if (request.current()) {
            if (!preserve) walk.exit();
            failedWorld(error);
          }
        });
    });
  }

  // Skip the active cinematic without leaving a closed pane or stale audio.
  const skipOpening = (): void => {
    if (!arrival || arrival.finished) return;
    arrival.skip();
    speech.skip();
    ui.subtitle.value = null;
  };
  canvas.addEventListener('pointerdown', skipOpening);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') skipOpening();
  });

  client.onGmSpeech(({ kind, gameMasterId, text }) => {
    const view = ui.view.value;
    if (view?.gameMasterId !== gameMasterId) return;
    const profile = content.gameMasters.get(gameMasterId);
    const lines = kind === 'introduction' ? openingFor(view.adventureId, gameMasterId) : undefined;
    const caption = {
      speaker: profile?.name ?? 'Your Game Master',
      text: lines?.map((line) => line.text).join(' ') ?? text,
    };
    if (lines) {
      const track = openingCaptions(ui.subtitle, caption);
      if (speech.settings.value.enabled) speech.playRecordings(kind, lines, track);
      else track(null, true);
    } else {
      ui.subtitle.value = caption;
      speech.announce(kind, text);
    }
    if (kind !== 'introduction') return;
    const world = scene.worldPresentation;
    if (!world) return;
    // Frame the selected character once, behind the seal. The end of the
    // shot (including Skip) already lands at the seat, so leave the map alone.
    if (desktop() && !walk.active && (!arrival || arrival.finished)) {
      portal.suspend();
      portal.attach(world, true);
    }
    if (walk.active || (arrival && !arrival.finished) || !desktop() || reduced) {
      world.glass.reveal(1);
      return;
    }
    const { portal: well } = world.manifest.hall;
    const [cx, cy, cz] = well.center;
    const lean = {
      eye: [cx, cy + 1.05, cz + 1.25] as const,
      target: [cx, cy - 0.3, cz - 0.1] as const,
    };
    pointer.setEnabled(false);
    ui.arriving.value = true;
    arrival = Arrival.introduction(
      scene.camera,
      portal.seatPose(world),
      lean,
      (progress) => world.glass.reveal(progress),
      () => {
        pointer.setEnabled(desktop());
        ui.arriving.value = false;
      },
    );
  });

  const toggleGrid = (): void => {
    ui.gridVisible.value = !ui.gridVisible.value;
  };
  const togglePerf = (): void => {
    ui.perfVisible.value = !ui.perfVisible.value;
  };
  new KeyboardShortcuts({
    ignore: panelNavigationKey,
    board: (intent) => {
      if (!scene.worldPresentation) applyBoardIntent(scene.board, intent);
    },
    toggle: (intent) => (intent === 'grid' ? toggleGrid() : togglePerf()),
    cancel: () => {
      pointer.cancelPress();
      interaction.cancel();
    },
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
    combat,
    glass: {
      onFloor: () => onFloor.value,
      available: (slots) =>
        glassAvailable.value &&
        fitsGlass(slots) &&
        (!onFloor.value || clearThrowCount.value === physicalDice(slots)),
      submit: (command, gesture) => {
        speech.noteLocalCommand(command.type);
        client.submit(command, (id) => glass.expect(id, gesture));
      },
    },
    submit: (command) => {
      // Acting cuts off whoever is talking.
      glass.skip();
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
  client.onUpdate((update) => {
    if (update.view.pausedByHost) {
      pointer.cancelPress();
      interaction.cancel();
      walk.exit();
      ui.helpOpen.value = false;
    }
    if (update.snapshot || update.view.attention) pointer.cancelPress();
    if (update.focusChanged) {
      walk.changeBoard(update.view.you.characterIds[0], !!serverUrl && !scene.worldPresentation);
      pointer.cancelPress();
      interaction.cancel();
      play.clearFocus();
      const id = update.view.you.characterIds[0];
      if (id) interaction.selectCreature(id);
    }
    play.receive(update.events);
  });
  // Targets chosen by chip, by click or guessed from the words are marked on the board alike.
  effect(() => scene.board.setTargetedObjects(play.targetIds.value));
  effect(() => {
    const area = combat.areaPreview.value;
    scene.board.setSpellArea(area?.cells ?? [], !!area?.allies.length);
  });
  client.onNarration((chunk) =>
    play.receiveNarration(chunk.adjudicationId, chunk.delta, chunk.done),
  );
  // Your character's card, from the template the view names: party templates are public content
  // (the loader insists), so this works for private adventures too.
  let sheet: { key: string; value: CharacterSheet | undefined } | undefined;
  const character = computed(() => {
    const own = ownTemplateId(ui.view.value);
    const current = ui.view.value?.creatures.find((c) => c.entityId === own?.entityId);
    const prep = current?.preparation;
    const definition = own && content.creatures.get(own.templateId);
    const source = definition && trainedTemplate(definition, current?.masteryWeapons);
    const gear = current?.gear;
    const template =
      source?.character && gear
        ? {
            ...source,
            character: {
              ...source.character,
              equipment: gear.map(({ item, quantity, equipped }) => ({ item, quantity, equipped })),
            },
          }
        : source;
    const recovery = {
      spentAmmo: gear?.map((e) => e.spent ?? 0),
      carriedGear: gear,
      spellSupplies: current?.spellSupplies,
      exhaustion: current?.exhaustion,
      dice: template?.character
        ? remainingHitDice(template.character.classes, current?.hitDiceUsed)
        : undefined,
    };
    const key = own
      ? `${own.entityId}|${own.templateId}|${JSON.stringify([prep, current?.masteryWeapons, recovery])}`
      : '';
    if (sheet?.key !== key) {
      sheet = {
        key,
        value:
          own && template
            ? characterSheet(
                own.entityId,
                prep && template.character
                  ? {
                      ...template,
                      character: {
                        ...template.character,
                        choices: { ...template.character.choices, [prep.key]: prep.ids },
                      },
                    }
                  : template,
                content,
                recovery,
              )
            : undefined,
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
    ...(gated ? { onlyProfile: 'aldric' } : {}),
    scenarios: [...content.comparisonScenarios.values()],
    view: ui.view,
    changeCampaignSettings: (overrides) => {
      if (ui.connection.value === 'connected')
        client.submit({ type: 'ChangeCampaignSettings', payload: { overrides } });
    },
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
        setPaused: (paused) => {
          const view = ui.view.value;
          if (view?.you.isHost && ui.connection.value === 'connected')
            client.submit({
              type: 'SetSessionPaused',
              payload: { paused, revision: view.pauseRevision ?? 0 },
            });
        },
        toggleGrid,
        focusCharacter: (id) => client.focusCharacter(id),
        togglePerf,
        toggleHelp: () => {
          ui.helpOpen.value = !ui.helpOpen.value;
        },
        resetBoard: () =>
          preview
            ? frameBoard()
            : scene.worldPresentation
              ? portal.reset()
              : applyBoardIntent(scene.board, { kind: 'reset' }),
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
  const drawLimit = new DesktopFrameLimit();
  const resize = (): void => {
    if (!desktop() || renderer.xr.isPresenting) return;
    drawLimit.reset();
    const { clientWidth, clientHeight } = container;
    const ratio = desktopPixelRatio(window.devicePixelRatio, ui.renderPercent.value);
    if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
    renderer.setSize(clientWidth, clientHeight, false);
    scene.setAspect(clientWidth, clientHeight);
    portal.invalidate();
  };
  new ResizeObserver(resize).observe(container);
  effect(resize);

  const perf = new PerfMonitor();
  const gpu = new DesktopGpuTimer(renderer.getContext());
  const clearPerf = () => {
    glass.clearMeasurement();
    gpu.reset();
    ui.perf.value = undefined;
  };
  canvas.addEventListener('webglcontextlost', clearPerf);
  effect(() => {
    if (!ui.perfVisible.value || !desktop()) clearPerf();
  });
  let drawnLayers = scene.camera.layers.mask;
  perf.subscribe((snapshot) => {
    if (ui.perfVisible.value && desktop() && !snapshot.xrActive) {
      ui.perf.value = {
        ...snapshot,
        gpuMs: gpu.sample(),
        diceWork: glass.measurement,
        drawLimit: drawLimit.activeLimit,
        bufferWidth: canvas.width,
        bufferHeight: canvas.height,
        sceneObjects: enabledSceneObjects(scene.scene, drawnLayers),
        modelFiles: scene.worldPresentation?.modelFiles,
      };
    }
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

  const floorPreview = new FloorThrowPreview();
  const previewCount = computed(() => {
    const slots = play.throwSlots.value;
    return slots ? physicalDice(slots) : 0;
  });
  const timer = new Timer();
  timer.connect(document);
  renderer.setAnimationLoop((timestamp) => {
    const frameStart = performance.now();
    timer.update(timestamp);
    const dt = Math.min(timer.getDelta(), 0.1);
    glassAvailable.value =
      !!scene.worldPresentation &&
      cameraReady() &&
      !handouts.current.value &&
      !ui.helpOpen.value &&
      ui.connection.value === 'connected';
    if (!glassAvailable.value) glass.skip();
    portal.setThrowView(glass.active && !walk.active);
    // The procedural board is a fallback, never a loading frame for the hall.
    if (gated && gate?.isConnected && !scene.worldPresentation) return;
    if (desktop()) {
      if (arrival && !arrival.finished) arrival.update(dt);
      else if (scene.worldPresentation) portal.update(dt);
      else orbit.update();
    }
    controllers.update();
    scene.update(dt);
    walk.update(dt);
    clearThrowCount.value = floorPreview.previewClearance(
      previewCount.peek(),
      walk,
      ui.view.peek(),
      scene.board.walkFixtures,
      scene.worldPresentation,
    );
    if (
      !drawLimit.shouldDraw(
        timestamp,
        ui.frameLimit.peek(),
        !desktop() || renderer.xr.isPresenting || glass.active,
        ui.limitBackground.peek() && !document.hasFocus(),
      )
    )
      return;
    perf.beginFrame(frameStart);
    // The dice animation can finish before Perf samples this draw. Read its
    // camera only once and keep just the layer mask for the sample.
    const camera = glass.camera ?? scene.camera;
    drawnLayers = camera.layers.mask;
    if (ui.perfVisible.peek() && desktop() && !renderer.xr.isPresenting) gpu.begin();
    try {
      renderer.render(scene.scene, camera);
      glass.draw(dt);
    } finally {
      gpu.end();
    }
    if (gated && gate?.isConnected && enter?.disabled && enter.onclick && scene.worldPresentation) {
      gate.classList.add('hall-ready');
      const model = ui.server.value?.gm;
      enter.textContent =
        invited && model?.paid && model.profile === 'haiku'
          ? 'Enter the hall with Haiku'
          : published
            ? 'Enter the hall · Free scripted GM'
            : 'Enter the hall';
      enter.disabled = false;
    }
    perf.endFrame(performance.now(), renderer);
  });
}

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
