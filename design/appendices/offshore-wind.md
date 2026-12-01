# Offshore wind: a primer

Background on the real industry the game models; the game's own terms and numbers are in the
[glossary](../glossary.md).

The numbers here are real-world ballparks, so that design discussions use the industry's language and orders of
magnitude. They are not the game's values: the game sets its own in its data files and compresses or stylises them
where play needs it.

## The anatomy of a wind farm

| Component                           | What it does                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| **Turbine** (rotor, nacelle, tower) | Turns wind into electricity. Early offshore turbines were 3–5 MW; today's are 15–20 MW and more                                   |
| **Monopile** foundation             | A giant steel tube driven into the seabed. The usual choice in shallow water: cheap, but noisy to drive and sensitive to the soil |
| **Jacket** foundation               | A steel lattice pinned to the seabed by piles at each leg, for deeper water or harder ground. Dearer, but versatile               |
| **Floating** platform               | A semi-submersible, spar or barge moored to the seabed, for deep water where fixed foundations can't reach                        |
| **Offshore substation**             | Collects the array's power and steps up its voltage for export. A single point of failure, and a placement puzzle                 |
| **Array cables**                    | Link the turbines in strings to the substation. The most common source of failures                                                |
| **Export cable**                    | Runs from the substation to the landfall and on to the grid. Long, costly, and sensitive to the seabed and to shipping            |

## The fleet

| Vessel                             | Role                                                                                     |
| ---------------------------------- | ---------------------------------------------------------------------------------------- |
| Survey vessel                      | Geophysical (sonar) and geotechnical (cores and cone tests) surveys of the seabed        |
| Jack-up installation vessel (WTIV) | Stands on legs on the seabed and lifts towers, nacelles and blades. Scarce and expensive |
| Heavy-lift vessel                  | Installs foundations and substations                                                     |
| Cable-lay vessel                   | Lays array and export cables; burial is often a separate vessel's job                    |
| Crew transfer vessel (CTV)         | A fast catamaran for daily technician trips, close to shore                              |
| Service operation vessel (SOV)     | Stays at sea for weeks; technicians cross on a motion-compensated walk-to-work gangway   |
| Helicopter                         | Fast access when the sea is too rough for boats                                          |

## The lifecycle, in ballparks (a farm of about 1 GW)

| Phase                                   | Typical duration  | Order of cost                                                             | Notes                                                                                                             |
| --------------------------------------- | ----------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Lease or tender                         | Months to years   | Lease fees can be huge (bids in the billions of dollars in some auctions) | Formats vary: price-only CfD auctions, lease payments, scored "comparative assessments", zero-subsidy tenders     |
| Development (surveys, consent)          | 3–6 years or more | About €100–150M                                                           | A geophysical campaign takes 1–2 months, a geotechnical one 2–3; bird and mammal surveys run over several seasons |
| Engineering (FEED)                      | 1–2 years         | Part of development                                                       | Turbine, layout (wake losses), foundations, electrical design                                                     |
| Final investment decision and financing | A milestone       | Capex of about $3–4M per MW                                               | Equity and debt; revenue from a CfD, a PPA or the open market                                                     |
| Procurement                             | 1–3 years         |                                                                           | Bottlenecks in vessels and components; long lead times                                                            |
| Construction                            | 2–3 years         | About €0.7–0.8bn of installation for 1 GW                                 | Roughly 10 days per turbine, weather included; weather windows rule                                               |
| Operations                              | 25–35 years       | O&M is about 25–30% of the lifetime cost                                  | Availability about 95%; capacity factor about 40–50%                                                              |
| Decommissioning or repowering           | 1–3 years         | About $0.3–1.0M per MW                                                    | Up to about 90% of the material can be recycled; blades are the hard part                                         |

The phases overlap in practice: engineering starts while the consent is examined, and fabrication starts before
installation.

## How a project is paid for

- **Revenue.** Most offshore farms sell their power under a contract signed before construction. A **contract for
  difference (CfD)** pays the gap between a fixed strike price and the market price, both ways, for a set term; a
  **power purchase agreement (PPA)** sells the output to a company or a utility at an agreed price; a **merchant**
  farm takes the market price.
- **Debt and equity.** Lenders lend against the energy the farm will make in a poor year, the **P90** (the output
  exceeded with 90% probability), and require that it covers the repayments with a margin, the **debt service cover
  ratio**. The owners' equity takes the rest of the cost and the rest of the risk.
- **Why uncertainty costs money.** The wider the gap between the P50 (the expected output) and the P90, the less the
  bank lends. Measuring the site's wind, surveying the seabed and fixing supply prices all narrow that gap, which is
  why development spends money on things that are not yet built.
- **The final investment decision (FID)** is the point where the contracts are signed, the loans drawn and the
  construction committed: before it, a project can still walk away; after it, it is built.

## What goes wrong

- Weather downtime, and the scarcity of the vessels that can work in it.
- Supply-chain inflation, and projects cancelled when costs outrun their contracted price.
- Blade defects and leading-edge erosion.
- Cable failures, among the most common and costly insurance claims.
- Unexploded ordnance (UXO) on the seabed.
- Conflicts with fishing, and the protection of birds and marine mammals (piling-noise seasons).
- Grid-connection delays, curtailment and negative prices.
- Interest-rate shocks.
- Typhoons, icing and corrosion in harsher seas.
- Wake losses from a neighbouring farm.

## Further reading in these notes

- How a farm is built, workstream by workstream: [construction-sequence.md](construction-sequence.md).
- How a farm is run, with failure rates, access limits and costs:
  [operations-and-maintenance.md](operations-and-maintenance.md).
- How the game turns these into play: [develop.md](../develop.md), [construct.md](../construct.md),
  [operate.md](../operate.md).
