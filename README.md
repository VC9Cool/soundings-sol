# Soundings

**How much of a treasury sale fits inside a cost limit?**

[Open the planner](https://soundings-sol.carelessfish.chatgpt.site/) · [Data powered by CoinGecko](https://www.coingecko.com/en/api) · Solana mainnet

A treasury wants to turn 8,000 SOL into USDC. Its policy allows a 60 bp shortfall against the market reference. A quote for all 8,000 SOL does not tell the treasurer where the limit is, how much of the shortfall comes from the size of the trade, or what happens if liquidity leaves.

Soundings checks 1,000 sale sizes against the same Solana state. It compares every whole-lot split between a concentrated Orca pool and a Raydium v4 pool. It never asks for an address, connects a wallet or builds a transaction.

![The default replay with a size limit, cost curve and two-pool split](images/desktop.png)

## Try it in a minute

1. Open the planner. It boots into an explicitly dated replay from 15 December 2026, 08:02:54 UTC. No external requests are needed for that case.
2. The full size costs **75.93 bp** in this replay. Choose **Within limit** to inspect the **6,176 SOL** size and its proceeds. One lot is 8 SOL. The next lot would breach the limit.
3. Choose **50%** under liquidity removed. Only **3,088 SOL** fits in this scenario. Pick any chart position or focus the chart and use the arrow keys. Shift changes ten lots.
4. Choose **Verify on Solana** to test two separate public swap examples. Then **Read live data** to re-run the planner with a new slot and new CoinGecko prices. A fresh result should differ. Print the plan to preserve the selected case and its assumptions.

![Half-depth sensitivity and the smaller size inside the limit](images/shock.png)

## Run locally

Use Node.js 22.18+ and a current browser. There is no build step, API key or runtime dependency. Set an optional port using [.env.example](.env.example) as a guide, or run directly.

```sh
node server.mjs
# Open http://127.0.0.1:4096
```

Offline calculations work over localhost and secure HTTPS origins. The live buttons call public RPC and market data endpoints from your browser. Your order parameters stay in the tab. Providers can see a normal HTTP request including the requester IP.

Only the independent comparison tests require development packages.

```sh
npm ci --ignore-scripts
npm test
npm run snapshot
```

The first two commands install pinned test dependencies and run 18 tests without a network connection during testing. The final command is a separate read-only network check of current quotes and the two public transactions. It never replaces the bundled replay. Public services may rate-limit, be unavailable or omit older transactions.

## How CoinGecko API is used

[Data powered by CoinGecko](https://www.coingecko.com/en/api). One [Simple Price](https://docs.coingecko.com/reference/simple-price) request reads the USD prices of `solana` and `usd-coin`, using full precision and both update timestamps.

- Divide SOL/USD by USDC/USD. Treating USDC as a fixed dollar would change the budget, especially during a depeg.
- Round that cross-rate once to nano-USDC per SOL. Compare the output of every candidate size to this reference before display rounding. A 60 bp limit requires at least 99.40% of that reference value.
- Both price observations and the Solana clock must be within 180 seconds of the read and each other. Reject missing timestamps and clocks more than 30 seconds ahead. A live result ages into a labeled historical comparison. Failure keeps the previous timestamp and never silently substitutes a dollar peg.
- The historical example stores a derived ratio and observation times for the analysis. The two prices in that case were updated at 08:01:56 UTC, 58 seconds before the pool clock. A gap can reflect asynchronous pricing. The reference is not a tradable quote.

## How Solana is used

[PublicNode](https://solana-rpc.publicnode.com) supplies two [getMultipleAccounts](https://solana.com/docs/rpc/http/getmultipleaccounts) reads with finalized commitment. The first only discovers the tick window and vaults. The second requests a minimum context slot and replaces **every** input with one response. Ten accounts cover two pool states, four SPL vaults, three tick arrays and the Clock sysvar. Decode fails on a mismatched slot, mint, owner, vault, classic fee tier, array address or account layout. Reload if price moves outside the initial window.

| Pool | Inputs and math |
| --- | --- |
| [Orca Whirlpool](https://explorer.solana.com/address/Czfq3xZZDmsdGdUyrNLtRhGc47cXcZtLG4crryfu44zE) | SOL in, USDC out. Walk downward from the Q64.64 square-root price. At each initialized tick charge a rounded-up fee, apply a rounded-down output and subtract the signed liquidity change. Stop at the captured edge. |
| [Raydium AMM v4](https://explorer.solana.com/address/58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2) | Only swap-only status 6. Subtract both need-take-PnL counters from the vaults. Deduct the rounded-up fee. For reserves X,Y and net input a, output is floor(aY/(X+a)). See the [published program math](https://github.com/raydium-io/raydium-amm/blob/master/program/src/math.rs). |

Solana quantities use BigInt lamports and micro-USDC. Fees come from the accounts. A leg reaching beyond the loaded Orca window is excluded. The pool values and token accounts in the [replay slot](https://explorer.solana.com/block/481734002) were captured before running the example. SHA-256 checks detect file changes relative to the packaged version. They do not independently authenticate historical RPC data.

## Where the cost comes from

Each of the 1,000 sizes is a separate what-if using the same initial state. For size n, try all n+1 whole-lot allocations and keep the one with most USDC. That is 501,500 split comparisons per scenario. Choose the largest passing size, even if rounding interrupts monotonicity. The result is optimal on this finite grid for these two pools within the captured window.

1. **Basis** equals CoinGecko value less the weighted pre-trade value at the two pool prices.
2. **Fees** use each pool's starting price to value the input fee.
3. **Impact and rounding** equal the remaining marked value less actual modeled output.

These amounts reconcile to the micro-USDC before formatting. For the full replay ticket the split is 7,464 SOL on Orca and 536 SOL on Raydium. Estimated proceeds are 437,187.105987 USDC. The advantage over the better single-pool model is 205.075831 USDC before external costs. Totals shown in cents can differ by one cent from the sum of displayed components.

A stress level scales active liquidity at every band and both constant-product reserves by the retained fraction. The starting price stays fixed apart from integer rounding. These scenarios do not predict LP behavior.

## Check a real vault change

The two examples below are unrelated third-party transactions. Their input is the increase in the SOL vault. Their output is the decrease in the USDC vault. Both were selected because the starting vault balances matched a nearby captured snapshot and the movement was in the supported direction. Net pool changes can be one leg of a larger routed trade.

| Example | State slot | Transaction slot | Vault SOL in | Modeled and observed USDC out |
| --- | ---: | ---: | ---: | ---: |
| [Orca](https://solscan.io/tx/3bXm8NwZiQNnFfbGp2qiv5MHtD4Ery9o8M2Y8ywz4NxxWMckfWGafe28GMh6e88uLjRACMMjN38ybyD1bCbDbuat) | 481735276 | 481735277 | 0.398486249 | 21.931628 |
| [Raydium](https://solscan.io/tx/3vmzevwq52x1qbSd83HMEhQbnH7ixX1p7pV9DrQDjizShbVMLXcBtte3BM7QJHnzKzxJNev9MEcTnZeheoxGwqj1) | 481734361 | 481734374 | 0.272951223 | 15.000000 |

**Verify on Solana** first recomputes each example from local state, then requests [getTransaction](https://solana.com/docs/rpc/http/gettransaction). “On-chain match” requires a successful result with the requested signature and slot, the expected vault accounts and both pairs of exact pre/post balances. A saved match alone means the live check was unavailable. This is a spot check of two small swaps. It cannot establish large-order execution quality, all intervening pool state or a future fill.

![Live RPC check and public transaction links](images/audit.png)

## Validation and limitations

- Tests compare every supported tick (887,273 values) and 256 in-window quotes with the January 2025 [Apache-2.0 reference release](https://github.com/orca-so/whirlpools/blob/fa6429d1e413893b34dc38cbbd009984b6bc5f28/LICENSE), `@orca-so/whirlpools-core@1.0.3`. Solana Kit cross-checks the browser's derived addresses. Neither dependency is loaded into the web app.
- The app compares a **fixed pair of pools**. Deeper routes may exist. Each leg assumes immediate access to the observed liquidity. Selling repeated batches changes the next starting state. Routing, setup, gas, wrapping, priority fees, MEV and timing risk are excluded. wSOL is treated as SOL one for one. Get a fresh executable quote before making a decision.
- Built in December 2026 for the Long Tail Trading & Financial Markets track. This is a new size and execution-cost planner. Its market and chain reads are public. No keys, private accounts, paid datasets or generated trade results are needed. The hypothetical order sizes and depth scenarios are explicitly modeled.

DM Sans and IBM Plex Mono are included under their respective OFL terms in [web/fonts](web/fonts).
