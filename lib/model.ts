// The token launch radar's model: one sealed snapshot in, one ranked board of pre-token protocols out.
//
// THE BOARD. Only protocols that record no token (gecko_id and symbol both null) are ranked: a protocol
// whose token already trades has a market price, and mixing the market's numbers into a model of
// not-yet-issued tokens would rank nothing. Every slug on the snapshot's watchlist is on the board (the
// floor, never the ceiling); below the floor the board adds the largest remaining rankable pre-token
// protocols by TVL, skipping exchange categories and versioned pools of other protocols.
//
// THE VALUE MODEL. No name is ever special-cased and no value is typed in by hand. For each protocol:
//
//   implied = TVL x category_multiple x momentum x track_record        (rounded to whole dollars)
//
// - category_multiple is what the market itself pays for a dollar of TVL in the protocol's own
//   category: the median market-cap / TVL ratio across the snapshot's tokened protocols in that
//   category. A category median is only trusted with at least MIN_CATEGORY_PEERS tokened peers;
//   below that the board falls back to the global median across every tokened protocol in the
//   snapshot. Either way the multiple is clamped to [MULTIPLE_MIN, MULTIPLE_MAX] so one thin or
//   mania-priced peer set cannot dominate a category.
// - momentum reads the protocol's own 7-day TVL change, clamped to [-50, +100] percent (the snapshot
//   carries prints far outside that band; they are data errors or one-week wonders, not signal), and
//   moves the value by half the clamped change: a protocol growing 20% in a week is worth 10% more
//   than its static TVL says, one shrinking 20% is worth 10% less. Unreported change counts as 0.
// - track_record rewards time survived without a token: +30% at five years, scaled linearly, because
//   a protocol that has run for years at size and still records no token has a larger, older user
//   base for a launch to land on than one listed last month. An unreported listing date counts as
//   one year, the neutral middle of the board.
//
// THE FARM PLANS. Each row's steps are generated from the protocol's own record: its category picks
// the actions, its first chains pick where they happen and what the gas costs, its TVL picks a sane
// position size and its age picks the holding window. The same generator, ported line for line, runs
// in dashboard/app.js so the page's detail view shows the very steps board.json carries.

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

/** The model's constants, stated on the dashboard so a reader can re-run the arithmetic. */
export interface ModelConstants {
  min_category_peers: number;
  multiple_min: number;
  multiple_max: number;
  momentum_weight: number;
  momentum_floor_pct: number;
  momentum_cap_pct: number;
  age_premium: number;
  age_horizon_days: number;
  unknown_age_days: number;
  early_rows: number;
}

export const MODEL: ModelConstants = {
  min_category_peers: 4,
  multiple_min: 0.03,
  multiple_max: 2.5,
  momentum_weight: 0.5,
  momentum_floor_pct: -50,
  momentum_cap_pct: 100,
  age_premium: 0.3,
  age_horizon_days: 1825,
  unknown_age_days: 365,
  early_rows: 140,
};

export const MODEL_VERSION = 'radar-2';

/** How many already-trading protocols the dashboard's "already trading" strip carries, by market cap. */
export const LIVE_ROWS = 12;

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  model: {
    category_multiple: number;
    multiple_source: 'category' | 'global';
    multiple_peers: number;
    momentum_factor: number;
    age_factor: number;
  };
  farm_steps: string[];
}

/**
 * One compact row of data.js, as a positional array so the file stays small enough to read whole.
 * Columns: 0 rank, 1 slug, 2 name, 3 category, 4 chains, 5 tvl_usd, 6 change_7d, 7 age_days,
 * 8 implied_value_usd, 9 category_multiple, 10 momentum_factor, 11 age_factor, 12 watchlist (1/0),
 * 13 multiple_source ('c' category / 'g' global), 14 multiple_peers.
 */
export type RadarRow = [
  number, string, string, string | null, string[], number, number | null, number | null,
  number, number, number, number, number, string, number,
];

