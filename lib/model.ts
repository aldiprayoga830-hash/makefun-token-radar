// Launch Radar's model: one sealed snapshot of the protocol universe in, one ranked board out.
//
// The idea is peer pricing. The snapshot already contains protocols whose tokens trade: each of them
// states, in its own figures, what the market pays per dollar of TVL in its category. Launch Radar
// takes the median market-cap-to-TVL multiple of the trading peers in a category and applies it to
// the pre-token protocols in that category, then adjusts for what the snapshot says about momentum
// (seven-day TVL change), maturity (how long the protocol has run with no token) and breadth (how
// many chains it runs on):
//
//   implied = round( tvl_usd x category_multiple x momentum x maturity x breadth )
//
// category_multiple is the category's median peer multiple when at least MIN_PEERS protocols trade
// in it, and the median across every peer otherwise. Peer ratios are clamped to [0.01, 10] before
// any median, so one absurd print cannot move a category. No protocol name is ever special-cased:
// the same function scores every row, and the board is the whole candidate set the rule below draws.
//
// The candidate set is the protocols that record no token (no CoinGecko id, no symbol), minus the
// wrapped, staked and bridged products of tokens that already trade, drawn with the house's own
// rule: an excluded category, a whole word wrapped/staked/staking in the name, a version marker at
// the end of the name, or an exchange's name at its start. The snapshot's watchlist (the same rule
// above a $50M TVL floor) is a subset of the candidates by construction, and the board carries the
// candidates below the floor too: the floor is where the house stopped reading, not where value is.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's version label: the dashboard names it and the board carries it. */
export const MODEL_VERSION = 'launch-radar-1';

/** A category's own median is trusted only once this many of its protocols trade. */
export const MIN_PEERS = 5;
/** Peer market-cap-to-TVL ratios are clamped into this band before any median is taken. */
export const RATIO_FLOOR = 0.01;
export const RATIO_CAP = 10;
/** Seven-day change is read through this clamp, in per cent, before it becomes a factor. */
export const MOMENTUM_CLAMP = 30;
/** The momentum factor's reach: +30% maps to 1.20, -30% maps to 0.85. */
export const MOMENTUM_UP = 0.2;
export const MOMENTUM_DOWN = 0.15;
/** Maturity: this much premium per year on record, up to this many years. */
export const MATURITY_PER_YEAR = 0.04;
export const MATURITY_MAX_YEARS = 5;
/** A protocol with no listing date is read as this old, in years. */
export const UNKNOWN_AGE_YEARS = 1;
/** Breadth: this much per extra chain, counting at most this many chains. */
export const BREADTH_PER_CHAIN = 0.02;
export const BREADTH_MAX_CHAINS = 8;

/** One category's peer evidence: how many protocols trade in it and what the market pays per TVL dollar. */
export interface PeerMultiple {
  category: string;
  peers: number;
  multiple: number;
  /** True when the category clears MIN_PEERS and the board prices its candidates from it. */
  used: boolean;
}

/** The breakdown of one row's implied value: every factor the model applied, stated. */
export interface ModelBreakdown {
  category_multiple: number;
  peer_basis: 'category' | 'global';
  peer_count: number;
  momentum_factor: number;
  maturity_factor: number;
  breadth_factor: number;
}

/** One row of board.json: a pre-token protocol, its implied launch value and its farm plan. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  implied_multiple: number;
  model: ModelBreakdown;
  farm_steps: string[];
}

/** Everything the dashboard renders: the board, the peer evidence and the model's own statement. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  min_peers: number;
  global_multiple: number;
  peer_protocols: number;
  protocol_count: number;
  candidate_count: number;
  watchlist_size: number;
  board_size: number;
  below_floor_size: number;
  peers: PeerMultiple[];
  rows: BoardRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A whole day count from `listedAt` to `asOf`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list of numbers, taken on a sorted copy. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

// ---------------------------------------------------------------- the candidate rule

/** Categories that are a wrapped, staked or bridged product of a token that already trades. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** DefiLlama's version-marker rule: a name ending in a release is the next pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
/** A whole word that marks a product of another protocol's token, in any case. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;
/** An exchange's own product carries the exchange's name at the start of its name. */
const EXCHANGE_LED = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

