# Operations and maintenance: a primer

Background on the real industry the game models: what an offshore wind farm's operations and maintenance (O&M) team
does, and the numbers behind it.

Figures from trade press and vendors are ballparks; those marked **(weak)** rest on a single unsourced vendor figure.
The industry as a whole is in [offshore-wind.md](offshore-wind.md).

## The job in one breath

For 25–35 years, a control room watches every turbine. Most alarms are reset from shore. The rest become **work
orders**. Each morning a marine coordinator matches the work orders to the boats, the technicians and the **weather
window**. Crew boats (CTVs) or a mothership (SOV) put technicians on the turbines. Each summer there is a
**campaign**: every turbine's annual service, blade repairs and subsea inspections. A few times a year a big component
fails and a **jack-up** has to be found, booked and brought out. Now and then an export cable fails and the whole farm,
or a string of it, goes dark for weeks. Meanwhile the power market pays a different price every hour, sometimes below
zero.

## How often things break

Carroll, McDonald and McMillan, _Failure rate, repair time and unscheduled O&M cost analysis of offshore wind
turbines_, Wind Energy 19 (2016). About 350 European offshore turbines, 3–10 years old, in 5–10 farms. A failure is
any unscheduled visit that uses material.

| Category (material cost)                  | Failures a turbine a year | Repair time (h in the turbine) | Technicians |
| ----------------------------------------- | ------------------------- | ------------------------------ | ----------- |
| Minor repair (< €1,000)                   | 6.81                      | 6.7                            | 2.6         |
| Major repair (€1,000–10,000)              | 1.17                      | 17.6                           | 3.4         |
| Major replacement (> €10,000)             | 0.29                      | 116                            | 9.1         |
| **All** (including 0.7 with no cost data) | **8.3**                   |                                |             |

- **Where:** pitch and hydraulics about 13% of failures; "other components" (lifts, ladders, hatches, seals) 12.2%;
  generator 12.1%; gearbox 7.6%; blades 6.2%.
- **The big ones:** generator and gearbox failures are 95% of major replacements (gearbox 0.154, generator 0.095 a
  turbine-year). A gearbox replacement costs about €230,000 in material alone.
- **The power converter** shows many major repairs: an IGBT pack costs €1,000–10,000.
- **Not constant over time:** a companion paper (EWEA 2015) finds the rates fall through the first years, so a
  constant rate is wrong for modelling.
- **Expert-input models** used before this paper had a **manual reset** class (7.5 a turbine-year, 3 h, 2
  technicians, by CTV) and an **annual service** of 60 h with 3 technicians.
- **Larger fleets:** Walgern et al. (2025, 1,089 turbines) count about 1.09 failures per MW-year offshore, as many
  other corrective visits again, and about 0.012 jack-up jobs per MW-year. The UK's SPARTA benchmark reports
  production-based availability of 91.9–94.6% and about 72 transfers per turbine-year, three times more in July than in
  December.

**Big turbines are different.** Many of today's largest designs, such as the IEA 15 MW reference turbine, are direct
drive, with no gearbox: the gearbox's share of heavy work falls away, but the generator, main bearing, converter,
pitch system and blades remain. Donnelly, Carroll and Howland (Wind Energy, 2024) find that 10 MW turbines with
two-stage gearboxes may fail up to 30% more often than 3 MW ones without costing more to maintain.

**Heavy maintenance over time** (Spinergie, from 3,400 jack-up interventions worldwide):

- interventions climb fast in the first 6–7 years, plateau, then rise again after year 15;
- nearly half of geared turbines are expected to need a gearbox replacement over a 20–25-year life;
- O&M jack-ups run at about 80% utilisation; two operators (Ziton, Harren & Partner) do about 60% of the work.

## Getting there: access

