// Polar Night SOL Hourly Sprint entry: "two-door" cash-aware deployment.
//
// The scored window is 72 hourly bars and the prize gate is beating an
// equal-weight buy-and-hold that commits 100% at the first bar. Committing
// fully at bar 0 wins a straight rally and bleeds in a slide; staying in
// cash does the opposite. This bot splits the difference with two doors:
//
//   Seed door (bar 0): 45% into the liquid, lower-volatility names
//   (SOL/WETH/JITOSOL plus a WIF kicker), 55% cash held back as optionality.
//
//   Trend door (every 6 scored bars): if the median 6h return across the
//   universe is positive with broad participation (>=5 of 7 up over 6h) and
//   the 12h median is not deeply negative, deploy toward ~92% exposure into
//   the strongest 12h relative-strength names, capped well under the 25%
//   weight limit. This is how a rally gets captured after confirmation
//   instead of being chased bar by bar.
//
//   Washout door (same checkpoints): if the median drawdown from the 24h
//   high is deep but the last 3h have stopped falling, buy a tranche of the
//   most washed-out names that are not already held large — snapback fuel
//   bought only once the knife slows.
//
// Exits are deliberately rare (round-trip cost here is roughly 0.35-0.6%):
// a wide disaster stop, a trailing stop armed only after +5%, a half trim
// at +9%, and a meme cut when the 12h median regime breaks down. Decisions
// happen on 6h checkpoints with per-symbol cooldowns, so the bot trades
// roughly a dozen times instead of churning. No new buys in the last
// scored bars; a late guard adds small liquid tranches only if the trade
// count is somehow still short of the guardrail.
//
// Deterministic: no clock, environment, randomness, or network. All state
// derives from the bars and account the harness sends.

import { runBars } from './vendor/makefun-bars.ts';
import type { BarsState, OrderInput } from './vendor/makefun-bars.ts';

const LIQUID = new Set(['SOL', 'WETH', 'JITOSOL']);
const SEED: Record<string, number> = { SOL: 0.15, WETH: 0.13, JITOSOL: 0.09, WIF: 0.08 };
const HORIZON = 72; // scored bars in the final window
const LAST_BUY_BAR = HORIZON - 5;

interface Feat {
  c: number;
  r3: number;
  r6: number;
  r12: number;
  dd24: number; // close vs rolling 24-bar high, <= 0
}

const history = new Map<string, number[]>();
const lastExit = new Map<string, number>();
const lastBuy = new Map<string, number>();
const lastSell = new Map<string, number>();
const peakGain = new Map<string, number>();
let ordersSent = 0;

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

function features(closes: number[]): Feat {
  const n = closes.length;
  const c = closes[n - 1]!;
  const ret = (k: number): number => (n > k ? c / closes[n - 1 - k]! - 1 : 0);
  const window = closes.slice(-24);
  const high = Math.max(...window);
  return { c, r3: ret(3), r6: ret(6), r12: ret(12), dd24: high > 0 ? c / high - 1 : 0 };
}

function slippageBps(symbol: string): number {
  // Wide enough that a normal next-open move plus pool impact fills,
  // tight enough to refuse a vertical chase. Thin meme pools get more room.
  return LIQUID.has(symbol) ? 120 : 200;
}

