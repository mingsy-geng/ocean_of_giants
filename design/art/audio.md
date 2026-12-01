# Audio

**The sea should be heard before it is seen.** Weather, work and wildlife are audible signals: a player who looks away
from the screen can still hear the sea get up, a hammer start, a call come in, a storm arrive. The music follows the
state of the game, and the captains answer on the ship's radio.

## The mix

Every kind of sound has its own channel and volume (src/present/audio/engine.ts, `CHANNELS`, `DEFAULT_VOL`):

| Channel                 | What plays on it                                                                                                                      | Default |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Master                  | everything                                                                                                                            | 85%     |
| Music                   | the score and the fanfare                                                                                                             | 45%     |
| Captains (voice)        | the captains on the radio; on the menu and in the Chart Room, the tour's voices                                                       | 100%    |
| Sea and wind (ambience) | the soundscape: the sea, the weather, the places, the vessels under way, piling, the underwater world                                 | 80%     |
| Machinery               | jacking, crane winches, rock in the fall pipe, the trencher's jets, the landfall's drilling rig and pull-in winch, the turbine whoosh | 80%     |
| Interface               | the cues: a call, GO, an abort, damage, a storm, the selection blip                                                                   | 80%     |

- The 3D game's **sound menu** (♪ on the ribbon) has a slider for each channel, _Mute_ (M) and _Music on/off_ (J).
  The main menu and the Chart Room have a smaller panel: master, music and voices, with the same keys.
- The levels are kept in this browser and shared by every screen: a level set in the Chart Room holds in the 3D game.
- Sound starts with the first click or key, as browsers require.
- The captains' voices duck the music; the fanfare ducks the rest of the score.

## The soundscape

The listener is the centre of the view. Every sound sits at its distance from there and is panned by where it sits
across the screen. Pulling the camera back quietens the detail (to 30% between 3 and 20 km out) while the sea keeps its
bed, so the far view sounds like open water and the close view like a working site (src/present/audio/soundscape.ts).

**The sea and the weather.** Three beds of waves and three of wind crossfade with the conditions: the waves from calm
to rough as the significant wave height goes from 0.8 to 3 m and to storm from 4.5 to 7 m; the wind from calm to rough
between 7 and 14 m/s and to storm between 18 and 24 m/s. Rain joins by the storm's intensity, the same value that draws
the rain on screen.

**The places**, faded in as the view comes near:

| Place        | What is heard                                                                                                                                                                                    |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The quay     | its water, the moorings creaking, the hum of the port; gulls, metal clanks, a ship's horn now and then (every 70-180 s)                                                                          |
| A town       | the murmur of the harbour front (quieter at night), halyards slapping on the boats, gulls; by day the church bell every 90-200 s                                                                 |
| The island   | its shore and its seabird colony by day                                                                                                                                                          |
| A beach      | the surf, calm to rough with the sea, placed where the beach is; on each of the surf's periods (7 s plus 1.6 s per metre of wave height) one wave breaking, or lapping in a calm sea below 0.9 m |
| The landfall | the surf, oystercatchers by day, and the drilling rig or the pull-in winch while they work                                                                                                       |

**The vessels.** The few nearest under way have a diesel and a bow wash by their speed, a crew boat her own twin
engines. Letting go an anchor, the chain roars out; weighing it, the windlass clanks.

**The work** (the machinery channel), each the nearest of its kind at work: a jack-up's legs jacking, a crane's winch
while a lift is on, rock rumbling down the fall pipe, the trencher's jets (heard underwater), the landfall's drilling
rig and its pull-in winch.

**Piling.** Each hammer blow is a metallic clang, arriving late by its travel through the air (up to about 3 s across
the farm). While its compressors run, the bubble curtain boils on the surface.

**The turbine whoosh.** Close to a turning turbine in view (full within 150 m of the rotor, gone by 450 m) the blades
swoosh past, one swoosh per blade pass, the rhythm following the rotor's simulated speed: a slower rotor in a wake
swooshes less often. Only a live, turning turbine makes it.

**Under the water.** In the underwater lens the surface world is muffled to a murmur (low-passed to 380 Hz) and an
underwater bed takes over. Ships' propellers carry further than their engines do above. The bubble curtain fizzes.
Each hammer blow arrives as a deep pulse at the level the noise model gives where the listener is (spreading at 15 log
r, plus absorption); from outside a curtain it arrives cut by the curtain's decibels and muffled, as bubbles damp the
high frequencies most. The animals near the view call: humpbacks, orcas, dolphins, porpoises (their real clicks are
ultrasonic; the game makes them audible), seals, and cod grunting on the foundations' reefs. In the underwater lens the player
hears the piling as the sea's life does ([systems/stakeholders.md](../systems/stakeholders.md)).

