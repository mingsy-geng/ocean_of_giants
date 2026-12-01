// The warranty card. Years 1-5 are under
// the OEM's service and availability agreement: an annual fee (the technicians' and parts' lines), a warranted
// time-based availability, and liquidated damages below it, capped at a share of the fee. The OEM counts only its own
// faults, and not the hours a fault waited while the sea was past the contract's assumption (a relief event: so a
// rough winter costs the owner twice), nor a serial defect's (outside the agreement) or lightning's (force majeure).
// The cables, the export system, the price, the birds and the service's stops are the owner's. The card previews the
// end of the warranty: what this year would have cost with the OEM renewed, an independent provider on an energy-based
// guarantee, or in-house.
import type { SimContext } from '../../../libs/maritime/context';
import { ops } from './books';

/** One way of having the turbines maintained, priced on this year: its fee, the damages it would pay, the net. */
export interface WarrantyOption {
  key: 'oem' | 'renew' | 'isp' | 'inhouse';
  label: string;
  fee: number;
  lds: number;
  net: number;
  guarantee: string;
}

export interface WarrantyCard {
  /** The OEM's count: its availability, the warranted, the turbine-hours excused as relief and excluded (a serial
   *  defect, lightning). */
  tba: number;
  warranted: number;
  reliefH: number;
  excludedH: number;
  downH: number;
  /** The fee this year (so far, by the lines), the damages due, their cap. */
  fee: number;
  lds: number;
  cap: number;
  options: WarrantyOption[];
}

/** Damages for a shortfall below a guarantee: the shortfall × the potential revenue, capped. */
const damages = (got: number, warranted: number, potential: number, cap: number) =>
  Math.min(cap, Math.max(0, warranted - got) * potential);

export function warrantyCard(ctx: SimContext): WarrantyCard {
  const O = ops(ctx),
    W = ctx.content.operations.warranty,
    K = O.contract,
    fee = W.fee_lines.reduce((a, k) => a + (O.money.costs[k] ?? 0), 0),
    cap = W.ld_cap_share * fee,
    tba = K.hours ? 1 - K.down / K.hours : 1,
    potential = O.value.potential,
    pba = O.energy.potential ? 1 - (O.energy.faults + O.energy.stops + O.energy.derate) / O.energy.potential : 1,
    lds = damages(tba, W.tba, potential, cap),
    parts = O.money.costs.parts ?? 0,
    // (in-house: the shift's technicians and their reliefs (two crews and a third for leave), the parts at cost)
    hours = Math.max(1, ctx.t - O.t0),
    techs = ctx.content.operations.techs.base * 3 * W.inhouse_tech_eur_year * (hours / 8760);

  const option = (
    key: WarrantyOption['key'],
    label: string,
    f: number,
    d: number,
    guarantee: string,
  ): WarrantyOption => ({
    key,
    label,
    fee: f,
    lds: d,
    net: f - d,
    guarantee,
  });

  return {
    tba,
    warranted: W.tba,
    reliefH: K.relief,
    excludedH: K.excluded,
    downH: K.down,
    fee,
    lds,
    cap,
    options: [
      option('oem', 'This year: the OEM’s agreement', fee, lds, `${W.tba * 100}% of turbine-hours`),
      option(
        'renew',
        'Renewed with the OEM',
        fee * W.renewal_fee_k,
        damages(tba, W.tba, potential, cap * W.renewal_fee_k),
        `${W.tba * 100}% of turbine-hours`,
      ),
      option(
        'isp',
        'An independent provider',
        fee * W.isp_fee_k,
        damages(pba, W.isp_pba, potential, cap * W.isp_fee_k),
        `${W.isp_pba * 100}% of the energy`,
      ),
      option('inhouse', 'In-house', techs + parts * W.inhouse_parts_k, 0, 'none: all the risk, all the control'),
    ],
  };
}
