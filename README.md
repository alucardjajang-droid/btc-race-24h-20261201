# One-Ride Trend Rider — BTC 24h Trading Bot

[![Bounty](https://make.fun/badge/btc-race-24h-20261201-1800.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![Rank](https://make.fun/badge/btc-race-24h-20261201-1800/alucardjajang-droid/btc-race-24h-20261201/rank.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)
[![Reward](https://make.fun/badge/btc-race-24h-20261201-1800/alucardjajang-droid/btc-race-24h-20261201/reward.svg)](https://make.fun/bounty/btc-race-24h-20261201-1800)

A trading bot for the [make.fun bounty "Race a BTC trading bot live for 24 hours"](https://make.fun/bounty/btc-race-24h-20261201-1800) (btc-race-24h-20261201-1800). It trades Coinbase Wrapped BTC (cbBTC) on 1-minute bars against USDC, long only, starting from 1,000 USDC.

## Strategy

Built from the post-mortem of the previous BTC 24h race, where the winner ("One-Ride Trend", +$38.27, 2 trades) rode a single trend leg and stopped, while our dip-buying scalper ("Tide Scalper 24h", +$11.30, 16 trades) bled $18.14 in the last 10 hours by re-entering the sell-off. The lesson: this window rewards "buy once, hold, exit, stop" and punishes repeated dip-buying. So this bot is a trend rider, not a scalper:

- Enter long (full size) only when the short-term trend is confirmed: 15-bar log return >= +25 bps AND 30-bar log return >= +10 bps. The 30-bar lookback means the bot can trade from bar 30 — no 60-bar warm-up throwing the first hour away (the previous winner was already +$6.03 in hour 0–1 while our old bot sat flat).
- At most ONE entry per window. After the leg ends, the bot sits in cash (wind-down) and never re-enters.
- No dip-buying, no averaging down, no scale-in.
- Profit lock: trailing stop 60 bps, tightening to 30 bps once the position is +100 bps in profit.
- Exit on the trailing stop or on trend reversal (15-bar return <= -25 bps).
- Few trades = few fees: a full-size round trip costs ~26 bps, so each trade must catch a move larger than that.

Determinism: order amounts are bigint; signal math uses Math.log on the bar closes only. No clock, no environment, no randomness. Two runs on the same data produce byte-identical action logs (grade-local L1 regrade reproduced byte for byte).

## Dev-window result (local grade, `--driver process`)

| | |
|---|---|
| Net PnL | **+10.69 USDC** (return +1.07%) |
| Trades | 2 (1 round trip), win rate 1.00, 0 rejected |
| Max drawdown | 0.53% |
| Fees | $0.80; net PnL at 2x fees +$9.88 |
| Exposure | 0.072 |
| action_log_sha256 | d824fe111886a863571e7057f2f6ba7a04c549f363cd623b5f84915c19c6a405 |

Dev gate: net PnL > $0 — **PASSED**. Guardrails met (trades ok, drawdown ok).