## Interface cues

Short sounds that carry meaning, on the interface channel (public/data/core/audio-v03.json, `oneshots`):

| Cue       | Sound                                           | When                                                                   |
| --------- | ----------------------------------------------- | ---------------------------------------------------------------------- |
| Call      | a ship's brass bell struck twice                | a vessel's call needs an answer; a morning to plan; a watch's handover |
| GO        | two quick rising radio beeps                    | a GO given, the storm call answered, a topside set on its jacket       |
| Abort     | a deck alarm: three short klaxon blasts         | a lift aborts, a consent breach                                        |
| Damage    | heavy steel crunching and a long scraping creak | something is damaged                                                   |
| Storm     | distant thunder rolling over a rough sea        | a storm call opens                                                     |
| Selection | a short electronic blip                         | a vessel is selected                                                   |

Until a cue has loaded, a simple tone with the same contour stands in, so no cue is ever silent.

## Music

### In the 3D world

Four instrumental tracks crossfade by the state of the game, and a fanfare marks the milestones
(public/data/core/music.json; the rule in src/shell/director.ts):

| Track       | When                                                            | What it sounds like                                                                                                                                                                             |
| ----------- | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Calm**    | by day, nothing pressing                                        | unhurried nautical folk-orchestral in a major key, about 88 bpm: pizzicato strings, harp arpeggios, celesta and glockenspiel, a soft accordion melody, light hand percussion like lapping waves |
| **Busy**    | your own vessels lifting, jacking or piling                     | an industrious, cheerful montage, about 112 bpm: a marimba and pizzicato ostinato, snare and shaker, friendly horns and trombones, a whistled-style flute, banjo accents                        |
| **Storm**   | the sea is up, or a storm call is open                          | tense and driving in D minor, about 96 bpm: a relentless low string ostinato, taiko and timpani, deep brass, dark cello and bassoon, a rising wind-like drone; no triumphant resolution         |
| **Night**   | after dark                                                      | a quiet lullaby for a ship at night, about 70 bpm: felt piano, solo cello, a distant music-box glockenspiel                                                                                     |
| **Fanfare** | the export system energised, First Power, the end of a campaign | about 16 s of bright brass, timpani, bells and soaring strings, ending on a warm chord                                                                                                          |

- **"The sea is up"** means waves over 2.2 m or wind at the hook over 13 m/s while building; in Operate, where the
  winter sea off Cornwall is over 2 m most days, waves over 4.5 m or wind over 20 m/s, so the storm music is kept for a
  gale. Storm wins over night, night over busy, busy over calm.
- A new state must hold for **8 seconds** before the music moves, so a passing gust or a short lift doesn't flick it;
  then the tracks crossfade over a few seconds.
- The fanfare drops the score to 15% for about 15 seconds and brings it back.
- A captain on the radio ducks the music to 35% until a moment after the line ends.

### On the menu and in the Chart Room

The main menu has its own title theme and the Chart Room its own theme for the months of development
(src/present/audio/jukebox.ts). Each loops with a fade across its seam (2.5 s) so the loop is never heard, follows the
same master and music levels, and ducks under the tour's voice. M and J work on these screens too.

## Voices

### The captains on the radio

Sixteen vessels and crews have a master with a voice and a short script: 11 lines each, 176 in all
(public/data/core/captains.json).