await runBars({
  onBatch(state: BarsState, batch) {
    const symbols = [...state.symbols.keys()].sort();
    for (const bar of batch.bars) {
      const scale = state.symbols.get(bar.symbol)?.price_scale ?? 0;
      const close = Number(BigInt(bar.c)) / 10 ** scale;
      const h = history.get(bar.symbol) ?? [];
      h.push(close);
      if (h.length > 96) h.shift();
      history.set(bar.symbol, h);
    }
    if (state.warmingUp) return [];

    const k = state.seq - state.warmupBars; // scored bar index, 0-based
    const equity = Number(state.equity) / 1e6;
    if (equity <= 0) return [];
    const feat = new Map<string, Feat>();
    const heldUsd = new Map<string, number>();
    for (const s of symbols) {
      const h = history.get(s);
      if (h && h.length > 0) feat.set(s, features(h));
      const pos = state.positions.get(s);
      heldUsd.set(s, pos ? Number(state.value(s, pos.qty)) / 1e6 : 0);
    }
    const exposure = symbols.reduce((a, s) => a + (heldUsd.get(s) ?? 0), 0) / equity;
    const ready = symbols.filter((s) => feat.has(s));
    const med3 = ready.length ? median(ready.map((s) => feat.get(s)!.r3)) : 0;
    const med6 = ready.length ? median(ready.map((s) => feat.get(s)!.r6)) : 0;
    const med12 = ready.length ? median(ready.map((s) => feat.get(s)!.r12)) : 0;
    const medDd = ready.length ? median(ready.map((s) => feat.get(s)!.dd24)) : 0;
    const breadth = ready.filter((s) => feat.get(s)!.r6 > 0).length;

    const orders: OrderInput[] = [];

    // ---- exits (any bar; cooldowns keep them rare) ----
    for (const s of symbols) {
      const pos = state.positions.get(s);
      if (!pos || pos.qty <= 0n || pos.cost <= 0n) continue;
      const held = heldUsd.get(s) ?? 0;
      const gain = held / (Number(pos.cost) / 1e6) - 1;
      peakGain.set(s, Math.max(peakGain.get(s) ?? -9, gain));
      const sinceSell = k - (lastSell.get(s) ?? -99);
      let sellFrac = 0;
      if (gain <= (LIQUID.has(s) ? -0.045 : -0.065)) sellFrac = 1;
      else if ((peakGain.get(s) ?? -9) >= 0.05 && gain <= (peakGain.get(s) ?? -9) - 0.025) sellFrac = 1;
      else if (med12 <= -0.032 && !LIQUID.has(s) && gain < 0 && sinceSell >= 10) sellFrac = 0.6;
      else if (gain >= 0.09 && sinceSell >= 10) sellFrac = 0.5;
      if (sellFrac > 0 && held * sellFrac >= 80) {
        const qty = sellFrac >= 1 ? pos.qty : (pos.qty * BigInt(Math.round(sellFrac * 100))) / 100n;
        if (qty > 0n) {
          orders.push({ side: 'sell', symbol: s, qty, max_slippage_bps: slippageBps(s) });
          lastSell.set(s, k);
          if (sellFrac >= 1) {
            lastExit.set(s, k);
            peakGain.set(s, -9);
          }
        }
      }
    }

    if (k > LAST_BUY_BAR) {
      ordersSent += orders.length;
      return orders;
    }

    // ---- seed door ----
    if (k === 0) {
      for (const s of Object.keys(SEED).sort()) {
        if (!feat.has(s)) continue;
        const notional = BigInt(Math.floor(equity * SEED[s]! * 1e6));
        if (notional >= 300_000_000n) {
          orders.push({ side: 'buy', symbol: s, notional_quote_units: notional, max_slippage_bps: slippageBps(s) });
          lastBuy.set(s, k);
        }
      }
      ordersSent += orders.length;
      return orders;
    }

    // ---- deployment doors, on 6-bar checkpoints only ----
    if (k % 6 === 0) {
      let cashUsd = Number(state.cash) / 1e6;
      let expo = exposure;
      const buy = (s: string, frac: number): boolean => {
        if (!feat.has(s)) return false;
        if (k - (lastExit.get(s) ?? -99) < 12) return false;
        if (k - (lastBuy.get(s) ?? -99) < 12) return false;
        const roomUsd = Number(state.weightRoom(s)) / 1e6;
        const amt = Math.min(equity * frac, 0.23 * equity - (heldUsd.get(s) ?? 0), roomUsd * 0.98, cashUsd - 0.02 * equity);
        if (amt < 300) return false;
        orders.push({
          side: 'buy',
          symbol: s,
          notional_quote_units: BigInt(Math.floor(amt * 1e6)),
          max_slippage_bps: slippageBps(s),
        });
        cashUsd -= amt;
        expo += amt / equity;
        lastBuy.set(s, k);
        return true;
      };

      // Revision after v1 grading + scenario replay: the 0.3% median-6h bar
      // confirmed rallies a checkpoint too late, costing more upside against
      // buy-and-hold than the false starts it filtered. 0.15% with the same
      // breadth (>=5/7) and 12h guards kept the down-market protection.
      const trendUp = med6 >= 0.0015 && breadth >= 5 && med12 >= -0.006;
      const washout = medDd <= -0.045 && med3 > -0.004;
      if (trendUp && expo < 0.92) {
        const ranked = [...ready].sort((a, b) => feat.get(b)!.r12 - feat.get(a)!.r12 || (a < b ? -1 : 1));
        for (const s of ranked) {
          if (expo >= 0.92) break;
          buy(s, 0.17);
        }
      } else if (washout && expo < 0.75) {
        const washed = [...ready].sort((a, b) => feat.get(a)!.dd24 - feat.get(b)!.dd24 || (a < b ? -1 : 1));
        for (const s of washed.slice(0, 3)) {
          if ((heldUsd.get(s) ?? 0) < 0.14 * equity) buy(s, 0.13);
        }
      } else if (k >= 18 && expo < 0.3 && med12 > -0.01 && breadth >= 4) {
        // Stabilisation floor: never sit almost fully in cash into a
        // recovering tape just because neither door fired.
        for (const s of ['SOL', 'WETH', 'WIF']) buy(s, 0.09);
      }

      // Trade-count guardrail insurance: if almost nothing has traded by
      // late in the window, add one small liquid tranche per checkpoint.
      if (k >= 48 && ordersSent + orders.length < 7 && expo < 0.6) {
        buy('SOL', 0.04) || buy('WETH', 0.04);
      }
    }

    ordersSent += orders.length;
    return orders;
  },
});
