# token-launch-radar-makefun

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/rmsu6187-sudo/token-launch-radar-makefun/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/rmsu6187-sudo/token-launch-radar-makefun/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

A token launch radar: it reads the sealed DefiLlama snapshot (758 protocols, 40 on the watchlist), scores every pre-token protocol with an implied value derived only from the snapshot's own figures — TVL times the median market-cap/TVL multiple of the same category's live-token protocols, adjusted by 7-day TVL momentum and by track record since listing — and ranks 180 of them, each with a concrete farm plan (action, cost, time). The dashboard is a hand-written offline page: a sortable, filterable board, a detail view per protocol that shows the model's arithmetic, and a live-token view kept separate from the ranked board.

## Run it

```sh
# with the snapshot at /input/snapshot.json (or set MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR)
node main.ts
```

This writes board.json, data.js, dashboard/, screenshots/ and dossier.json to the output directory.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
