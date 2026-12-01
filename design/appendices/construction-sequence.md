# How an offshore wind farm is built

Background on the real industry the game models: the construction sequence, its vessels and its weather limits.

A farm is built by several **workstreams**. Each has its own vessels and its own **weather limits**, and they depend
on one another. A turbine site passes through them in order.

## The big picture

A 1 GW farm takes 2–3 years from the start of onshore works, and about a third of vessel time is often lost waiting
on weather ([BVG Associates guide](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning)).
The usual order of campaigns is:

1. Onshore substation and onshore export cable, including the landfall.
2. Foundations.
3. Offshore substation(s).
4. Array cables.
5. Offshore export cable.
6. Turbines.

The campaigns overlap, and the order varies by project. Dogger Bank A laid its array cables (Viking Neptun, buried by
Living Stone) before turbine installation by _Voltaire_ ([Dogger Bank](https://doggerbank.com/construction/offshore/)).
The BVG guide describes array cables pulled in after the turbine is up. Either way, a turbine exports power only when
its cable, the substation and the export system are all complete and energised.

**Each turbine site**, in order of dependency:

1. Seabed ready: surveyed, cleared of munitions (UXO) and boulders.
2. Monopile, by a floating heavy-lift vessel.
3. Scour rock, by a fall-pipe vessel, and the transition piece, by a jack-up.
4. Array cable laid and pulled in by a cable-lay vessel (CLV), once the scour rock and TP are in; then buried by a
   trencher from a trenching support vessel (TSV).
5. Tower, nacelle and three blades, by a turbine installation jack-up (WTIV), once the TP is in.
6. Termination and commissioning, from a service operation vessel (SOV), once the cable is buried, the turbine is up
   and the export system is energised. Then power.

**Transmission**, in parallel:

1. Landfall: ducts drilled under the beach (HDD) and the transition joint bay.
2. The reactive compensation station (RCS): jacket, then topside. The offshore substation (OSS): jacket, then topside.
3. Export cable from the landfall to the RCS, then from the RCS to the OSS.
4. The export system energised from shore.

## Foundations: floating heavy-lift vessels

- **Monopiles:**
  - Steel tubes up to about 10–11 m in diameter.
  - Installed by floating heavy-lift vessels on dynamic positioning (DP): DEME _Orion_ (5,000 t crane), Boskalis
    _Bokalift 2_ (4,000 t), OHT _Alfa Lift_, Seaway _Strashnov_.
  - The pile lies in deck saddles. An **upending hinge** raises it to vertical, then a **motion-compensated pile
    gripper frame** over the side holds it while a hydraulic **hammer** drives it
    ([Boskalis](https://magazine.boskalis.com/issue10/us-wind-bokalift-2),
    [TWD Svanen gripper](https://twd.nl/projects/monopile-gripper-svanen/),
    [Kongsberg on Alfa Lift](https://www.offshore-energy.biz/macgregor-orders-kongsberg-maritimes-pile-gripper-guidance-system-for-oht-alfa-lift/)).
- **Monopile timings on site**
  ([BVG](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-1-foundation-installation/)):
  - Positioning: 2 h floating, 4 h jack-up.
  - Preparation: 1 h. Lift and position: 1 h.
  - Driving: 6 h. Pile driving alone is about 3,500 blows, 1.5–4.5 h.
  - Grouting: 2 h.
  - The full cycle is **2–3 days per monopile**, including transit and weather.
- **Jackets:**
  - Four-legged steel lattices on pin piles, used for deeper water and most substations.
  - **Pre-piling:** a template on the seabed guides the piles, and the jacket is set onto them later.
  - **Post-piling:** piles are driven through sleeves on the jacket's legs.
  - Timings: lift and position 4 h, driving 8 h, grouting 2 h. The cycle is **3–5 days per jacket**.
- **Noise mitigation:** bubble curtains or noise-mitigation tubes round the pile during driving; piling pauses in
  marine-mammal seasons.
- **Transition piece (TP):**
  - The yellow collar carrying the boat landing, ladders, work platform and cable entry. It is bolted or grouted onto
    the monopile.
  - It is usually installed by the same vessel straight after the pile
    ([BVG](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-1-foundation-installation/)).
    Two-vessel strategies use a separate jack-up: _Seajacks Scylla_ installed monopiles and TPs at Deutsche Bucht
    ([4C Offshore](https://www.4coffshore.com/vessels/vessel-seajacks-scylla-vid1265.html)). "TP-less" monopiles bolt
    the tower directly to the pile.

## Scour protection: fall-pipe vessels

Tide and waves dig a hole round a monopile (the horseshoe vortex), so rock is placed round it (DNV-RP-0618; the CIRIA
Rock Manual; [BOEM, Ocean Wind 1](https://boem.gov/renewable-energy/state-activities/boemow1constructionactivities)):

- **Two layers:** a **filter layer** of gravel (e.g. 25–130 mm at Meerwind) that stops the seabed washing out through
  the armour, then an **armour layer** of stones heavy enough to stay put in the design storm (0.2–0.45 m at West of
  Duddon Sands; 100–700 kg at Meerwind), at least two to three stones thick. It reaches at least 2, and up to 5, pile
  diameters from the pile.
- **When:** the filter layer is often placed before piling (the pile is driven through it) and the armour after; some
  projects place a single wide-graded layer in one visit.
- **Fall-pipe vessels** do it: Van Oord _Nordnes_ and _Stornes_ (27,000 t), Boskalis _Seahorse_ (17,500 t) and
  _Rockpiper_ (23,500 t), DEME _Flintstone_ (about 20,000 t) and _Yellowstone_ (37,000 t), Jan De Nul _Simon Stevin_
  and _Joseph Plateau_ (about 32,000 t).
  - They load at a quarry's quay by conveyor, carry several piles' worth, and hold position on DP beside the pile.
  - Excavators and conveyors carry the rock from the holds up a tower over a moonpool, down a **flexible fall pipe**
    with a remotely operated vehicle (**ROV**) on its end that steers it to within a metre or two of where the rock
    must go.
  - Side-stone dumping vessels place rock in shallower water or close in.
- **Cables cross it** in a cable protection system (articulated shells and bend restrictors), sometimes held down by
  a rock berm.

## Turbines: jack-ups

- The vessel jacks up beside the foundation, often with a gangway onto the TP. Then it lifts the **tower**
  (pre-assembled at port and shipped upright), the **nacelle with hub** (the rotor-nacelle assembly), and the
  **blades one at a time**, turning the rotor between lifts. This is current preferred practice
  ([BVG turbine installation](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-6-turbine-installation/)).
- About **24 h on site per turbine**. The cycle is **1.5–4 days** including loading, transit and weather.
- Blade lifts are the most wind-sensitive, typically limited to **about 13 m/s at hub height** with modern yokes.

## Crane lifts, as they are done

- **The load hangs plumb** under the boom tip. A crane can only hoist (wire length), slew (turn about its king pin)
  and luff (raise or lower the boom, which sets the radius). A load never moves in a straight line through the air: it
  follows the arc of the slew while the radius and height change.
- **Luffing range:** a boom works between its steepest and flattest angles; capacity falls with radius, so vessels
  position to keep lifts at short radius. The hook block and sheaves keep the hook a few metres below the boom tip at
  the top of its travel.
- **Motions are sequential and slow:** hoist clear of the deck, slew, luff, then lower; every start and stop is
  gentle, and the last metres are at creep speed onto guide pins.
- **Tag lines and tugger winches** on the boom control the load's rotation: it turns with the slew, and is squared up
  before set-down. Wind at the hook sets a pendulum sway, which the tag lines damp.
- **Blades** are lifted one at a time in a **yoke** that clamps the blade near its **centre of gravity** and holds it
  level. The blade is raised to hub height and moved **horizontally, root first**, onto the hub's pitch-bearing
  flange.
- **Between blades, the rotor is turned** by a turning gear (or the rotor lock and a turning tool) so that the next
  empty flange points the right way.
- **Nacelles, towers, TPs, jackets and topsides** are lowered vertically onto their flanges or pins.
- **Limits:** lifts stop at a wind limit measured at the hook (see the table below); blade lifts are the most
  sensitive.

## Offshore substation (OSS)

- The **jacket** goes in first (pin piles, then the jacket, or post-piled).
- Then the **topside** is floated out from the fabrication yard **on a barge** and lifted onto it by a heavy-lift
  vessel
  ([BVG OSS](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-2-offshore-substation-installation/)).
  Semi-submersible crane vessels such as Heerema's _Sleipnir_ (220 × 102 m, two 10,000 t cranes, operating draught
  12–32 m) do both lifts ([Wikipedia](https://en.wikipedia.org/wiki/SSCV_Sleipnir);
  [East Anglia Three jacket](https://www.offshorewind.biz/2025/08/18/sleipnir-installs-jacket-foundation-for-east-anglia-three-offshore-substation/);
  [Hornsea 3](https://www.offshorewind.biz/2026/03/31/first-hornsea-3-offshore-substation-stands-complete/)).
- **Weights:**
  - An HVAC topside weighs **1,200–3,000 t**; Nordsee One's is about 2,200 t.
  - An HVDC converter topside weighs 12,000–18,000 t; HelWin1's measures 75 × 50 × 23 m
    ([Building Offshore Wind in Ireland](https://offshore-wind.ie/guide/2-manufacturing-overview/2-6-offshore-substation/)).
- **Hook-up and commissioning** follow: cable pull-ins, terminations, then energisation from shore.

## Reactive compensation station (RCS)

Long HVAC export cables generate reactive power. Hornsea One put a **4,000 t RCS halfway** between the landfall and its
offshore substations, a first for offshore wind. The RCS absorbs reactive power so that the cables carry useful power
to shore
([Engineer Live](https://www.engineerlive.com/content/offshore-reactive-compensation-station-installed-hornsea-project-one),
[Ørsted Hornsea 2](https://orsted.co.uk/energy-solutions/offshore-wind/our-wind-farms/hornsea2)). It is installed like
a small substation: jacket, then topside.

## Export cable, landfall and the transition joint bay (TJB)

- **Landfall:**
  - **Horizontal directional drilling (HDD)** from a pit behind the dunes bores under the beach and sea defences, and
    ducts are pulled through.
  - At Triton Knoll, two 900 m ducts reached out to 7 m water depth
    ([Triton Knoll](https://www.tritonknoll.co.uk/onshore-landfall/),
    [Ørsted](https://us.orsted.com/renewable-energy-solutions/offshore-wind/offshore-wind-farm-construction/bringing-wind-power-ashore)).
- **Transition joint bay (TJB):**
  - An underground concrete bay where the three-core subsea cable is **jointed to three onshore cables**.
  - After construction it is invisible apart from manhole covers.
  - At Triton Knoll: HDD in August 2019, the TJB built in October and November 2019, cable pull-in and lay in June to
    August 2020.
- **Offshore:**
  - The cable-lay vessel starts with the **shore pull-in (first end)**. A pull-in head is winched through the duct to
    the TJB.
  - It then lays offshore in lengths as long as possible, to avoid subsea joints, and **pulls in at the substation
    (second end)**, via the RCS if there is one.
  - The cable is buried 1–4 m, either in one pass with a plough or afterwards by a trenching vessel
    ([BVG export cable](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-5-offshore-cable-installation/i-5-1-export-cable-installation/)).

## Onshore: the cable route, the substation and the grid

From the transition joint bay the power goes underground and then overhead:

- **The onshore export cable** runs in ducts along a route of tens of kilometres at 220–275 kV, with jointing bays
  about every kilometre; once reinstated, only marker posts and link boxes show where it runs.
- **The onshore substation** steps the power up to 400 kV and conditions it: transformers (grey or green tanks with
  cooling fins and bushings), shunt reactors, harmonic filters, gas-insulated switchgear in a hall, a control
  building, gantries and busbars, on a fenced gravel yard of several hectares, often with earth bunds and planting
  round it.
- **The grid connection:** a 400 kV substation of the national grid, and overhead lines on steel lattice pylons
  (L6/L12 designs, about 50 m tall, 300–400 m spans, six conductor bundles on three crossarms a side and an earth wire
  on the peak); the newer T-pylon is about 35 m. **Sealing end compounds** (about 30 × 80 m) mark where an overhead
  line meets underground cable.

## Array cables and trenching vessels

- **Before laying:** a route survey and UXO clearance; a **pre-lay grapnel run (PLGR)**; boulder clearance.
- **Sequence for each length**
  ([BVG array cable](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-5-offshore-cable-installation/i-5-2-array-cable-installation/)):
  1. Pull-in at the substation, if it is the first length of a string; otherwise at a turbine.
  2. The **cable-lay vessel (CLV)** lays toward the next turbine.
  3. Pull-in there through the J-tube, or through the monopile wall with a **cable protection system (CPS)**.
  4. **Termination and testing**.
- **Pull-in**
  ([BVG pull-in](https://guidetoanoffshorewindfarm.com/guide/i-installation-and-commissioning/i-5-offshore-cable-installation/i-5-5-cable-pull-in/)):
  an ROV connects a messenger wire, and a winch on the platform hauls the cable up to its hang-off.
- **Burial:**
  - Commonly **surface-laid, then trenched** by a **trenching support vessel (TSV)**. The TSV launches a jet trencher,
    such as Helix's T-1200 (1,200 hp, 30 t), from an A-frame over the stern. The trencher fluidises the sand so that
    the cable sinks to 1–3 m ([Helix T-1200](https://helixesg.com/our-assets/t-1200-trencher/),
    [gCaptain](https://gcaptain.com/mega-machine-trencher-helix/)).
  - Rates are 500 m to 3 km a day in North Sea sand, and 100–150 m an hour when cutting stiff clay
    ([Worldwide RS](https://www.worldwide-rs.com/blog/subsea-trenching/)). _Grand Canyon_-class TSVs are 125 × 25 m
    with a 250 t crane.
  - A trencher needs clear ground: burial follows the scour rock at each end, where the cable is protected over the
    rock instead.
  - Where burial fails, rock placement or mattresses protect the cable
    ([BOEM](https://boem.gov/renewable-energy/state-activities/boemow1constructionactivities),
    [Cable protection system](https://en.wikipedia.org/wiki/Cable_protection_system)).

## Typical durations and weather limits

Open defaults from NREL's installation model **ORBIT** ([WISDEM/ORBIT](https://github.com/WISDEM/ORBIT),
`process_times.yaml` and the example vessel files), cross-checked with the sources above. The limits are the vessel's
operating limits: Hs (significant wave height) for all work, and wind at the crane hook for lifts.

| Operation                                                                 | Time                                     | Limit                               | Vessel                       |
| ------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------- | ---------------------------- |
| Monopile: position, upend, lower                                          | 2 + 1 + 1 h                              | Hs ≤ 2.5 m, wind ≤ 15 m/s           | Floating HLV (_Orion_ class) |
| Monopile: drive 30 m at 20 m/h                                            | 1.5 h (6 h in BVG, with preparation)     | Hs ≤ 2.5 m                          | "                            |
| TP: lower, bolt                                                           | 2 + 4 h                                  | Hs ≤ 2.5 m, wind ≤ 15 m/s           | Jack-up (_Scylla_ class)     |
| Jacket: lift, lower, per leg (position 6, drive 6, reposition 4 h), grout | 4 + 8 + 4 × 16 + 8 h                     | Hs ≤ 2.5 m, wind ≤ 15 m/s           | SSCV (_Sleipnir_ class)      |
| Topside: position, lift and attach                                        | 2 + 6 h (sea-fastening at the yard 12 h) | Hs ≤ 2.5 m, wind ≤ 15 m/s           | "                            |
| Cable pull-in (each end)                                                  | 5.5 h                                    | Hs ≤ 2.0 m                          | CLV                          |
| Cable lay                                                                 | 0.4 km/h                                 | Hs ≤ 2.0 m                          | CLV                          |
| Cable burial (post-lay)                                                   | 0.4 km/h                                 | Hs ≤ 2.0–2.5 m                      | TSV with jet trencher        |
| Termination and testing                                                   | 5.5 h                                    | Walk to work, Hs ≤ 3 m              | SOV                          |
| Offshore cable splice                                                     | 48 h                                     | –                                   | –                            |
| Turbine: tower, nacelle, each blade                                       | About 5, 5 and 3–4 h (estimates)         | Wind ≤ 15 / 12 / 10 m/s at the hook | Jack-up (_Voltaire_ class)   |
| Jacking                                                                   | 6 h up, 4 h down                         | Hs ≤ 2.0 m                          | Jack-ups                     |
| Transit                                                                   | 10–14 km/h                               | Hs ≤ 2.5–3 m                        | All                          |

## In the game

The 3D campaign follows this sequence ([construct.md](../construct.md)). The export system goes first: the landfall
crew drills under the beach, Atlas sets the substations' jackets and topsides, Lodestar pulls the export cable ashore
on a high tide and lays it out, and the SOV's teams hook them up. Each turbine site then steps through bubble curtain,
pile, scour rock and transition piece, cable laid and buried, turbine, and commissioning; the two deepest sites stand
on jackets. The weather limits above are the game's starting points ([glossary.md](../glossary.md), "Hs").
