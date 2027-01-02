# PRD-002: Resonance Guide on the Raspberry Pi, run from a phone

Outcome: outcomes/resonance-guide-v3.md in tjgionet/minimum-viable-factory.
Personas: chanters, session facilitator

The Resonance Guide runs on a Raspberry Pi in the hall, and the facilitator runs it from a phone. It needs no screen, no computer and no internet there. It can play through a Bluetooth speaker as well as by cable. What the web app already promises about the tone stays as it is, with one exception: when the speaker drops out, silence comes at once and not over the fade time. Everything that is not a promise, such as colours, layout and the starting value of each setting, may change whenever it works better.

## Done when
- When the Pi starts, the guide is ready by itself, unlocked and silent, with the speaker it used before
- From the phone the facilitator can lock, unlock and change every setting, also while the tone plays, and what they set stays set
- The phone shows what the guide is really doing; if a press is not done, or the speaker is gone, it says so
- When phones disagree, the last press wins, and every phone shows the result
- When the phone sleeps, leaves or loses its connection, the guide goes on as it was
- Nobody can control the guide, or see what it hears, without the PIN
- Where the Pi finds no Wi-Fi it knows, it makes its own, with a password, and the phone works the same on it
- The guide still answers the phone after a session of an hour
- A Bluetooth speaker is found, paired and chosen on the phone, with no computer, and is remembered
- When the speaker drops out there is silence, from every output, until it is confirmed back; then the tone fades in, at the volume it had
- When the speaker is gone for 5 minutes while the guide is locked, the guide unlocks itself
- The guide listens only with the room's microphone, never the speaker's
- When the microphone is unplugged while the guide is locked, the guide unlocks itself, and the phone says why

## Jobs

### J-2 The Raspberry Pi version the owner liked
Requires: J-1. Anchors: `pi/`, `src/`.

- When the Pi starts, the guide is ready by itself, unlocked and silent, with the speaker it used before [subject: when the computer starts; serves 1]
- From the phone the facilitator can lock, unlock and change every setting, also while the tone plays, and what they set stays set [subject: running the guide from the phone; serves 2]
- The phone shows what the guide is really doing; if a press is not done, or the speaker is gone, it says so [subject: what the phone shows; serves 3]
- When phones disagree, the last press wins, and every phone shows the result [subject: two phones; serves 4]
- When the phone sleeps, leaves or loses its connection, the guide goes on as it was [subject: a phone that leaves; serves 5]
- Nobody can control the guide, or see what it hears, without the PIN [subject: who may control it; serves 6]
- Where the Pi finds no Wi-Fi it knows, it makes its own, with a password, and the phone works the same on it [subject: its own network; serves 7]
- The guide still answers the phone after a session of an hour [subject: a long session; serves 8]
- A Bluetooth speaker is found, paired and chosen on the phone, with no computer, and is remembered [subject: choosing a speaker; serves 9]
- When the speaker drops out there is silence, from every output, until it is confirmed back; then the tone fades in, at the volume it had [subject: the speaker dropping out; serves 10; refines J-1#4]
- When the speaker is gone for 5 minutes while the guide is locked, the guide unlocks itself [subject: a speaker that stays away; serves 11; refines J-1#8]
- The guide listens only with the room's microphone, never the speaker's [subject: the microphone it listens with; serves 12]
- When the microphone is unplugged while the guide is locked, the guide unlocks itself, and the phone says why [subject: the microphone unplugged; serves 13; refines J-1#8]