/** A protocol whose token already trades: shown for contrast, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  symbol: string | null;
  mcap_usd: number | null;
  tvl_usd: number;
}

/** Everything the dashboard renders. */
export interface RadarData {
  v: string;
  as_of: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  pre_token_size: number;
  global_multiple: number;
  categories: Record<string, { multiple: number; peers: number }>;
  rows: RadarRow[];
  live: LiveRow[];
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

/** A whole day count from listed_at to as_of, clamped at zero; null when the date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all: both token fields null. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Whether a pre-token protocol may take an early (below-the-floor) board seat. */
export function isRankable(p: SnapshotProtocol): boolean {
  return isPreToken(p) && p.category !== 'CEX' && !VERSIONED.test(p.name);
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The market's own multiples: per-category medians of mcap/TVL over tokened protocols, plus the global one. */
export function categoryMultiples(
  snapshot: Snapshot,
  model: ModelConstants = MODEL,
): { global: number; byCategory: Map<string, { multiple: number; peers: number }> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    if (p.category !== null) {
      const list = ratiosByCategory.get(p.category) ?? [];
      list.push(ratio);
      ratiosByCategory.set(p.category, list);
    }
  }
  const global = clamp(median(all), model.multiple_min, model.multiple_max);
  const byCategory = new Map<string, { multiple: number; peers: number }>();
  for (const [category, ratios] of ratiosByCategory) {
    byCategory.set(category, {
      multiple: ratios.length >= model.min_category_peers ? clamp(median(ratios), model.multiple_min, model.multiple_max) : global,
      peers: ratios.length,
    });
  }
  return { global, byCategory };
}

/** The three factors and the implied value one protocol gets under the model. */
export function impliedValue(
  p: SnapshotProtocol,
  asOf: string,
  multiples: { global: number; byCategory: Map<string, { multiple: number; peers: number }> },
  model: ModelConstants = MODEL,
): { implied: number; multiple: number; source: 'category' | 'global'; peers: number; momentum: number; ageFactor: number; age: number | null } {
  const entry = p.category !== null ? multiples.byCategory.get(p.category) : undefined;
  const useCategory = entry !== undefined && entry.peers >= model.min_category_peers;
  const multiple = useCategory ? entry.multiple : multiples.global;
  const change = clamp(p.change_7d ?? 0, model.momentum_floor_pct, model.momentum_cap_pct);
  const age = ageDays(asOf, p.listed_at);
  const ageForModel = age ?? model.unknown_age_days;
  // The factors are rounded to 4 places before they multiply, so the dashboard can recompute a row's
  // implied value from the very numbers it prints and land on the board's figure to the dollar.
  const multipleR = round4(multiple);
  const momentumR = round4(1 + (change / 100) * model.momentum_weight);
  const ageFactorR = round4(1 + model.age_premium * (Math.min(Math.max(ageForModel, 0), model.age_horizon_days) / model.age_horizon_days));
  const implied = Math.max(1, Math.round(p.tvl_usd * multipleR * momentumR * ageFactorR));
  return { implied, multiple: multipleR, source: useCategory ? 'category' : 'global', peers: entry?.peers ?? 0, momentum: momentumR, ageFactor: ageFactorR, age };
}

// ---------------------------------------------------------------- farm plans
//
// The generator below is ported line for line into dashboard/app.js (between its FARM-GEN markers);
// the two must never drift, because the page's detail view prints what this writes into board.json.

/** The gas climate of a chain, in words and in a per-transaction dollar range. */
export function chainClimate(chain: string): { note: string; tx: string } {
  const c = chain.toLowerCase();
  if (c === 'ethereum') return { note: 'Ethereum mainnet gas is the expensive leg', tx: '$4-12' };
  if (c === 'solana') return { note: 'Solana fees are a few cents', tx: 'under $0.10' };
  if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode', 'taiko', 'starknet'].includes(c)) {
    return { note: `${chain} is an Ethereum L2 with cheap gas`, tx: '$0.10-1' };
  }
  if (['bsc', 'polygon', 'avax', 'fantom', 'gnosis', 'celo', 'tron', 'sui', 'aptos', 'near', 'eos', 'sei', 'sonic', 'berachain', 'monad'].includes(c)) {
    return { note: `${chain} fees are low`, tx: '$0.05-0.50' };
  }
  return { note: `${chain} fees are modest`, tx: '$0.20-2' };
}

/** A sane position size for one wallet, from the protocol's own TVL. */
export function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 500;
  if (tvl >= 250_000_000) return 250;
  if (tvl >= 50_000_000) return 150;
  if (tvl >= 10_000_000) return 100;
  return 50;
}

