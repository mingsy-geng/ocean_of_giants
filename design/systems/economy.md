# Economy and finance

Each phase keeps a different set of books, and each hands the next its numbers:

- **Develop** builds the case for a farm: what it will cost, what it will make, how sure anyone can be, and so what the
  bank will lend and what price the farm needs. Its headline is the **strike floor**.
- **Construct** spends the campaign's money at sea. Its score is **total cost**.
- **Operate** sells the power and pays for its upkeep. Its score is **net operating income**.

One currency throughout, the euro. This note is the summary; the phases are in [../develop.md](../develop.md),
[../construct.md](../construct.md) and [../operate.md](../operate.md).

## The ledger's energy: P50 and P90

The ledger works out a year's energy for the draft as drawn, from what is known (src/game/owf/develop/ledger.ts,
wind.ts; public/data/core/develop.json, `wind`, `costs`):

1. **The free stream**: each turbine's power curve over the site's wind (the climate's wind rose and Weibull, raised to
   the hub height by the shear), times the number of turbines. Once the lidar has a year, its reading of the site's
   wind replaces the desk study's, so the P50 itself can move.
2. **Less the wake loss**: the wake model solved for every wind sector, turbine by turbine (the Wind lens shows each
   one's loss).
3. **Less the electrical losses**: 1.2%, plus 0.015% a kilometre of array and export cable.
4. **Times the availability**: 94.5%, less 1.5 points for an unproven model, less what cable faults would cost (a fault
   takes every turbine beyond it off for about 60 days; a ring cuts that loss to 8%).
5. **Less any curtailment promised** (the migration nights: 0.4%).

That is the **P50**, the middle of the range. The **P90**, the year the bank expects to be beaten nine times in ten, is
P50 × (1 − 1.28σ), where σ combines:

| Part of the band                                          | σ                     |
| --------------------------------------------------------- | --------------------- |
| The wind: the desk study · 12 months of lidar · 24 months | 0.094 · 0.055 · 0.047 |
| Tight spacing: for each rotor diameter under 7 D          | 0.006                 |
| An unproven model                                         | 0.012                 |
| No rings                                                  | 0.004                 |

So P90/P50 runs from about 0.88 on the desk study to 0.94 after two years of lidar.

## Capex and its parts

Capex is priced line by line at today's market, each line following its package's index (or its fixed price)
(public/data/core/develop.json, `costs`, `turbines`, `zone.ground`):

| Line         | How it is priced                                                                                                                                                                                                                                                                                                              |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Turbines     | the model's price (€19M, €23.5M or €27.8M), plus €110k a metre of hub above its base, per turbine                                                                                                                                                                                                                             |
| Foundations  | per turbine, the expected cost over its ground's odds: a monopile €9M (+€180k a metre past 35 m), or a jacket €13M (+€120k a metre) where deeper than 50 m or cheaper; scaled 4% per MW of rating from 15 MW; plus the ground's extra (soft clay €0.8M, dense sand €0.5M, boulders €3M, rock €5.5M; a jacket takes 40% of it) |
| Installation | €4.4M a turbine, scaled by the rating's square root; +6% under an EPCI wrap                                                                                                                                                                                                                                                   |
| Array cables | €0.9M a km, €0.25M a km more over sand waves, €1.8M of switchgear a ring                                                                                                                                                                                                                                                      |
| Substation   | the offshore substation €210M (60% fixed, the rest by the farm's share of 540 MW) and the onshore €95M                                                                                                                                                                                                                        |
| Export       | €3.6M a km, plus €25M for the landfall                                                                                                                                                                                                                                                                                        |
| Mitigation   | the consent's promises, €160k a munition cleared (40% less high order), and the radar fix at €450k a turbine in its view                                                                                                                                                                                                      |

**The contingency** is the capex band the bank wants funded on top, at the P90: 1.28 times the spread of every open
band combined. The parts:

- each foundation's spread over its ground's odds; 5% of a foundation on boulders or rock the geophysics has seen but
  no CPT (a conservative design); a wide band on ground no survey has seen;
- 7% of every line whose package is not fixed;
- 8% of the turbines for an unproven model;
- €0.9M for each uninvestigated contact cluster the design touches.

Surveys and fixed prices close it; that is what they are worth at FID.

**Opex** is €60k a MW and €1.2M a turbine a year, 5% more for an unproven model, plus the yearly promises (a community
fund, a nesting tower's monitoring).

**The LCOE** is the capex spread over the farm's 25 years at a 6.5% cost of capital, plus a year's opex, over the P50.
It is shown, but the bank does not read it.

## The bank and the strike floor

The bank's term sheet is one function, used for the strike floor while drawing and for the real offer at FID
(src/game/owf/develop/finance.ts; public/data/core/develop.json, `bank`):

| Term                                             | Value                                                                              |
| ------------------------------------------------ | ---------------------------------------------------------------------------------- |
| The board's hurdle (equity return)               | 9%                                                                                 |
| Farm life · CfD term · price after it (merchant) | 25 years · 20 years · €55/MWh                                                      |
| Inflation on prices and opex                     | 2.5% a year                                                                        |
| Debt cover ratio (DSCR) on the P90's cash        | 1.35                                                                               |
| Debt cap (gearing)                               | 75% of capex and contingency; +3 points under an EPCI wrap; −20 points under a PPA |
| Tenor · rate                                     | 18 years · the interest-rate index plus 1.6%                                       |

The year's cash is energy times price less opex, both rising with inflation. **The debt** is sculpted: each year's
service is that year's P90 cash over 1.35, for 18 years, up to the cap. **The equity** pays the rest of capex and
contingency, and everything spent before FID is equity too. Its **return** is the IRR of those flows on the P50, against
the 9% hurdle.

**The strike floor** is the lowest strike at which the equity meets the hurdle. It falls with more energy, a narrower
band (more debt), less capex and contingency, and less spent before FID; it rises with every slow month's fee. Its
"Why?" splits it by capex line, contingency, sunk spend and opex, and says what the wake loss costs. The game is tuned
so that a careful design's floor sits near €105, the price the reference farm is paid.

The compass's **Value** axis reads the floor (€130 down to €85), and **Resilience** reads the P90/P50, the share of
strings in rings, the contingency and the ground known.

## The option fee

The seabed's fee is bid in the lease round, in euros a MW a year, and paid monthly on 540 MW from the win until FID
(src/game/owf/develop/month.ts). It is not the development budget's, but it is sunk before FID, so it raises the strike
floor: a high bid and a slow development both make the farm dearer.

## The development budget and the partner

The board gives €90M to develop the farm (public/data/core/develop.json, `start`). It pays the team (€450k a month),
the surveys, the consent's €3M application, and any deposit lost. The lease fee, the live deposits and a partner's price
are not counted against it.

| Spent against the budget | What happens                                                    |
| ------------------------ | --------------------------------------------------------------- |
| over it                  | the CFO tells the board                                         |
| a quarter over           | the board asks for a partner (the player may bring one in)      |
| half over                | the board brings one in itself                                  |
| past the partner's money | the CFO tells the board again: every euro after is the equity's |

A partner brings €45M more to spend, for a price of €12M sunk before FID (it raises the floor like any sunk spend).

## The revenue: a CfD or a PPA

- **The CfD** is won in the yearly round, pay-as-clear under a €130 ceiling (public/data/core/develop.json, `cfd`). It
  pays the clearing price, inflation-linked, for 20 years from the delivery year; first power late by a year (a grid
  slip, a later summer) takes a year off the contract.
- **A corporate PPA** at €82 can be signed instead, at any time: no round to win, a lower price, and 20 points less
  debt.

Before a contract, the FID card reads the term sheet at the ceiling; the 3D check pays the farm its strike floor.

## Procurement: prices that move

Four indices walk every month: steel (foundations, cables, the substation), turbines, vessels (installation) and the
interest rate (src/game/owf/develop/market.ts; public/data/core/develop.json, `packages`, `indices`). Each has a small
drift, a monthly spread and a small chance of a season of trouble (several months of push, usually upward), warned two
months ahead by the Daily Gust. A package:

- **open** follows its index, with a 7% band in the contingency;
- **reserved** costs a 5% deposit (part of its price at FID, lost if released or walked from) and still floats;
- **fixed** locks today's index plus a premium (turbines 7.5%, foundations 8.5%, cables 7.5%, substation 7%, vessels
  9%), and its band closes.

A jack-up summer is a €9M deposit, lost if the summer passes unused. At the FID board a package can be renegotiated
once: a month, and a 55% chance of 2-4% off.

## What knowledge is worth

The dossier at FID prices what the surveys did (src/game/owf/develop/fid.ts): **the lidar** by the debt it raised
against the same design without it (or how much less the bank lends when the site's wind came in under the desk's), and
**the CPTs** by the contingency they closed. It sets the P50 at FID against the sea's truth in hindsight, and lists the
spend before FID: the fee, surveys, consent, the team, deposits, deposits lost and the partner's price.

## Construct: the score is total cost

The construction campaign's report card leads with **total cost (the score)**, lower being better: the vessels' day
rates, fuel and port dues, the noise mitigation packages, scour rock, guard vessels, damage and repairs, and design
checks, with the cost by vessel beside it (src/game/owf/ui/panels/help.ts). A farm from the Chart Room brings its terms:
an EPCI wrap's 6% on every day rate, the jack-up's charter at +50% past her booked summer, and the hours its ground
and refusals add (public/data/core/develop.json, `construct`). See [../construct.md](../construct.md).

## Operate: the books

The operating year sells the farm's power hour by hour and pays for its upkeep (src/game/owf/operate/books.ts;
public/data/core/operations.json, `contract`, `market`, `costs`, `warranty`):

- **Revenue**: the energy exported (after 2.5% electrical losses) times the strike, in every hour the market price is
  not below zero. The strike is the farm's own (its CfD, its PPA, or its floor if it has no contract yet), or €105 for
  the reference farm.
- **Price below zero**: the market is the British one, its price falling as the country's wind rises, below zero for
  about 200 hours a year. In those hours the CfD pays nothing, so the Ops desk's standing order stops the farm; a desk
  that runs on is paid the negative price, and pays to export.
- **Costs**: fixed lines a MW a year (transmission €16k, insurance €12k, control €9.3k, technicians €14k, parts €10k,
  the port €4.6k), seabed rent at 2% of revenue, the vessels' day rates, fuel and dues, the jack-up's charter,
  condition monitoring and the spares' keep.
- **The warranty**: the turbine maker guarantees 97% time-based availability, paying damages below it up to a fifth of
  its fee.
- **The score**: net operating income, revenue less O&M, also shown a MW and a MWh; month by month, and what the faults
  cost by class. See [../operate.md](../operate.md).
