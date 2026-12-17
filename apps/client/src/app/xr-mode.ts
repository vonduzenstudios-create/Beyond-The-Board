import type { DesktopPointer, OrbitCamera, XrControllers } from '@btb/input';
import type { TabletopScene, XrSessionController } from '@btb/rendering';
import type { UiState } from '@btb/ui';

/**
 * Switches between desktop and VR presentation. Both show the same session state; only the
 * camera, input adapters and in-world panels change.
 */
export function wireXrMode(deps: {
  readonly beforeChange: () => void;
  readonly xr: XrSessionController;
  readonly scene: TabletopScene;
  readonly ui: UiState;
  readonly orbit: OrbitCamera;
  readonly pointer: DesktopPointer;
  readonly controllers: XrControllers;
}): void {
  const { xr, scene, ui, orbit, pointer, controllers } = deps;

  void xr.availability().then((availability) => {
    ui.xrStatus.value = availability;
    console.info(`[xr] immersive-vr availability: ${availability}`);
  });

  controllers.onChange((inputs) => {
    ui.xrInputs.value = inputs.map((input) => ({
      handedness: input.handedness,
      profiles: input.profiles,
      isHand: input.isHand,
    }));
  });

  xr.onChange((active) => {
    deps.beforeChange();
    ui.xrStatus.value = active ? 'active' : 'supported';
    scene.setXrMode(active);
    orbit.setEnabled(!active && !scene.worldPresentation);
    pointer.setEnabled(!active);
    controllers.setEnabled(active);
    scene.perfPanel.mesh.visible = active && ui.perfVisible.value;
    console.info(`[xr] session ${active ? 'started' : 'ended'}`);
  });
}
