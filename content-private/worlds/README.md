# World packs

Private 3D presentation of a location for the engine's world-pack renderer (engine ADR 0034).
The game server serves `worlds/<location>/pack/` at `/world/<location>/` when started with this
repository as its private content root.

## copper-hen

Built from Codex's Hearth 11 study (`content-private/creative/world/BTB-Hearth-11.html`):

    node worlds/copper-hen/export.cjs <path to BTB-Hearth-11.html> worlds/copper-hen/pack
    node worlds/copper-hen/verify.cjs

`export.cjs` writes `hall.glb` (the study's tavern, as authored), `surface.glb` and `below.glb`
(village and cellars with the daytime and lamp lighting baked into vertex colours, figures
left out) and `glows.json`. `manifest.cjs` writes `world.json`: registration to the module's
map frame, regions, reveal lists, roof hiding and door pivots. The exporter runs the manifest builder and creates the server-only delivery index and
standalone part files. The mixed reference GLBs are for offline inspection. Use the protocol 18
host for protected delivery and run the verifier after each export.
Never copy these files into the client build or `content/`; they are served only by the game server.
