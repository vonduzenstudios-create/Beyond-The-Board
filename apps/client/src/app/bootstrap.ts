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
  PerfMonitor,
  TabletopScene,
  XrSessionController,
} from '@btb/rendering';
import { App, createGmSelectionModel, createUiState } from '@btb/ui';
import { effect } from '@preact/signals';
import { h, render } from 'preact';
import { Timer, type Vector3 } from 'three';
import { installXrEmulatorIfRequested } from '../dev/xr-emulator';
import { startLocalGame } from '../local/local-game';
import { GameClient } from '../net/game-client';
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

/** Milestone 1 plays the test dungeon offline with a single local player. */
const ADVENTURE_ID = 'proving-grounds';
const PLAYER_CHARACTERS = ['hero'];

/**
 * Composition root: creates each system and connects them. Systems do not reach for each other;
 * everything they need is passed in here.
 */
export async function bootstrap({ container, canvas, uiRoot }: BootstrapTargets): Promise<void> {
  await installXrEmulatorIfRequested();

  const ui = createUiState();
  const content = loadBundledContent();

  // Game session (local for now) and the client end of the protocol.
  const local = startLocalGame(content, ADVENTURE_ID, PLAYER_CHARACTERS);
  const client = new GameClient(local.transport, ui);

  // Presentation.
  const renderer = createRenderer(canvas);
  const materials = createSharedMaterials();
  const scene = new TabletopScene(materials);
  syncSceneWithView(scene, client, content);

  // Input.
  const interaction = new BoardInteraction(scene.board, ui, client);
  const pointer = new DesktopPointer(canvas, scene.camera, interaction);
  const orbit = new OrbitCamera(scene.camera, canvas, DESKTOP_VIEW.target);
  const controllers = new XrControllers(renderer, scene.rig, interaction);
  const xr = new XrSessionController(renderer);
  wireXrMode({ xr, scene, ui, orbit, pointer, controllers });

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
      actions: {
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
      screenOfCell: (col: number, row: number) =>
        toScreen(scene.board.worldPointForCell({ col, row })),
      screenOfCreature: (entityId: string) => toScreen(scene.board.worldPointForCreature(entityId)),
    },
  });
}
