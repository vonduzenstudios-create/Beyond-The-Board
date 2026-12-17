# Hearth 11 · The Copper Hen on the square

Private presentation prototype for desktop review. Keep the two standalone pages private. The project repository, Quest build, GM and adventure rules are unchanged.

## Try it

- Press 4 for the Copper Hen door, F for first person and E to open it. Walk in with W. Turn around to see the square, the well and the bridge. Leave the door open and switch back to the table. The roof lifts when the scout is inside.
- The Go to inn shortcut puts the scout in the common room. Village view and Inn view change the framing on the same map. M opens travel shortcuts.
- Behind the bar, stand on the near side of the hatch. Use E on foot or Space at the table to lift the lid, then use it again to descend. On the table, click the hatch to approach it. Climb the stairs to return to the bar.
- The rear yard has its original alternate entry to the underground passage. Try the two windows and the stone cover. Crossing an above-ground threshold never loads a separate street.

## Source

This is a patch for the exact original BTB-Hearth-10d.html and BTB-Glass-06.html studies. Save them alongside the extracted Source folder. Run with Node.js from this directory. The second input is optional.

    node Source/link.cjs BTB-Hearth-10d.html BTB-Glass-06.html

The builder unpacks the two study meshes, separates the lid and shutters, cuts the existing boards and terrain over the original stairs, and fits the drain arch to the actual yard. Source/bank.cjs finishes the back of the drain where it meets the public lane. The basement package drops the entire older K mesh set. The original inn and street are never drawn together with a copy.

The village holds door, window, hatch and yard state. The hidden lower scene retains visited basement rooms between trips during the session. The rehearsal travel menu still allows explicit jumps and resets. The runtime retains Inn as an internal key for the lower map to stay compatible with the study host. This is a local desktop demonstration. The mesh offsets and HTML patches are specific to these inputs.

## Checks

With Playwright and desktop Chrome available, run these checks in a scratch directory. They produce local screenshots, logs and instrumented test copies.

    node route.cjs
    node cross.cjs
    node tour.cjs glass

The first script uses the unmodified output pages and verifies offline startup, movement through the door and back out, roof behavior, travel shortcuts and the character sheet. The other checks use temporary scene probes to set positions and inspect state. They cover both windows, a tabletop approach to the hatch, first-person descents, the stairs and the rear route. checksums.txt contains the input and output SHA-256 digests.
