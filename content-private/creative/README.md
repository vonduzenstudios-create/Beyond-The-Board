# Beyond the Board · private desktop references

Open [Glass 06 with Hearth 11](world/BTB-Glass-06-Hearth-11.html) locally. These prototypes contain spoilers and simulated outcomes. Keep them out of public builds. See [controls](world/Changes.md) and [department decisions and holds](HANDOFF.md).

| Part | How it connects to the engine |
| --- | --- |
| [World](world), [source](world/Source) and [3D studies](world/studies) | Use the town, interiors, underground map and portal as visual references. The client scene synchronizer draws only what the player projection reveals. |
| Travel and doors | Try **4 → F → E → W** to enter the inn and **M** for travel. Keep the street and inn continuous. Send consequential moves and interactions through session validation and render committed changes. |
| Camera and eye height | Preserve Hearth 11’s standing eye height and per-player framing. Switch between table and first person without moving the character or resetting doors. |
| [Glass UI](ui) and dice | Bind sheets to the selected projected character. The engine dice lab presents the existing roll once across view changes. |
| [Voice](voice), [effects](sfx) and [music](music) | Pair Kokoro or the 54 recorded prompts with subtitles. Play effects once per visible event, crossfade tracks and lower music during speech. |
| [Earlier builds](archive) | Portal 04–08, Village 09/09B and Glass 03/04b preserve earlier framing, maps and interface behavior for comparison. |
| [Tests and notes](qa) | Historical playtest logs and two proposed regression plans. Compare against current fixes. World browser checks live in route.cjs, cross.cjs and tour.cjs under world. Voice tests live in voice/kokoro. |
| [Coordination board](board) | Local Windows progress display and approval alerts, independent of gameplay. Live reports stay local. |

Run `node creative/verify.cjs` from the repository root to check file integrity. This does not run gameplay tests.

**Pending transfer** · Hearth 12 [desktop preview](https://chatgpt.com/library?file_id=libfile_58deda8efe0c8191a6e8bb7cc228a767&account_id=personal) and [Quest kit](https://chatgpt.com/library?file_id=libfile_7f9fac8f4ed48191b77a114245a156b3&account_id=personal) require the owner's Library access. The [scene audit](world/BTB-06-Scene-Audit.md) records the experiment.

**Ongoing handoff** · Push new private work as it develops to Beyond-The-Board-Content on `coordination/creative-references-20261216`. Update this index and SHA256SUMS, verify the remote commit and record any missing files. Keep credentials, live saves and machine settings local.