/** Whether a protocol records no token at all: no CoinGecko id and no symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is a wrapped, staked or bridged product of a token that already trades. */
export function isProductOfAnother(p: SnapshotProtocol): boolean {
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return true;
  if (PRODUCT_WORD.test(p.name)) return true;
  if (VERSIONED.test(p.name)) return true;
  if (EXCHANGE_LED.test(p.name)) return true;
  return false;
}

/** Whether a protocol is a launch candidate: no token on record, and not another token's product. */
export function isCandidate(p: SnapshotProtocol): boolean {
  return recordsNoToken(p) && !isProductOfAnother(p);
}

// ---------------------------------------------------------------- peer multiples

/** A trading peer: a protocol whose token already has a market cap and a TVL to price it against. */
function isPeer(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
}

/** One peer's market-cap-to-TVL ratio, clamped into the band the model trusts. */
function peerRatio(p: SnapshotProtocol): number {
  return clamp((p.mcap_usd as number) / p.tvl_usd, RATIO_FLOOR, RATIO_CAP);
}

export interface PeerTable {
  global_multiple: number;
  peer_protocols: number;
  by_category: PeerMultiple[];
  /** The multiple a category's candidates are priced with, and the basis it came from. */
  multipleFor(category: string | null): { multiple: number; basis: 'category' | 'global'; peers: number };
}

/** The peer evidence of the whole snapshot: one median per category and one across all peers. */
export function peerTable(snapshot: Snapshot): PeerTable {
  const peers = snapshot.protocols.filter(isPeer);
  const global = peers.length > 0 ? median(peers.map(peerRatio)) : 1;
  const ratios = new Map<string, number[]>();
  for (const p of peers) {
    const key = p.category ?? '';
    const list = ratios.get(key);
    if (list === undefined) ratios.set(key, [peerRatio(p)]);
    else list.push(peerRatio(p));
  }
  const by_category: PeerMultiple[] = [...ratios.entries()]
    .map(([category, list]) => ({
      category,
      peers: list.length,
      multiple: round4(median(list)),
      used: list.length >= MIN_PEERS,
    }))
    .sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0));
  const medians = new Map(by_category.map((row) => [row.category, row]));
  return {
    global_multiple: round4(global),
    peer_protocols: peers.length,
    by_category,
    multipleFor(category: string | null) {
      const row = category === null ? undefined : medians.get(category);
      if (row !== undefined && row.used) return { multiple: row.multiple, basis: 'category' as const, peers: row.peers };
      return { multiple: round4(global), basis: 'global' as const, peers: peers.length };
    },
  };
}

// ---------------------------------------------------------------- the value model

/** The three adjustment factors one protocol gets, each from the snapshot's own figures. */
export function adjustments(p: SnapshotProtocol, asOf: string): { momentum: number; maturity: number; breadth: number; age: number | null } {
  const change = p.change_7d === null ? 0 : clamp(p.change_7d, -MOMENTUM_CLAMP, MOMENTUM_CLAMP);
  const momentum = change >= 0 ? 1 + (change / MOMENTUM_CLAMP) * MOMENTUM_UP : 1 + (change / MOMENTUM_CLAMP) * MOMENTUM_DOWN;
  const age = ageDays(asOf, p.listed_at);
  const years = age === null ? UNKNOWN_AGE_YEARS : age / 365.25;
  const maturity = 1 + Math.min(years, MATURITY_MAX_YEARS) * MATURITY_PER_YEAR;
  const counted = clamp(p.chains.length, 1, BREADTH_MAX_CHAINS);
  const breadth = 1 + (counted - 1) * BREADTH_PER_CHAIN;
  return { momentum, maturity, breadth, age };
}