| How                                          | Limit                                                                       | Notes                                                                                                                                                                                                       |
| -------------------------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CTV** (20–30 m catamaran, "bump and jump") | Hs about 1.5 m                                                              | SWATH hulls 2.0–2.5 m; a CTV with a small motion-compensated gangway 2.5 m. 12–24 technicians, increasingly 30 or more. The usual choice within about 30 km of port (ORE Catapult)                          |
| **SOV** (walk-to-work gangway)               | Hs 3.0–3.5 m (to 4.5 m for the largest gangways)                            | Technicians live aboard on 14-day trips; daughter craft (small CTVs) work from her. The usual choice beyond about 30 km. Approaching and leaving the turbine is the riskiest part of her work (Strathclyde) |
| **Helicopter** (hoist to the nacelle)        | Limited by wind, visibility and turbulence, not the sea (up to sea state 6) | Daylight and visual conditions. Fast and expensive; for urgent faults when boats can't go                                                                                                                   |
| **Jack-up** (major component exchange)       | Jacking at about Hs 2; lifts by wind at the hook                            | Booked from a thin spot market. Lead time 4–12 weeks **(weak)**. Batching exchanges cuts the cost a lot (TU Delft)                                                                                          |

- **Useful hours in a 12-hour shift:** about 7 h on the turbine from a CTV, about 10 h from an SOV (Siemens Gamesa).
  Transit eats the difference.
