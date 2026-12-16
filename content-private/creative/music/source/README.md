# BTB Music 02

Open BTB-Music-02.html offline in Chrome or Edge. Click the music label and toggle combat. Switch between Battle Theme and Hope to compare. Hear GM uses the browser voice. Open voice clip plays a local file without uploading it. Reading GM and NPC lines is a prototype option.

## Integration

Copy the apps subtree into the project. On the GitHub main revision with SpeechDirector, use git apply --check main.patch before applying main.patch. The older local workspace already installs music and watches browser speech. Avoid installing twice. Bind future combat to music.setCombat(active) using public encounter state. Unknown location IDs stay silent.

The Web Audio gain stage drops by 10 dB with a 25 ms time constant, holds for 300 ms after the final speaker and recovers with a 220 ms time constant. Call music.followVoice(audio) for each HTML audio voice and call the returned cleanup function on removal. For raw Web Audio call music.setSpeaking(true, uniqueId) at playback start and false with the same ID on completion, cancellation or failure. Dispose on teardown.

## Rebuild and test

With Node 24, run node build.cjs followed by the path to BTB-Glass-06-Hearth-11.html. Run node test.cjs with Playwright and Chrome installed. The media fixture uses hope.mp3 to exercise the same playback events as a local voice recording. Browser speech needs a working system voice. See apps/client/public/music/CREDITS.md for track licenses.