| Vessel        | Kind                            | Master                                                                        |
| ------------- | ------------------------------- | ----------------------------------------------------------------------------- |
| Sea Giant     | turbine installation jack-up    | Captain Ingrid Vos: calm, dry, Danish, thirty years at sea                    |
| Anvil         | monopile installation vessel    | Captain Dmitri Kovač: a booming, jovial Croatian                              |
| Heron         | TP installation jack-up         | Captain Amara Okafor: precise and brisk, British-Nigerian                     |
| Spindle       | cable-lay vessel                | Captain Tomás Ferreira: patient and grandfatherly, Portuguese                 |
| Mole          | trenching support vessel        | Captain Siobhan MacLeod: cheeky and quick, Scottish                           |
| Atlas         | semi-submersible crane vessel   | Captain Hendrik Brandt: formal and exact, German                              |
| Lodestar      | export cable-lay vessel         | Captain Mei Lin Tan: upbeat and fast, Singaporean                             |
| Beacon        | service operation vessel        | Captain Rosa Delgado: warm and motherly, Spanish                              |
| Landfall crew | onshore, at the landfall        | Foreman Gareth Pryce: cheerful, Welsh, on a walkie-talkie                     |
| Sounder       | survey vessel                   | Captain Astrid Haugen: careful and softly spoken, Norwegian                   |
| Swift         | crew transfer vessel            | Skipper Jory Tremayne: a cocky young Cornishman                               |
| Tern          | crew transfer vessel            | Skipper Kerensa Pascoe: cheerful, Cornish, laughing easily                    |
| Bulldog       | anchor-handling tug             | Captain Marek Nowak: gruff and unhurried, Polish                              |
| Rockfall      | fall-pipe rock placement vessel | Captain Pieter Claes: deadpan, Flemish                                        |
| Carrier       | monopile feeder barge           | Captain Ramon Santos: easy-going, Filipino                                    |
| Shire         | jacket barge under tow          | Skipper Wade Fournier: plain-spoken, Canadian; he takes his orders from Atlas |

**The events** each captain has lines for:

| Event   | When                                           | Lines | Example (Sea Giant)                           |
| ------- | ---------------------------------------------- | ----- | --------------------------------------------- |
| select  | the vessel is clicked, or a call of hers waits | 3     | "Vos here. Legs are ready when you are."      |
| go      | you send her                                   | 2     | "Legs going down. Here we go."                |
| weather | you try to send her outside her limits         | 1     | "Too much wind at the hook. We wait."         |
| stop    | her step aborts or pauses                      | 1     | "Abort the lift! Wind's over the limit."      |
| resume  | work starts again after the weather            | 2     | "There's our window. Lifting again."          |
| annoyed | four clicks on her within 2.6 s                | 2     | "Every time you click, a blade gets nervous." |

**How they sound.** Every line plays through a ship's-radio chain: band-limited to 320 Hz-3.6 kHz, a presence peak, a
soft overdrive, and a burst of squelch at each end. One voice is on the air at a time, and a captain never says the
same line of an event twice running. While a captain speaks, an orange on-air light glows on the portrait, and the
line appears on the vessel's card and on the radio line.

**When they speak** (src/shell/director.ts): the masters of your own vessels and of the selected one speak up; any
master may give a _resume_ line when the weather lets work start again, but at most one such line every 6 s across
the fleet. A call's
_select_ line comes at most every 25 s from the same captain. Captains are silent in turn-based play, so a day's jump
isn't a wall of voices. Shire's skipper speaks when his barge sails and when it runs from a storm.

### The advisors and the tour

The advisors speak in text everywhere in play: the Chart Room's cards and bubbles, the copilot, the notices. Their
voices are heard in the **tour**, the narrated walk round the Chart Room (16 steps; public/data/tutorial/tutorial.json),
each step spoken by the advisor who owns that part of the room:

| Advisor              | Voice                              | Steps                                                                                                                                                |
| -------------------- | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| The CFO              | a young woman with an Irish accent | the welcome, the month and the money, the lease round, a month's turn, the board, the ledger, the compass, the auction and contracts, FID, the close |
| The Chief Engineer   | an American man                    | the surveys, the chart, the lenses, the Drawing Board, the drafts                                                                                    |
| The Head of Consents | an Australian man                  | the consent and its stakeholders                                                                                                                     |

The music ducks under each step. The tour's voice can be turned off (its speaker button) and the steps read as text.

### The demo's narrator

The guided demo of a turbine going in (an experience for a kiosk) is narrated beat by beat, ten lines over about three
minutes, with captions. A touch pauses the narration with the demo.

## Sound settings at a glance

| Where                                      | Controls                                                                         |
| ------------------------------------------ | -------------------------------------------------------------------------------- |
| 3D game, ♪ on the ribbon                   | Master, Music, Captains, Sea and wind, Machinery, Interface; Mute (M), Music (J) |
| Main menu (_Sound_) and the Chart Room (♪) | Master, Music, Voices; Music (J), Mute (M)                                       |
| The tour                                   | voice on or off                                                                  |
| Anywhere                                   | M mutes everything; J turns the music on or off                                  |

Music, voices and sounds are data in the content pack (`audio`, `music`, `captains`), so a mod can add a track, a
captain's lines or a place's sounds ([../../docs/EXTENDING.md](../../docs/EXTENDING.md)).

Related: [art-direction.md](art-direction.md) · [interface.md](interface.md) · [construct.md](../construct.md) ·
[onboarding.md](../onboarding.md)