/** The ranked board: every candidate, strongest implied value first, ranks 1..N. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const table = peerTable(snapshot);
  const watch = new Set(snapshot.watchlist);
  const scored = snapshot.protocols.filter(isCandidate).map((p) => {
    const { multiple, basis, peers } = table.multipleFor(p.category);
    const adj = adjustments(p, snapshot.as_of);
    const implied = Math.max(1, Math.round(p.tvl_usd * multiple * adj.momentum * adj.maturity * adj.breadth));
    return { p, implied, multiple, basis, peers, adj };
  });
  scored.sort((a, b) => b.implied - a.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  let previous = Number.POSITIVE_INFINITY;
  return scored.map((s, i) => {
    const value = Math.min(s.implied, previous);
    previous = value;
    return {
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      mcap_usd: s.p.mcap_usd,
      listed_at: s.p.listed_at,
      gecko_id: s.p.gecko_id,
      symbol: s.p.symbol,
      token_status: 'pre-token' as const,
      watchlist: watch.has(s.p.slug),
      age_days: s.adj.age,
      implied_value_usd: value,
      implied_multiple: round4(value / s.p.tvl_usd),
      model: {
        category_multiple: s.multiple,
        peer_basis: s.basis,
        peer_count: s.peers,
        momentum_factor: round4(s.adj.momentum),
        maturity_factor: round4(s.adj.maturity),
        breadth_factor: round4(s.adj.breadth),
      },
      farm_steps: farmSteps(s.p, s.adj.age),
    };
  });
}

// ---------------------------------------------------------------- farm plans
//
// A plan is five steps: set up and fund, take the family's core position, keep a weekly qualifying
// activity, hold through the risk that defines the family, and follow the protocol's own channels
// for the announcement. The words change with the family; the figures (capital, chains, hold) come
// from the protocol's own record. Every step carries its cost and its time inside the sentence.

type Family = 'dexs' | 'lending' | 'bridge' | 'yield' | 'perps' | 'cdp' | 'gaming' | 'other';

/** The playbook family a snapshot category farms with. */
function familyOf(category: string | null): Family {
  switch (category) {
    case 'Dexs':
      return 'dexs';
    case 'Lending':
    case 'Uncollateralized Lending':
    case 'Collateral Markets':
      return 'lending';
    case 'Bridge':
    case 'Cross Chain Bridge':
    case 'Canonical Bridge':
      return 'bridge';
    case 'Yield':
    case 'Yield Aggregator':
    case 'Risk Curators':
    case 'Onchain Capital Allocator':
    case 'Liquidity Manager':
    case 'Leveraged Farming':
    case 'Farm':
    case 'Basis Trading':
    case 'Indexes':
    case 'Options Vault':
    case 'RWA':
    case 'Staking Pool':
    case 'Restaking':
      return 'yield';
    case 'Derivatives':
    case 'Options':
    case 'Interest Rate Derivatives':
    case 'Synthetics':
      return 'perps';
    case 'CDP':
    case 'CDP Manager':
    case 'Algo-Stables':
    case 'Dual-Token Stablecoin':
    case 'Stablecoin Issuer':
    case 'Stablecoin Wrapper':
      return 'cdp';
    case 'NFT Marketplace':
    case 'Gaming':
      return 'gaming';
    default:
      return 'other';
  }
}

const L2_CHAINS = new Set([
  'Arbitrum', 'Arbitrum Nova', 'Base', 'Optimism', 'zkSync Era', 'Linea', 'Scroll', 'Mantle', 'Blast',
  'Mode', 'Taiko', 'Starknet', 'Metis', 'Unichain', 'Zora', 'Ink', 'Soneium', 'World Chain',
  'Polygon zkEVM', 'Abstract', 'Sophon', 'Zircuit', 'Kroma', 'BOB', 'Fraxtal', 'Swellchain', 'Mint',
  'X Layer', 'Op_Bnb', 'Astar zkEVM', 'Cronos zkEVM', 'Manta', 'Boba', 'Lisk', 'Lens', 'Etherlink',
]);
const CHEAP_CHAINS = new Set([
  'Binance', 'Polygon', 'Avalanche', 'Fantom', 'Sonic', 'Gnosis', 'xDai', 'Celo', 'Cronos', 'Tron',
  'Sui', 'Aptos', 'Near', 'Sei', 'Berachain', 'Monad', 'Hyperliquid L1', 'Klaytn', 'Moonbeam',
  'Moonriver', 'Aurora', 'Fuse', 'Kava', 'Harmony', 'IoTeX', 'CORE', 'WEMIX', 'Chiliz', 'Ronin',
  'Plasma', 'MegaETH', 'Somnia', 'ApeChain', 'Eclipse', 'Katana', 'Plume', 'Story', 'Hemi', 'TAC',
]);

