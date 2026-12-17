# Beyond the Board • Voice Lab 03 for Windows

Extract the entire ZIP into a writable folder. Run Start.cmd. Node.js 24 LTS and npm must be on PATH. Do not open index.html directly.

On the first launch the script runs npm install for kokoro-js 1.2.1 and its dependencies in this folder. The launcher starts a loopback-only server and opens http://127.0.0.1:4883/ in your default browser. Keep the console open while listening. Close it to shut down.

Click Test sound, Load Kokoro, then Play line. On first use the server downloads the model from Hugging Face. The page displays progress. Speech is generated on your CPU. No account or API key is needed for Kokoro. The native audio player replays the most recent line. Stop prevents playback but an in-progress download or CPU job may still finish.

If setup fails, check the console for the package name or hostname. If playback fails, check the message below the playback controls. If you share a screenshot crop out any private paths and keys.

Optional metered providers require INWORLD_API_KEY or ELEVENLABS_API_KEY in the server environment. Only use the casting field for voice IDs. Playback with a metered provider sends the selected text and voice ID to that provider.

Automated checks run with node --test test.mjs ui.test.mjs and use simulated audio. No live provider or game integration is required.