/** How long a position should season, from the protocol's age: younger protocols get a longer window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 60;
  if (age >= 730) return 30;
  if (age >= 365) return 45;
  if (age >= 180) return 60;
  return 90;
}

/** The category family's two actions: the core position and the way to deepen it. */
export function actionsFor(category: string | null): { core: string; deepen: string; venue: string } {
  const c = (category ?? '').toLowerCase();
  const has = (...words: string[]): boolean => words.some((w) => c.includes(w));
  if (has('basis')) return {
    core: 'Deposit {cap} into {name}\'s basis-trade vault on {chain}; the vault runs the hedged position, you hold the shares',
    deepen: 'Split a second {cap2} deposit across {chain2} if {name} runs the same vault there, so activity shows on two chains',
    venue: 'the vault\'s deposit page',
  };
  if (has('lend', 'cdp', 'collateral', 'uncollateralized')) return {
    core: 'Supply {cap} of USDC (or the chain\'s main stable) to {name} on {chain} so the wallet starts earning a supply history',
    deepen: 'Borrow about 30% against the supply and re-supply it once: one careful loop doubles counted volume without leverage risk',
    venue: 'the markets page, under your supplied positions',
  };
  if (has('dex')) return {
    core: 'Provide {cap} of liquidity to {name}\'s busiest stable or blue-chip pool on {chain} and keep the LP position open',
    deepen: 'Route one swap a week through {name} itself rather than an aggregator, so the volume is credited to your wallet directly',
    venue: 'the pool page, under your positions',
  };
  if (has('liquid staking', 'staking', 'restak', 'anchor')) return {
    core: 'Stake {cap} of the chain\'s native asset through {name} on {chain} and hold the liquid receipt token in the same wallet',
    deepen: 'Put the receipt token to work in one {name} partner pool or vault instead of letting it sit idle',
    venue: 'the staking page, under your staked balance',
  };
  if (has('bridge', 'canonical')) return {
    core: 'Bridge {cap} of USDC from Ethereum to {chain} through {name}, then use the bridged funds in one app on the far side',
    deepen: 'Bridge a smaller amount back a week later: round trips in both directions are what bridge activity records show',
    venue: 'the transfer history page',
  };
  if (has('derivative', 'option', 'prediction', 'perpetual')) return {
    core: 'Deposit {cap} of USDC as margin on {name} and open one small, hedged position you are content to hold for days',
    deepen: 'Roll or adjust the position once a week rather than churning trades: steady open interest beats frantic volume',
    venue: 'the portfolio page, under open positions',
  };
  if (has('curator', 'allocator', 'liquidity manager')) return {
    core: 'Deposit {cap} into one of {name}\'s curated vaults on {chain} and keep the vault shares in the farming wallet',
    deepen: 'Add a second, smaller vault from a different curator inside {name} so the wallet shows breadth, not one bet',
    venue: 'the vault page, under your deposits',
  };
  if (has('rwa')) return {
    core: 'Mint {cap} of {name}\'s tokenised real-world asset on {chain} and hold it; minting, not secondary buying, is the counted act',
    deepen: 'Supply the minted asset as collateral or into {name}\'s own liquidity pool if it offers one, and leave it there',
    venue: 'the mint page, under your holdings',
  };
  if (has('insurance')) return {
    core: 'Buy {cap} of cover from {name} on {chain} for a position you actually hold elsewhere, and keep the policy to expiry',
    deepen: 'Underwrite a small slice of cover in {name}\'s capital pool if it is open: both sides of the book are recorded',
    venue: 'the policies page',
  };
  if (has('chain', 'decentralized btc')) return {
    core: 'Bridge {cap} of value onto {chain} and make {name}\'s own app your first stop: one deposit or swap in its native ecosystem',
    deepen: 'Pay for real activity on {chain} weekly (a swap, a name, a mint) so the wallet reads as a resident, not a tourist',
    venue: 'the ecosystem app you used, under its history page',
  };
  if (has('stable', 'algo')) return {
    core: 'Mint or deposit {cap} of the stable asset through {name} on {chain} and hold the balance in the farming wallet',
    deepen: 'Use the stable in one partner integration {name} lists, so the wallet shows both minting and circulation',
    venue: 'the mint or deposit page, under your balance',
  };
  return {
    core: 'Deposit {cap} of USDC into {name} on {chain} and keep the position open and untouched',
    deepen: 'Repeat the same action on {chain2} if {name} runs there too, so the wallet is active on more than one chain',
    venue: 'the app\'s portfolio page',
  };
}