type ChainClass = 'solana' | 'l2' | 'cheap' | 'mainnet' | 'other';

/** How expensive a chain is to farm on: mainnet, Solana, an L2, a cheap L1, or the long tail. */
function chainClass(chain: string): ChainClass {
  if (chain === 'Solana') return 'solana';
  if (chain === 'Ethereum' || chain === 'Bitcoin') return 'mainnet';
  if (L2_CHAINS.has(chain)) return 'l2';
  if (CHEAP_CHAINS.has(chain)) return 'cheap';
  return 'other';
}

const CLASS_RANK: Record<ChainClass, number> = { solana: 0, l2: 1, cheap: 1, other: 2, mainnet: 3 };

/** The cheapest chain a protocol runs on, for funding advice; ties keep the record's own order. */
function cheapestChain(p: SnapshotProtocol): string {
  let best = p.chains[0] ?? 'its main chain';
  let rank = CLASS_RANK[chainClass(best)];
  for (const chain of p.chains) {
    const r = CLASS_RANK[chainClass(chain)];
    if (r < rank) {
      best = chain;
      rank = r;
    }
  }
  return best;
}

/** What one transaction costs on a chain, in words a plan can carry. */
function feePhrase(chain: string): string {
  switch (chainClass(chain)) {
    case 'solana':
      return 'network fees are under a cent';
    case 'l2':
      return 'gas costs a few cents a transaction';
    case 'cheap':
      return 'gas costs well under a dollar a transaction';
    case 'mainnet':
      return 'mainnet gas runs about $4-20 a transaction, so batch your actions into as few transactions as you can';
    default:
      return 'transaction fees are typically well under a dollar';
  }
}

