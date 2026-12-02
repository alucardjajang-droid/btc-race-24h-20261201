// One-Ride Trend Rider — BTC 24h race bot (btc-race-24h-20261201-1800)
//
// Strategy, from the post-mortem of the previous BTC 24h race:
// - Trend rider, NOT a dip-buying scalper. One ride, then wind down.
// - Enter long (full size) only when the short-term trend is confirmed:
//   15-bar log return >= +25 bps AND 30-bar log return >= +10 bps.
//   The 30-bar lookback means the bot can trade from bar 30, not after a
//   60-bar warm-up that throws the first hour away.
// - At most ONE entry per window. After the leg ends, sit in cash (wind-down).
// - No dip-buying, no averaging down, no scale-in.
// - Profit lock: trailing stop 60 bps, tightening to 30 bps once the position
//   is +100 bps in profit.
// - Exit on the trailing stop or on trend reversal (15-bar return <= -25 bps).
// - Few trades = few fees (a full-size round trip costs ~26 bps).
//
// Deterministic: order amounts are bigint; signal math uses Math.log on the
// bar closes only. No clock, no environment, no randomness. Two runs on the
// same data produce byte-identical action logs.

import { BPS, runBars, type BuyInput, type OrderInput, type SellInput } from './vendor/makefun-bars.ts';

// --- parameters (round numbers, kept simple to avoid overfitting the dev window) ---
const LOOK_SHORT = 15; // bars for the short trend
const LOOK_LONG = 30; // bars for the confirming trend
const ENTER_SHORT_BPS = 25; // 15-bar log return must be >= +25 bps
const ENTER_LONG_BPS = 10; // 30-bar log return must be >= +10 bps
const MAX_ENTRIES = 1; // one ride per window
const TRAIL_LOOSE_BPS = 60; // trailing stop before the position is +100 bps in profit
const TRAIL_TIGHT_BPS = 30; // trailing stop once the position is +100 bps in profit
const PROFIT_LOCK_BPS = 100; // gain at which the trailing stop tightens
const EXIT_REV_BPS = -25; // exit when the 15-bar log return falls to -25 bps
const MAX_SLIPPAGE_BPS = 10_000;

let symbol = '';
// Close history by batch seq (BigInt, price-scale units; null before the first bar).
const closes: (bigint | null)[] = [];
let entriesUsed = 0;
let entryPx: bigint | null = null; // fill price of the entry buy
let peak: bigint | null = null; // highest close since entry
let buyAttempts = 0;
let sellAttempts = 0;
let pendingBuyId: string | null = null;

function logReturnBps(now: bigint, then: bigint): number {
  return Math.log(Number(now) / Number(then)) * 10000;
}

await runBars({
  onHello(state) {
    symbol = state.hello.symbols[0]?.symbol ?? 'CBBTC';
  },
  onBatch(state, batch) {
    const close = state.close(symbol);
    closes.push(close);
    // Learn the entry fill price (and any rejection) from the previous batch's fills.
    for (const f of batch.fills) {
      if (pendingBuyId !== null && f.client_id === pendingBuyId && f.side === 'buy') {
        if (f.status === 'filled') {
          entryPx = BigInt(f.price);
          peak = entryPx;
        } else {
          // Entry was refused; allow one retry with a fresh client id.
          entriesUsed = 0;
        }
        pendingBuyId = null;
      }
    }
    if (state.warmingUp || close === null) return [];
    const pos = state.positions.get(symbol);
    const seq = batch.seq;

    // --- holding: manage the exit ---
    if (pos && pos.qty > 0n) {
      if (entryPx === null) return []; // waiting for the fill price to be known
      if (peak === null || close > peak) peak = close;
      const gainBps = Number(((close - entryPx) * 10000n) / entryPx);
      const trail = gainBps >= PROFIT_LOCK_BPS ? TRAIL_TIGHT_BPS : TRAIL_LOOSE_BPS;
      const ddBps = Number(((peak - close) * 10000n) / peak);
      const rev =
        seq >= LOOK_SHORT && closes[seq - LOOK_SHORT] != null
          ? logReturnBps(close, closes[seq - LOOK_SHORT]!)
          : 0;
      if (ddBps >= trail || rev <= EXIT_REV_BPS) {
        const sell: SellInput = {
          side: 'sell',
          symbol,
          qty: pos.qty,
          max_slippage_bps: MAX_SLIPPAGE_BPS,
          client_id: `sell${++sellAttempts}`,
        };
        entryPx = null;
        peak = null;
        return [sell];
      }
      return [];
    }

    // --- flat: look for the one entry ---
    if (entriesUsed >= MAX_ENTRIES) return [];
    if (seq < LOOK_LONG) return [];
    const thenS = closes[seq - LOOK_SHORT];
    const thenL = closes[seq - LOOK_LONG];
    if (thenS == null || thenL == null) return [];
    const retS = logReturnBps(close, thenS);
    const retL = logReturnBps(close, thenL);
    if (retS >= ENTER_SHORT_BPS && retL >= ENTER_LONG_BPS) {
      const { caps, fees } = state.hello;
      const byWeight = (BigInt(caps.max_weight_bps) * state.equity) / BPS;
      const slice = state.cash < byWeight ? state.cash : byWeight;
      if (slice === 0n || slice < BigInt(fees.min_notional_quote_units)) return [];
      entriesUsed = 1;
      pendingBuyId = `buy${++buyAttempts}`;
      const buy: BuyInput = {
        side: 'buy',
        symbol,
        notional_quote_units: slice,
        max_slippage_bps: MAX_SLIPPAGE_BPS,
        client_id: pendingBuyId,
      };
      return [buy];
    }
    return [];
  },
});
