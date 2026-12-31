# PRD-001: Resonance Guide, from the version the owner liked

Outcome: outcomes/resonance-guide-v2.md in tjgionet/minimum-viable-factory.
Personas: chanters, session facilitator

What the owner wants: a guide that helps people keep a single-pitch chant steady in a large resonant hall. It listens to the room, finds the pitch the voices hold, and plays that pitch quietly through the hall's speakers, so the chanters can come back to it. The people set the pitch and the guide helps them keep it. It is a web app, made so that it can later run on a Raspberry Pi. It starts from the version the owner tried and liked, and keeps it. Everything that is not a promise below, such as colours, layout and the starting value of each setting, may change whenever it works better.

## Done when
- The tone starts only once the room has held one clear pitch above the threshold for the start wait, and it plays that pitch
- The tone never jumps: it moves to a new pitch only after the voices have held it for the wait before following, and then no faster than the set speed; when voices return during a fade out (line 7), only the wait is skipped, never the speed
- The guide subtracts its own tone from what it hears, so only voices keep it going or move it
- The tone always fades in and out over the set fade time, starting from silence, and a fade out ends in silence unless returning voices interrupt it
- Outside a fade the tone plays at full output, and nothing in the app sets its volume
- When the room stays below the threshold, or has no clear pitch, for the quiet wait, the tone fades out
- If the voices hold one clear pitch above the threshold for the return wait while the tone is fading out, the fade stops, and the tone fades back up to full from the level it had reached and moves to that pitch at the set speed; the fade after unlocking is never interrupted
- Unlocked, the guide is silent and does not listen, until someone locks it again
- The threshold, the waits, the speed and the fade time can be changed in the app, also while the tone plays

## Jobs

### J-1 The version the owner liked
Requires: nothing. Anchors: `src/`.

- The tone starts only once the room has held one clear pitch above the threshold for the start wait, and it plays that pitch [subject: starting the tone; serves 1]
- The tone never jumps: it moves to a new pitch only after the voices have held it for the wait before following, and then no faster than the set speed; when voices return during a fade out (line 7), only the wait is skipped, never the speed [subject: following a new pitch; serves 2]
- The guide subtracts its own tone from what it hears, so only voices keep it going or move it [subject: its own tone; serves 3]
- The tone always fades in and out over the set fade time, starting from silence, and a fade out ends in silence unless returning voices interrupt it [subject: fading in and out; serves 4]
- Outside a fade the tone plays at full output, and nothing in the app sets its volume [subject: full output; serves 5]
- When the room stays below the threshold, or has no clear pitch, for the quiet wait, the tone fades out [subject: quiet or no clear pitch; serves 6]
- If the voices hold one clear pitch above the threshold for the return wait while the tone is fading out, the fade stops, and the tone fades back up to full from the level it had reached and moves to that pitch at the set speed; the fade after unlocking is never interrupted [subject: voices during a fade out; serves 7]
- Unlocked, the guide is silent and does not listen, until someone locks it again [subject: unlocked; serves 8]
- The threshold, the waits, the speed and the fade time can be changed in the app, also while the tone plays [subject: changing the settings; serves 9]