/** The short form of the fee phrase, for the middle of a sentence. */
function feeShort(chain: string): string {
  switch (chainClass(chain)) {
    case 'solana':
      return 'fees of under a cent';
    case 'l2':
      return 'a few cents of gas';
    case 'mainnet':
      return 'mainnet gas of about $4-20';
    default:
      return 'under a dollar of gas';
  }
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 250;
  if (p.tvl_usd >= 50_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The family's core position: the one action its interface is built around. */
function coreStep(family: Family, p: SnapshotProtocol, capital: number, primary: string): string {
  const name = p.name;
  switch (family) {
    case 'dexs':
      return `Provide $${capital} of liquidity to ${name}'s deepest pool on ${primary} (a stablecoin or major-asset pair if one is offered) and keep the LP position in this wallet. Cost: $${capital} of capital split across both sides of the pair, plus ${feeShort(primary)} to open the position. Time: about 15 minutes.`;
    case 'lending':
      return `Supply $${capital} of USDC or the chain's main asset to ${name} on ${primary}; if its markets allow, draw one small borrow of no more than a third of the supplied value against it, then repay and redraw it once so both sides of the market have seen the wallet. Cost: $${capital} of capital plus ${feeShort(primary)}. Time: about 15 minutes.`;
    case 'bridge':
      return `Bridge $${capital} of USDC or ETH through ${name} to the chain it serves and keep the bridged funds working on the far side instead of bridging straight back. Cost: $${capital} of capital plus the bridge fee and gas on both sides, usually under $10 in total. Time: about 20 minutes, including the wait for finality.`;
    case 'yield':
      return `Deposit $${capital} into ${name}'s flagship vault or staking contract on ${primary} and keep the share or receipt tokens in this wallet untouched. Cost: $${capital} of capital plus ${feeShort(primary)} for the deposit. Time: about 10 minutes.`;
    case 'perps':
      return `Deposit $${capital} of USDC as margin on ${name} and open one small position at no more than 3x leverage - a hedge against an asset you hold elsewhere is the safest first trade. Cost: $${capital} of margin plus trading fees of roughly 0.05% on the way in and out. Time: about 15 minutes.`;
    case 'cdp':
      return `Open a vault on ${name} on ${primary}: lock $${capital} of collateral (ETH or a liquid staking token) and mint a modest amount of its stablecoin, no more than 40% of the collateral's value, then hold the minted stablecoin or park it in the protocol's own savings module if it has one. Cost: $${capital} of collateral plus ${feeShort(primary)}. Time: about 20 minutes.`;
    case 'gaming':
      return `Buy the cheapest useful starter asset in ${name}'s marketplace on ${primary} - a playable character, a land plot or a starter pack - for about $${capital}, and link this wallet inside the game or app. Cost: about $${capital} for the asset plus ${feeShort(primary)}. Time: about 20 minutes.`;
    default:
      return `Make ${name}'s core product your position: deposit $${capital} on ${primary} into its main pool, vault or account and complete the one action its interface is built around. Cost: $${capital} of capital plus ${feeShort(primary)}. Time: about 15 minutes.`;
  }
}

/** The family's weekly qualifying activity: the action its points or snapshot would count. */
function activityStep(family: Family, p: SnapshotProtocol, primary: string): string {
  const name = p.name;
  switch (family) {
    case 'dexs':
      return `Route two or three swaps a week through ${name}'s own interface on ${primary} and leave the liquidity in place between them; steady volume plus time in the pool is what a points system usually counts. Cost: swap fees of roughly 0.05-0.3% per trade plus a few dollars of gas a week. Time: 10 minutes a week.`;
    case 'lending':
      return `Check the position weekly and keep its health factor above 2: top up collateral or repay part of the borrow whenever it drifts lower, and let the supply clock keep running between checks. Cost: a few dollars of gas per adjustment. Time: 10 minutes a week.`;
    case 'bridge':
      return `Make one small bridge transfer a week in alternating directions through ${name} and use one application on the destination chain each time, so the wallet builds a history on both sides of the bridge. Cost: roughly $2-8 a week in bridge and gas fees. Time: 10 minutes a week.`;
    case 'yield':
      return `Top the position up by a small amount each month and, where ${name} keeps a points page or live governance, claim any rewards and cast any open vote from this same wallet. Cost: a few dollars of gas a month. Time: 10 minutes a month.`;
    case 'perps':
      return `Trade two or three times a week on ${name} in small size and close each position within a few days; steady volume across many weeks counts for more than one large trade. Cost: trading fees plus funding, roughly $3-10 a week at this size. Time: 15 minutes a week.`;
    case 'cdp':
      return `Check the vault's collateral ratio weekly and keep it at least half again above the liquidation ratio: add collateral or repay minted stablecoin whenever it drifts down. Cost: a few dollars of gas per adjustment. Time: 10 minutes a week.`;
    case 'gaming':
      return `Use the app in short sessions two or three times a week and finish the weekly quest, match or listing task it offers; activity streaks are what a game's launch usually rewards. Cost: small in-app or marketplace fees, roughly $1-5 a week. Time: 30 minutes a week.`;
    default:
      return `Return once a week and repeat one qualifying action on ${name} - a deposit, a claim, a vote or a transaction - from the same wallet, so the history is steady rather than a single burst. Cost: a few dollars of gas a week. Time: 10 minutes a week.`;
  }
}

/** The family's hold: how long, and the risk that defines the family, watched for. */
function holdStep(family: Family, p: SnapshotProtocol, capital: number, hold: number): string {
  const name = p.name;
  switch (family) {
    case 'dexs':
      return `Hold the position for at least ${hold} days. Watch the pair weekly: a one-sided price move can leave you holding the weaker asset (impermanent loss), so treat the $${capital} as money you can leave untouched for the whole window. Cost: the $${capital} stays in the pool. Time: ${hold} days, with a 5-minute weekly check.`;
    case 'lending':
      return `Hold the supply for at least ${hold} days. The risk is liquidation if collateral value falls fast, so never let a borrow drift near the liquidation line and never supply an asset you cannot afford to see locked in a stressed market. Cost: the $${capital} stays supplied. Time: ${hold} days, with a weekly health check.`;
    case 'bridge':
      return `Keep bridged funds working for at least ${hold} days. Bridge contracts are a common attack target, so keep only the farming amount on the far side and split any larger sum across several weeks of transfers rather than one. Cost: the $${capital} stays bridged. Time: ${hold} days.`;
    case 'yield':
      return `Hold the shares for at least ${hold} days. A vault is only as safe as its strategy and whoever runs it, so read the stated strategy once at the start and withdraw if it changes into something you did not sign up for. Cost: the $${capital} stays in the vault. Time: ${hold} days, with a monthly review.`;
    case 'perps':
      return `Keep trading for at least ${hold} days. Liquidation is the risk: keep the margin ratio comfortably above the maintenance line, use stop-losses, and never add to a losing position to chase a points target. Cost: the $${capital} stays as margin. Time: ${hold} days.`;
    case 'cdp':
      return `Keep the vault open for at least ${hold} days. The risks are liquidation in a fast market fall and the stablecoin trading below its peg, so size the mint conservatively and keep spare collateral in this wallet for a top-up. Cost: the $${capital} stays locked. Time: ${hold} days, with a weekly ratio check.`;
    case 'gaming':
      return `Keep the asset and the activity streak going for at least ${hold} days. Game assets can fall to near zero, so treat the starter purchase as a sunk cost and never chase a rarer asset on a rumoured drop. Cost: the $${capital} stays in the asset. Time: ${hold} days.`;
    default:
      return `Hold the position for at least ${hold} days. The standing risk is the smart contract itself, so start at this size, read ${name}'s documentation once, and withdraw if its terms or its team's communication change materially. Cost: the $${capital} stays deployed. Time: ${hold} days.`;
  }
}

/** A protocol's farm plan: five steps from the family's playbook and the protocol's own record. */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const family = familyOf(p.category);
  const primary = p.chains[0] ?? 'its main chain';
  const cheap = cheapestChain(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const steps = [
    `Set up a fresh wallet for this farm and fund it on ${cheap}, where ${feePhrase(cheap)}. Keep its seed phrase offline and never reuse this wallet for unrelated holdings. Cost: the $${capital} position capital below plus a few dollars to get started. Time: about 10 minutes to set up.`,
    coreStep(family, p, capital, primary),
    activityStep(family, p, primary),
    holdStep(family, p, capital, hold),
    `Follow ${p.name}'s official channels - its site, its blog and its community announcements - and turn on notifications for points, snapshot or token news, because a claim is usually announced there first and only briefly. Review the whole position against this plan once a month and keep a dated log of every step. Cost: nothing. Time: 15 minutes a month.`,
  ];
  return steps.map((s) => {
    const t = s.trim();
    if (t.length > 600) return `${t.slice(0, 596)}...`;
    if (t.length < 20) return `${t} Keep the position open and check the protocol's own page weekly.`;
    return t;
  });
}

// ---------------------------------------------------------------- the radar data

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const table = peerTable(snapshot);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    min_peers: MIN_PEERS,
    global_multiple: table.global_multiple,
    peer_protocols: table.peer_protocols,
    protocol_count: snapshot.protocols.length,
    candidate_count: board.length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    below_floor_size: board.filter((r) => r.tvl_usd < snapshot.floor_usd).length,
    peers: table.by_category,
    rows: board,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: size, coverage, ranks, order, values, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100 to 4,000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'the board names a slug twice';
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  for (let i = 0; i < board.length; i++) {
    const r = board[i]!;
    if (r.rank !== i + 1) return `row ${i + 1} carries rank ${r.rank}`;
    if (i > 0 && r.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) {
      return `${r.slug} has implied value ${r.implied_value_usd}`;
    }
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters once trimmed`;
    }
  }
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value: a board that ranks nothing by value is not a ranking`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
