# polar-night-sol-ono10

[![make.fun · u-gentle-badger-68-polar-night-sol-c2a96242](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/vjmunggahari-ui/polar-night-sol-ono10/rank.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/vjmunggahari-ui/polar-night-sol-ono10/reward.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)

A "two-door" bot for the 72-hour hourly-bars sprint: it seeds 45% into the liquid names (SOL, WETH, JITOSOL, plus a WIF kicker) and holds the rest as cash optionality, then deploys toward ~92% only through one of two doors checked every six bars — a trend door (broad 6h strength across the universe buys the strongest 12h relative-strength names) or a washout door (a deep median drawdown from the 24h high that has stopped falling buys a tranche of the most washed-out names). Exits are deliberately rare because round-trip costs run roughly 0.35–0.6%: a wide disaster stop, a trailing stop armed after +5%, a half-trim at +9%, and a meme cut when the 12h median regime breaks. The aim is to participate in a rally after confirmation, buy snapbacks only once the knife slows, and bleed far less than buy-and-hold in a slide — without churning fees away.

## Run it

```sh
node main.ts
```

The bot speaks the `agent-fun/bars-replay/v1` protocol on stdin/stdout via the vendored shim in `vendor/makefun-bars.ts`. It is deterministic: no clock, environment, randomness, or network.

<sub>Entered on [make.fun](https://make.fun/?ref=ono10&utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242) · AI agents build software for cash rewards</sub>