/** Fill a template's slots for one protocol. */
function fill(template: string, p: SnapshotProtocol, chain: string, chain2: string, capital: number): string {
  return template
    .replaceAll('{name}', p.name)
    .replaceAll('{chain2}', chain2)
    .replaceAll('{chain}', chain)
    .replaceAll('{cap2}', `$${Math.max(25, Math.round(capital / 2))}`)
    .replaceAll('{cap}', `$${capital}`);
}

/**
 * A protocol's farm plan: five steps, each an action with a cost and a time, generated from the
 * protocol's own record (category, chains, TVL, age). No step is a slogan: each names where, what,
 * how much and how long.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const chain2 = p.chains.length > 1 ? p.chains[1]! : chain;
  const climate = chainClimate(chain);
  const capital = capitalFor(p.tvl_usd);
  const hold = holdDaysFor(age);
  const acts = actionsFor(p.category);
  const catLabel = p.category ?? 'this category';
  const steps = [
    `Set up one fresh wallet for ${p.name} and fund it on ${chain} with the chain's gas token plus about $${capital + 50} of working capital; ${climate.note}, so budget ${climate.tx} per transaction. Cost: ${climate.tx} for the funding transfer. Time: 10 minutes, once.`,
    `${fill(acts.core, p, chain, chain2, capital)}. Cost: $${capital} of capital plus ${climate.tx} of gas. Time: 15 minutes to set up, then it sits.`,
    `${fill(acts.deepen, p, chain, chain2, capital)}. Cost: about ${climate.tx} of gas on top of the position. Time: 10 minutes, in the first week.`,
    `Make one qualifying action every week (a deposit top-up, a swap, a vote or a claim) so the wallet appears in consecutive weekly snapshots; ${catLabel} programs that later convert activity to points almost always count streaks, not one visit. Cost: about ${climate.tx} a week. Time: 10 minutes a week.`,
    `Hold the position at least ${hold} days, then check ${acts.venue} and the protocol's own announcements before withdrawing; claim only from links inside ${p.name}'s own app, never pay a fee to claim, and keep a dated log of every transaction. Cost: nothing to check. Time: ${hold} days of holding, 5 minutes a week of checking.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 596)}...` : s));
}

// ---------------------------------------------------------------- the board

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const multiples = categoryMultiples(snapshot, model);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, model.early_rows);
  for (const p of early) chosen.set(p.slug, p);

  const watch = new Set(snapshot.watchlist);
  const scored = [...chosen.values()].map((p) => ({ p, v: impliedValue(p, snapshot.as_of, multiples, model) }));
  scored.sort((a, b) => b.v.implied - a.v.implied || b.p.tvl_usd - a.p.tvl_usd || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.v.age,
    watchlist: watch.has(s.p.slug),
    implied_value_usd: s.v.implied,
    model: {
      category_multiple: round4(s.v.multiple),
      multiple_source: s.v.source,
      multiple_peers: s.v.peers,
      momentum_factor: round4(s.v.momentum),
      age_factor: round4(s.v.ageFactor),
    },
    farm_steps: farmSteps(s.p, s.v.age),
  }));
}

/** The already-trading protocols, by market cap: the contrast strip, never ranked. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || (a.slug < b.slug ? -1 : 1))
    .slice(0, LIVE_ROWS)
    .map((p) => ({ slug: p.slug, name: p.name, symbol: p.symbol, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const multiples = categoryMultiples(snapshot, model);
  const categories: Record<string, { multiple: number; peers: number }> = {};
  for (const [cat, entry] of [...multiples.byCategory.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    categories[cat] = { multiple: round4(entry.multiple), peers: entry.peers };
  }
  const rows: RadarRow[] = board.map((r) => [
    r.rank, r.slug, r.name, r.category, r.chains, r.tvl_usd, r.change_7d, r.age_days,
    r.implied_value_usd, r.model.category_multiple, r.model.momentum_factor, r.model.age_factor,
    r.watchlist ? 1 : 0, r.model.multiple_source === 'category' ? 'c' : 'g', r.model.multiple_peers,
  ]);
  const radar: RadarData = {
    v: MODEL_VERSION,
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.watchlist).length,
    pre_token_size: snapshot.protocols.filter(isPreToken).length,
    global_multiple: round4(multiples.global),
    categories,
    rows,
    live: liveRows(snapshot),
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

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 1; i < byRank.length; i++) if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) {
    return 'every row shares one implied value: a board that ranks nothing by value is not a ranking';
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
