/**
 * Development only: installs Meta's Immersive Web Emulation Runtime (IWER) so the WebXR path can
 * be exercised in a desktop browser or headless test without a headset. Enabled by adding
 * `?xr-emulator` to the dev server URL. Never included in production builds. Emulation is not
 * hardware verification.
 */
export async function installXrEmulatorIfRequested(): Promise<boolean> {
  if (!import.meta.env.DEV) return false;
  if (!new URLSearchParams(window.location.search).has('xr-emulator')) return false;
  const { XRDevice, metaQuest3 } = await import('iwer');
  const device = new XRDevice(metaQuest3);
  device.installRuntime({ forceInstall: true });
  console.info('[xr] IWER emulator installed (Meta Quest 3 profile)');
  return true;
}
