# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aldiprayoga830-hash/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aldiprayoga830-hash/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Launch Radar ranks every pre-token protocol in the sealed DefiLlama snapshot by an implied launch value. The model (lib/model.ts) derives a median market-cap-to-TVL multiple for each category from the snapshot's own token-bearing protocols, then applies it to each candidate that records no token yet — all 40 watchlist protocols above the $50M floor and 138 more below it, 198 rows in all — adjusting for seven-day TVL momentum, the protocol's age, and its chain breadth. main.ts writes board.json and a static dashboard (board, per-protocol detail views with the full model breakdown, and a five-step farm plan for every protocol) that runs entirely offline.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=nj3vq9dq&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