- **Shifts:** 12-hour days; 7 on and 7 off from shore, 14 on and 14 off on an SOV (operators' job listings). Training
  to GWO standards. Work on high-voltage gear needs an _Approved Person_ under the operator's safety rules.
- **Night:** daylight is preferred for CTV transfers in the North Sea; night transfers need extra measures.

## What it costs

| Item                                     | Ballpark                                                       | Source                            |
| ---------------------------------------- | -------------------------------------------------------------- | --------------------------------- |
| O&M share of the lifetime cost of energy | 25–30%                                                         | TNO                               |
| O&M per MW per year                      | About $77–93k (600 MW US sites); €94–296M a year per GW        | TNO site table                    |
| CTV day rate                             | About $2,600 excluding fuel                                    | Floating-wind guide (undated)     |
| SOV day rate                             | €35,000 (2023), forecast €44,000 by late 2026                  | Edda Wind via MarineLink          |
| Jack-up day rate                         | $25–120k **(weak)**; Ziton's standard O&M rate about €185,000  | Vendor blog; Ziton                |
| Gearbox exchange offshore, all in        | $1.2–2.4M **(weak)**                                           | Vendor blog                       |
| Export cable repair                      | More than £6M in capital, plus the lost output; $10–30M all in | UK analyst; Lloyd Warwick via DNV |

**Opportunistic maintenance** (bundling jobs, working in low wind, during curtailment or at negative prices) is worth
20–50% of O&M cost in published studies.

## The summer campaign

- **Annual service:** Nordsee Ost (48 × 6 MW) used 75 technicians. The campaign was planned for eight weeks and done in
  six; one turbine took about 48 h of work (offshorewind.biz, 2020). Siemens Gamesa claims a full annual service in one
  day with its "service train" method (a vendor claim).
- **Why summer:** the wind is lower, so downtime costs less energy, and the sea is kinder. Turbines then go into
  winter, when output and prices are higher, fully serviced.
- **Anholt** ran its summers as 12-hour shifts, seven days on and seven off.

## Blades: leading-edge erosion

- Rain wears the leading edge at tip speed. Offshore turbines spend more time at full tip speed, so it is worse at sea
  (Denmark and the UK above all), and it shows within one or two years.
- **Energy lost:** minor erosion about 2% of annual energy, up to 7% over the turbine's life (Vestas). Heavy erosion 5%
  and more (Sandia, onshore). Across a whole farm, wakes soften it to about 2.7% (WES 2024).
- **Repair:** fixing moderate erosion wins back 1.5–2% (ORE Catapult). The blade is turned to vertical and pinned.
  Rope-access technicians work it in wind up to about 10 m/s, over about 7–10 m of blade (ICORR; a vendor's talk).
  Repair materials need warmth to cure, about 15 °C.
- **Severity:** five categories, from "looks like dirt" (1) to "stop now" (5). Category 2 costs up to 2% of energy;
  category 4 up to 5%.
- **Erosion-safe mode** slows the rotor in heavy rain to spare the edges, at a cost in output.
- **Operators often don't bother:** the energy won back has to beat the availability lost while the turbine is stopped
  for the repair.

## Below the water

- **Cables are the big risk:** about 80% of offshore wind insurance claims (DNV, Catapult; estimates 75–85%). Array
  cables fail at about 0.003 a km a year, and close to half of failures trace back to damage during installation.
- **Downtime per repair:** about 40 days for an array cable, about 60 days for an export cable (IMCA, 2023).
  Insurance-led repairs can wait months before work starts.
- **Export cables** are only about 6% of claims by count but have the highest cost per claim (AXIS).
- **Inspections:**
  - standards sample 5–15% of a farm's foundations every 4–5 years (Carbon Trust OWA);
  - some operators inspect every year: cable exposure and free spans, anodes and cathodic protection, by ROV (Ørsted's
    contract);
  - scour is fixed by dumping rock, with mats on top.

## Watching for trouble: condition monitoring

- **Warning time** from vibration monitoring, set up and read properly (Operations Engineer, 2022):
  - main bearing about 24 months;
  - planetary stages 12 months or more;
  - high-speed shaft and generator 7–9 months.
- **In practice:** a monitoring alarm comes on average 3 months before a gearbox exchange (TU Delft thesis).
- **The trade-off:** a more sensitive system catches more failures and raises more false alarms.
- **Oil and debris** analysis can see wear before vibration does. Journal bearings can go from little warning to
  seizure, and debris sensors see them first.
- **Remote restarts:** a turbine that can't be restarted remotely gets a technician. Temperature faults are restarted
  remotely once the turbine has cooled (Vattenfall's monitoring centre).

## Weather that hurts

- **Lightning:** Japan requires lightning detection where winter lightning strikes. The turbine stops on a strike and
  restarts only after a visual inspection of the blade, which bad weather often delays. A struck blade that keeps
  turning can do itself worse damage.
- **Typhoons:** a parked turbine (feathered and yawed) is safest. A pitch fault on a parked turbine raised nacelle loads
  by about 220% at a 70 m/s gust (ASME 2016, a Taiwanese jacket).
- **Icing:** a known shutdown cause in cold seas; no offshore figures found.

## Contracts and availability

- **The maker's warranty** usually covers the first 2–5 years. After it, the owner signs a new service agreement (US
  DOE checklist): with the maker, with an independent provider, or by doing the work itself.
- **Availability guarantees:**
  - time-based: the turbine was ready for a share of the hours;
  - energy-based: it was ready when the wind blew;
  - revenue-based: offered offshore by Siemens Gamesa.

  Time-based guarantees reward fixing turbines in calm weather as much as in a gale, so owners are moving to energy-
  and production-based ones.

- **Targets:** about 95% time-based availability offshore; capacity factor about 42% worldwide, 49% in the UK.

## Spares

- **Pooling:** shared pools of spares cost less per member and run short less often. A central depot for critical
  spares such as generators beats local stores.
- **One spare:** an Ørsted case study (CIGRÉ 2026) keeps one spare of each long-lead substation item and restocks by
  failure risk. For items with a lead time of days or weeks, it holds no stock at all.
- **Smarter planning** saved up to 51% in one model (Tusar and Sarker, 2022 review).

## The market

- **CfD and negative prices (Great Britain):**
  - from Allocation Round 4, a CfD pays nothing in any hour the day-ahead price is below zero;
  - rounds 2 and 3 stop paying after six negative hours in a row;
  - round 1 is unaffected.

  A rational generator curtails when the price no longer covers what it would lose by producing (an IAEE study of UK
  offshore wind). Allocation Round 7 cleared fixed-bottom offshore wind at £91.20/MWh (2024 prices) for 20 years.

- **How often:** Germany had 68 negative hours in 2022 and 576 in 2025 (a vendor's count). Q2 2025 alone had over 300.
  Great Britain's negative hours fall mostly between April and September and at weekends.
- **Capture prices:** wind keeps its value far better than solar. German offshore wind's May 2025 capture price was
  €63/MWh against €20 for solar. Wind's capture rates sit at 80–97% of the baseload price.

## Ageing and the end

- **Life extension:** about 5% more steel takes a monopile's fatigue life from 25 to 35 years (NTNU, 2018). Extending a
  farm's life needs a fatigue reassessment and structural monitoring. Some early monopiles show reserves of over 50
  years.
- **The choice** at the end is between extending the farm's life (with rising O&M) and repowering it with new
  turbines.

## In the game

The game's year of operations ([operate.md](../operate.md)) turns these facts into play:

1. **Downtime has an hour and a price.** A turbine down in a calm, negative-price night costs nothing; down in a winter
   gale it costs its full output at the strike.
2. **Most failures are small and many.** The Ops desk's standing orders reset trips from shore and bundle the minor
   jobs; the few large ones, which need the jack-up, are the drama.
3. **Big failures are telegraphed.** Condition monitoring warns months ahead, or misses, or cries wolf, by its
   sensitivity.
4. **Access sets the tempo.** Crew boats at Hs 1.5 m against the SOV's gangway at 3 m: the same weather-window loop as
   construction, with new vessels.
5. **The seasons are a strategy.** Service and blade repairs in summer; keep the giants turning in winter.
6. **Contracts cast long shadows.** The report card prices the end of the maker's warranty.

## Sources

- Carroll, McDonald, McMillan (2016),
  [Failure rate, repair time and unscheduled O&M cost analysis of offshore wind turbines](https://strathprints.strath.ac.uk/54141/)
- [Offshore wind turbine sub-assembly failure rates through time](https://strathprints.strath.ac.uk/54985/) (EWEA 2015)
- [TNO: O&M cost of US offshore sites](https://publications.tno.nl/publication/34629438/96i4te/e17028.pdf) ·
  [Energies 2021 on O&M cost drivers](https://doaj.org/article/0f232b2ad4744822887db8f90c160da3) ·
  [Wind Energy 2024, Donnelly, Carroll, Howland](https://doaj.org/article/0b3329640ea74146805e73b2d9aabb75)
- [ORE Catapult: O&M vessel market forecast](https://ore.catapult.org.uk/blog/om-vessel-market-forecast/) ·
  [Spinergie: what is an SOV](https://www.offshore-mag.com/vessels/article/55358483/spinergie-what-is-an-sov) ·
  [MarineLink: SOV demand and day rates](https://www.marinelink.com/news/sovs-analyzing-current-future-demand-513265) ·
  [Floating wind guide: SOVs](https://guidetofloatingoffshorewind.com/guide/o-operations-and-maintenance/o-4-offshore-vessels-and-logistics/o-4-2-service-operation-vessels/)
- [Spinergie: why turbines fail, and heavy maintenance](https://www.spinergie.com/blog/why-offshore-wind-turbines-fail-and-the-market-impact-of-heavy-maintenance) ·
  [TU Delft thesis on gearbox exchange](https://repository.tudelft.nl/file/File_1b00f21a-b91d-429d-8f95-b8fa062d61c7?preview=1) ·
  [Shared jack-up ownership (IAEA INIS)](https://inis.iaea.org/records/303py-ct782) ·
  [Vendor blog on exchange costs (weak)](https://oxmaint.com/article/wind-turbine-maintenance-onshore-offshore-strategy)
- [IMCA: subsea cable failure in offshore wind](https://www.imca-int.com/news-events/commentary/unravelling-subsea-cable-failure-in-offshore-wind/) ·
  [DNV: 80% of claims are cables](https://dnv.com/article/80-percent-of-insurance-claims-in-offshore-wind-are-related-to-subsea-cable-failures-how-can-the-industry-manage-these-risks) ·
  [AXIS: offshore cables](https://axiscapital.foleon.com/renewables/axis-explores-typical-causes-of-downtime-for-offshore-wind-turbines/offshore-cables)
- [Nordsee Ost annual campaign](https://offshorewind.biz/2020/09/04/nordsee-ost-annual-turbine-maintenance-done-ahead-of-schedule) ·
  [Anholt summer shifts](https://offshorewind.biz/2013/06/10/denmark-continuous-hectic-activity-in-anholt-offshore-wind-farm) ·
  [Siemens Gamesa service train](https://siemensgamesa.com/explore/journal/2021/07/service-train-pit-stop-offshore) ·
  [Siemens SOV infographic](https://assets.new.siemens.com/siemens/assets/api/uuid:38945839-87b2-4a0e-974f-56eba9e1c6eb/SOV-infographic-en.pdf)
- [Leading-edge erosion at farm scale (WES 2024)](https://wes.copernicus.org/articles/9/1811/2024/) ·
  [Turbine surface innovators (Reuters Events)](https://www.windpowerengineering.com/turbine-surface-innovators-look-erase-2-output-losses/) ·
  [ICORR: drone repair of blades](https://www.icorr.org/wp-content/uploads/2023/07/6-Presentation-3-Flying-Drone-Repair-of-Wind-Turbine-Blades.pdf)
- [Carbon Trust OWA subsea inspection](https://oceannews.com/?p=45681) ·
  [Acteon: CVOW surveys](https://acteon.com/insights/case-studies/surveys-and-inspections-for-coastal-virginia-offshore-wind-pilot-project) ·
  [Deutsche Windtechnik subsea](https://www.deutsche-windtechnik.com/subsea-service-en)
- [Operations Engineer: vibration analysis lead times](https://oe.mydigitalpublication.co.uk/articles/vibration-analysis-wind-turbines) ·
  [NA Clean Energy: debris monitoring](https://www.nacleanenergy.com/wind/curtailing-catastrophe) ·
  [Offshore WIND: Vattenfall's monitoring centre](https://www.offshorewind.biz/?p=146328)
- [StrikeTape case study, Japan (vendor)](https://weatherguardwind.com/case-study-how-striketape-transformed-wind-operations-on-japans-lightning-prone-coast/) ·
  [Typhoon damage, Japan (Recharge)](https://www.rechargenews.com/wind/typhoon-damages-wind-turbines-in-southern-japan/1-1-1182721) ·
  [Typhoon blade damage, China](https://www.engineering.org.cn/sscae/EN/Y2010/V12/I11/32)
- [US DOE O&M agreement checklist](https://www.energy.gov/sites/default/files/2023-07/om-agreement-checklist-on-site-wind-energy.docx) ·
  [Siemens Gamesa service](https://www.siemensgamesa.com/products-and-services/service-wind/maintenance) ·
  [Time or energy based availability (UCC)](https://research.ucc.ie/en/publications/wind-turbine-availability-should-it-be-time-or-energy-based-a-cas/)
- [Spare parts pooling (Reuters Events)](https://www.reutersevents.com/renewables/node/60835) ·
  [Spare parts strategies review](https://repository.lsu.edu/mechanical_engineering_pubs/1971) ·
  [CIGRÉ stock-up strategy](https://www.e-cigre.org/publications/detail/b3-11959-2026-case-study-stock-up-strategy-for-equipment-with-high-lead-time-spares-in-offshore-substations.html)
- [Modo Energy: CfD and negative prices](https://modoenergy.com/research/gb-cfd-negative-price-wind-solar) ·
  [IAEE: curtailment under CfDs](https://iaee.org/en/publications/proceedingsabstractpdf.aspx?id=19151) ·
  [S&P Global: German capture prices, May 2025](https://www.spglobal.com/energy/en/news-research/latest-news/electric-power/061025-german-solar-capture-price-sinks-below-eur20mwh-in-may-as-cannibalization-deflates-value) ·
  [Synertics: capture rates (vendor)](https://synertics.io/blog/313/solar-price-cannibalisation-in-europe)
- [NTNU: monopiles for lifetime extension](https://ntnuopen.ntnu.no/ntnu-xmlui/handle/11250/2565682) ·
  [Fatigue reassessment for lifetime extension (WES 2017)](https://wes.copernicus.org/articles/2/469/2017/wes-2-469-2017.pdf)
- RWE, Vestas and Ørsted technician job listings (shift patterns and training)
