// Token Launch Radar's dashboard. It reads window.RADAR (data.js, written beside dashboard/ by
// main.ts) and renders the ranked board, its filters, and a detail view per protocol with the
// model's own arithmetic and the protocol's farm plan. No network: every byte shown is in data.js.
//
// data.js row columns: 0 rank, 1 slug, 2 name, 3 category, 4 chains, 5 tvl_usd, 6 change_7d,
// 7 age_days, 8 implied_value_usd, 9 category_multiple, 10 momentum_factor, 11 age_factor,
// 12 watchlist (1/0), 13 multiple_source ('c'/'g'), 14 multiple_peers.
(function () {
  'use strict';

  var DATA = window.RADAR;
  var app = document.getElementById('app');
  if (!DATA || !app) return;

  var R = { RANK: 0, SLUG: 1, NAME: 2, CAT: 3, CHAINS: 4, TVL: 5, CHG: 6, AGE: 7, IMP: 8, MULT: 9, MOM: 10, AGEF: 11, WL: 12, SRC: 13, PEERS: 14 };
  var state = { view: 'board', q: '', category: 'all', minTvl: 0, wlOnly: false, sort: 'rank', dir: 1, selected: null };

  var usd0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd0.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(1) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unreported';
    if (days >= 365) return (days / 365).toFixed(1) + ' yrs';
    return Math.round(days) + ' days';
  }
  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  // FARM-GEN-BEGIN: the farm-plan generator, ported line for line from lib/model.ts. The detail
  // view prints the steps this writes; board.json carries the same strings from the same code.
  function chainClimate(chain) {
    var c = chain.toLowerCase();
    if (c === 'ethereum') return { note: 'Ethereum mainnet gas is the expensive leg', tx: '$4-12' };
    if (c === 'solana') return { note: 'Solana fees are a few cents', tx: 'under $0.10' };
    if (['arbitrum', 'base', 'optimism', 'zksync era', 'linea', 'scroll', 'mantle', 'blast', 'mode', 'taiko', 'starknet'].indexOf(c) >= 0) {
      return { note: chain + ' is an Ethereum L2 with cheap gas', tx: '$0.10-1' };
    }
    if (['bsc', 'polygon', 'avax', 'fantom', 'gnosis', 'celo', 'tron', 'sui', 'aptos', 'near', 'eos', 'sei', 'sonic', 'berachain', 'monad'].indexOf(c) >= 0) {
      return { note: chain + ' fees are low', tx: '$0.05-0.50' };
    }
    return { note: chain + ' fees are modest', tx: '$0.20-2' };
  }
  function capitalFor(tvl) {
    if (tvl >= 1000000000) return 500;
    if (tvl >= 250000000) return 250;
    if (tvl >= 50000000) return 150;
    if (tvl >= 10000000) return 100;
    return 50;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 60;
    if (age >= 730) return 30;
    if (age >= 365) return 45;
    if (age >= 180) return 60;
    return 90;
  }
  function actionsFor(category) {
    var c = (category || '').toLowerCase();
    function has() {
      for (var i = 0; i < arguments.length; i++) if (c.indexOf(arguments[i]) >= 0) return true;
      return false;
    }
    if (has('basis')) return {
      core: 'Deposit {cap} into {name}\'s basis-trade vault on {chain}; the vault runs the hedged position, you hold the shares',
      deepen: 'Split a second {cap2} deposit across {chain2} if {name} runs the same vault there, so activity shows on two chains',
      venue: 'the vault\'s deposit page'
    };
    if (has('lend', 'cdp', 'collateral', 'uncollateralized')) return {
      core: 'Supply {cap} of USDC (or the chain\'s main stable) to {name} on {chain} so the wallet starts earning a supply history',
      deepen: 'Borrow about 30% against the supply and re-supply it once: one careful loop doubles counted volume without leverage risk',
      venue: 'the markets page, under your supplied positions'
    };
    if (has('dex')) return {
      core: 'Provide {cap} of liquidity to {name}\'s busiest stable or blue-chip pool on {chain} and keep the LP position open',
      deepen: 'Route one swap a week through {name} itself rather than an aggregator, so the volume is credited to your wallet directly',
      venue: 'the pool page, under your positions'
    };
    if (has('liquid staking', 'staking', 'restak', 'anchor')) return {
      core: 'Stake {cap} of the chain\'s native asset through {name} on {chain} and hold the liquid receipt token in the same wallet',
      deepen: 'Put the receipt token to work in one {name} partner pool or vault instead of letting it sit idle',
      venue: 'the staking page, under your staked balance'
    };
    if (has('bridge', 'canonical')) return {
      core: 'Bridge {cap} of USDC from Ethereum to {chain} through {name}, then use the bridged funds in one app on the far side',
      deepen: 'Bridge a smaller amount back a week later: round trips in both directions are what bridge activity records show',
      venue: 'the transfer history page'
    };
    if (has('derivative', 'option', 'prediction', 'perpetual')) return {
      core: 'Deposit {cap} of USDC as margin on {name} and open one small, hedged position you are content to hold for days',
      deepen: 'Roll or adjust the position once a week rather than churning trades: steady open interest beats frantic volume',
      venue: 'the portfolio page, under open positions'
    };
    if (has('curator', 'allocator', 'liquidity manager')) return {
      core: 'Deposit {cap} into one of {name}\'s curated vaults on {chain} and keep the vault shares in the farming wallet',
      deepen: 'Add a second, smaller vault from a different curator inside {name} so the wallet shows breadth, not one bet',
      venue: 'the vault page, under your deposits'
    };
    if (has('rwa')) return {
      core: 'Mint {cap} of {name}\'s tokenised real-world asset on {chain} and hold it; minting, not secondary buying, is the counted act',
      deepen: 'Supply the minted asset as collateral or into {name}\'s own liquidity pool if it offers one, and leave it there',
      venue: 'the mint page, under your holdings'
    };
    if (has('insurance')) return {
      core: 'Buy {cap} of cover from {name} on {chain} for a position you actually hold elsewhere, and keep the policy to expiry',
      deepen: 'Underwrite a small slice of cover in {name}\'s capital pool if it is open: both sides of the book are recorded',
      venue: 'the policies page'
    };
    if (has('chain', 'decentralized btc')) return {
      core: 'Bridge {cap} of value onto {chain} and make {name}\'s own app your first stop: one deposit or swap in its native ecosystem',
      deepen: 'Pay for real activity on {chain} weekly (a swap, a name, a mint) so the wallet reads as a resident, not a tourist',
      venue: 'the ecosystem app you used, under its history page'
    };
    if (has('stable', 'algo')) return {
      core: 'Mint or deposit {cap} of the stable asset through {name} on {chain} and hold the balance in the farming wallet',
      deepen: 'Use the stable in one partner integration {name} lists, so the wallet shows both minting and circulation',
      venue: 'the mint or deposit page, under your balance'
    };
    return {
      core: 'Deposit {cap} of USDC into {name} on {chain} and keep the position open and untouched',
      deepen: 'Repeat the same action on {chain2} if {name} runs there too, so the wallet is active on more than one chain',
      venue: 'the app\'s portfolio page'
    };
  }
  function fillStep(template, name, chain, chain2, capital) {
    return template
      .split('{name}').join(name)
      .split('{chain2}').join(chain2)
      .split('{chain}').join(chain)
      .split('{cap2}').join('$' + Math.max(25, Math.round(capital / 2)))
      .split('{cap}').join('$' + capital);
  }
  function farmStepsFor(name, category, chains, tvl, age) {
    var chain = chains.length > 0 ? chains[0] : 'its main chain';
    var chain2 = chains.length > 1 ? chains[1] : chain;
    var climate = chainClimate(chain);
    var capital = capitalFor(tvl);
    var hold = holdDaysFor(age);
    var acts = actionsFor(category);
    var catLabel = category || 'this category';
    var steps = [
      'Set up one fresh wallet for ' + name + ' and fund it on ' + chain + ' with the chain\'s gas token plus about $' + (capital + 50) + ' of working capital; ' + climate.note + ', so budget ' + climate.tx + ' per transaction. Cost: ' + climate.tx + ' for the funding transfer. Time: 10 minutes, once.',
      fillStep(acts.core, name, chain, chain2, capital) + '. Cost: $' + capital + ' of capital plus ' + climate.tx + ' of gas. Time: 15 minutes to set up, then it sits.',
      fillStep(acts.deepen, name, chain, chain2, capital) + '. Cost: about ' + climate.tx + ' of gas on top of the position. Time: 10 minutes, in the first week.',
      'Make one qualifying action every week (a deposit top-up, a swap, a vote or a claim) so the wallet appears in consecutive weekly snapshots; ' + catLabel + ' programs that later convert activity to points almost always count streaks, not one visit. Cost: about ' + climate.tx + ' a week. Time: 10 minutes a week.',
      'Hold the position at least ' + hold + ' days, then check ' + acts.venue + ' and the protocol\'s own announcements before withdrawing; claim only from links inside ' + name + '\'s own app, never pay a fee to claim, and keep a dated log of every transaction. Cost: nothing to check. Time: ' + hold + ' days of holding, 5 minutes a week of checking.'
    ];
    return steps.map(function (s) { return s.length > 600 ? s.slice(0, 596) + '...' : s; });
  }
  // FARM-GEN-END

  function categories() {
    var seen = {};
    DATA.rows.forEach(function (r) { if (r[R.CAT]) seen[r[R.CAT]] = true; });
    return Object.keys(seen).sort();
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = DATA.rows.filter(function (r) {
      if (state.wlOnly && r[R.WL] !== 1) return false;
      if (state.category !== 'all' && r[R.CAT] !== state.category) return false;
      if (r[R.TVL] < state.minTvl) return false;
      if (q && r[R.NAME].toLowerCase().indexOf(q) < 0 && r[R.SLUG].indexOf(q) < 0) return false;
      return true;
    });
    var key = { rank: R.RANK, implied: R.IMP, tvl: R.TVL, chg: R.CHG, age: R.AGE }[state.sort];
    rows.sort(function (a, b) {
      var av = a[key], bv = b[key];
      if (av === null || av === undefined) av = -Infinity;
      if (bv === null || bv === undefined) bv = -Infinity;
      return (av - bv) * state.dir || a[R.RANK] - b[R.RANK];
    });
    return rows;
  }

  function ringsMark() {
    return el('div', { 'class': 'rings', 'aria-hidden': 'true' },
      el('span', { 'class': 'ring r1' }), el('span', { 'class': 'ring r2' }), el('span', { 'class': 'ring r3' }), el('span', { 'class': 'blip' }));
  }

  function masthead() {
    var head = el('header', { 'class': 'masthead' });
    var brand = el('div', { 'class': 'brand' }, ringsMark(), el('div', null,
      el('h1', null, 'TOKEN LAUNCH ', el('span', { 'class': 'thin', text: 'RADAR' })),
      el('p', { 'class': 'tagline', text: 'Protocols that record no token yet, ranked by what a token would be worth if the record stayed as it is — and how to farm each one.' })));
    var stamp = el('div', { 'class': 'stamp' },
      el('div', null, 'SNAPSHOT ', el('b', { text: DATA.as_of })),
      el('div', null, 'BOARD ', el('b', { text: DATA.board_size + ' pre-token protocols' })),
      el('div', null, 'WATCHLIST ', el('b', { text: DATA.watchlist_size + ' covered' })));
    head.appendChild(brand); head.appendChild(stamp);
    return head;
  }

  function modelStrip() {
    var strip = el('section', { 'class': 'model-strip' });
    var f = el('div', { 'class': 'formula' },
      'implied = TVL ', el('span', { 'class': 'op', text: '×' }), ' ', el('span', { 'class': 'factor', text: 'category multiple' }),
      ' ', el('span', { 'class': 'op', text: '×' }), ' ', el('span', { 'class': 'factor', text: 'momentum' }),
      ' ', el('span', { 'class': 'op', text: '×' }), ' ', el('span', { 'class': 'factor', text: 'track record' }));
    var note = el('div', { 'class': 'model-note' },
      'The multiple is the ', el('b', { text: 'median market-cap / TVL' }),
      ' of the snapshot\'s own tokened protocols in the same category (global median ' + DATA.global_multiple.toFixed(2) +
      '× where a category has fewer than 4 tokened peers). Momentum reads the 7-day TVL change, clamped; track record adds up to +30% at five years tokenless. No name is priced by hand.');
    strip.appendChild(f); strip.appendChild(note);
    return strip;
  }

  function controls(rows) {
    var bar = el('section', { 'class': 'controls' });
    var search = el('input', { type: 'search', placeholder: 'Search name or slug…', value: state.q, 'aria-label': 'Search protocols' });
    search.addEventListener('input', function () { state.q = search.value; render(); restoreFocus(search); });
    var catSel = el('select', { 'aria-label': 'Category filter' });
    catSel.appendChild(el('option', { value: 'all', text: 'All categories' }));
    categories().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: c })); });
    catSel.value = state.category;
    catSel.addEventListener('change', function () { state.category = catSel.value; render(); });
    var tvlSel = el('select', { 'aria-label': 'Minimum TVL' });
    [['0', 'Any TVL'], ['10000000', 'TVL ≥ $10M'], ['50000000', 'TVL ≥ $50M'], ['250000000', 'TVL ≥ $250M']].forEach(function (pair) {
      tvlSel.appendChild(el('option', { value: pair[0], text: pair[1] }));
    });
    tvlSel.value = String(state.minTvl);
    tvlSel.addEventListener('change', function () { state.minTvl = Number(tvlSel.value); render(); });
    var wlBox = el('input', { type: 'checkbox' });
    wlBox.checked = state.wlOnly;
    wlBox.addEventListener('change', function () { state.wlOnly = wlBox.checked; render(); });
    var wlLabel = el('label', { 'class': 'check' }, wlBox, 'Watchlist only');
    var count = el('div', { 'class': 'count' }, 'showing ', el('b', { text: String(rows.length) }), ' of ' + DATA.board_size);
    bar.appendChild(el('label', { text: 'Find' })); bar.appendChild(search);
    bar.appendChild(el('label', { text: 'Category' })); bar.appendChild(catSel);
    bar.appendChild(el('label', { text: 'Size' })); bar.appendChild(tvlSel);
    bar.appendChild(wlLabel); bar.appendChild(count);
    return bar;
  }
  function restoreFocus(node) {
    var fresh = app.querySelector('input[type="search"]');
    if (fresh) { fresh.focus(); fresh.setSelectionRange(fresh.value.length, fresh.value.length); }
  }

  function sortHead(label, key, alignLeft) {
    var th = el('th', { text: label });
    if (alignLeft) th.style.textAlign = 'left';
    if (state.sort === key) th.className = 'sorted';
    th.addEventListener('click', function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = key === 'rank' ? 1 : -1; }
      render();
    });
    return th;
  }

  function boardView() {
    var rows = filtered();
    var frag = document.createDocumentFragment();
    frag.appendChild(masthead());
    frag.appendChild(modelStrip());
    frag.appendChild(controls(rows));
    var wrap = el('section', { 'class': 'board-wrap' });
    if (rows.length === 0) {
      wrap.appendChild(el('div', { 'class': 'empty', text: 'No protocol on the board matches that filter. Loosen the search, the category or the TVL floor.' }));
    } else {
      var table = el('table');
      var thead = el('thead');
      var htr = el('tr');
      htr.appendChild(sortHead('#', 'rank', true));
      htr.appendChild(el('th', { text: 'Protocol' }));
      htr.appendChild(el('th', { text: 'Category' }));
      htr.appendChild(el('th', { text: 'Chains' }));
      htr.appendChild(sortHead('TVL', 'tvl'));
      htr.appendChild(sortHead('7d', 'chg'));
      htr.appendChild(sortHead('Age', 'age'));
      htr.appendChild(sortHead('Implied value', 'implied'));
      htr.appendChild(el('th', { text: 'Impl / TVL' }));
      thead.appendChild(htr);
      table.appendChild(thead);
      var tbody = el('tbody');
      rows.forEach(function (r) {
        var tr = el('tr', { 'data-slug': r[R.SLUG] });
        if (state.selected === r[R.SLUG]) tr.className = 'sel';
        tr.appendChild(el('td', { 'class': 'rank', text: String(r[R.RANK]) }));
        var proto = el('td', { 'class': 'proto' },
          el('span', { 'class': 'pname', text: r[R.NAME] }),
          r[R.WL] === 1 ? el('span', { 'class': 'wl', text: 'WATCH' }) : null,
          el('div', { 'class': 'pslug', text: r[R.SLUG] }));
        tr.appendChild(proto);
        tr.appendChild(el('td', { 'class': 'cat', text: r[R.CAT] || '—' }));
        var chains = r[R.CHAINS];
        tr.appendChild(el('td', { 'class': 'chains', text: chains.length <= 2 ? chains.join(', ') : chains.slice(0, 2).join(', ') + ' +' + (chains.length - 2) }));
        tr.appendChild(el('td', { 'class': 'num', text: fmtUsd(r[R.TVL]) }));
        var chg = el('td', { 'class': 'num', text: fmtPct(r[R.CHG]) });
        chg.classList.add(r[R.CHG] === null ? 'flat' : r[R.CHG] > 0 ? 'pos' : r[R.CHG] < 0 ? 'neg' : 'flat');
        tr.appendChild(chg);
        tr.appendChild(el('td', { 'class': 'num', text: fmtAge(r[R.AGE]) }));
        tr.appendChild(el('td', { 'class': 'implied', text: fmtUsd(r[R.IMP]) }));
        tr.appendChild(el('td', { 'class': 'num', text: (r[R.IMP] / r[R.TVL]).toFixed(2) + '×' }));
        tr.addEventListener('click', function () { state.selected = r[R.SLUG]; state.view = 'detail'; render(); window.scrollTo(0, 0); });
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      wrap.appendChild(table);
    }
    frag.appendChild(wrap);
    frag.appendChild(liveStrip());
    frag.appendChild(foot());
    return frag;
  }

  function liveStrip() {
    var sec = el('section', { 'class': 'live' });
    sec.appendChild(el('h2', { text: 'Already trading — not ranked' }));
    sec.appendChild(el('p', { text: 'These protocols already have a token, so the market prices them and the radar leaves them off the board. They are shown because their market-cap / TVL ratios are the raw material of the model\'s category multiples.' }));
    var chips = el('div', { 'class': 'chips' });
    DATA.live.forEach(function (l) {
      chips.appendChild(el('span', { 'class': 'chip' },
        el('b', { text: l.name }), ' ', el('span', { 'class': 'sym', text: l.symbol || '' }), ' ', fmtUsd(l.mcap_usd)));
    });
    sec.appendChild(chips);
    return sec;
  }

  function foot() {
    return el('p', { 'class': 'foot' },
      el('b', { text: 'How to read this board. ' }),
      'An implied value is this model\'s claim about what a launch would be worth if the protocol\'s record stayed as it is; it is not a prediction that a token will be issued, or when. Protocols are described as recording no token, because a data feed can miss one. Farm plans are activity guides, not financial advice: positions can lose value, and points programs are never guaranteed.');
  }

  function detailView(row) {
    var frag = document.createDocumentFragment();
    frag.appendChild(masthead());
    var back = el('button', { 'class': 'back', text: '← Back to the board' });
    back.addEventListener('click', function () { state.view = 'board'; render(); });
    var headWrap = el('div', { style: 'margin-top:16px' }, back);
    frag.appendChild(headWrap);
    var head = el('div', { 'class': 'detail-head' });
    var title = el('div', null,
      el('h2', null, row[R.NAME], row[R.WL] === 1 ? el('span', { 'class': 'wl', text: 'WATCHLIST' }) : null),
      el('div', { 'class': 'detail-sub' },
        el('span', { 'class': 'mono', text: row[R.SLUG] }), ' · ', row[R.CAT] || 'Uncategorised', ' · ',
        row[R.CHAINS].join(', ') || 'no chains recorded', ' · records no token'));
    var badge = el('div', { 'class': 'rank-badge' },
      el('div', { 'class': 'big', text: '#' + row[R.RANK] }),
      el('div', { 'class': 'cap', text: 'of ' + DATA.board_size + ' pre-token' }));
    head.appendChild(title); head.appendChild(badge);
    frag.appendChild(head);

    var grid = el('div', { 'class': 'stat-grid' });
    [
      ['TVL', fmtUsd(row[R.TVL]), false],
      ['Implied value', fmtUsd(row[R.IMP]), false],
      ['Implied / TVL', (row[R.IMP] / row[R.TVL]).toFixed(2) + '×', false],
      ['TVL change, 7d', fmtPct(row[R.CHG]), false],
      ['Track record', fmtAge(row[R.AGE]), false],
      ['Chains', row[R.CHAINS].join(', ') || '—', true],
    ].forEach(function (s) {
      grid.appendChild(el('div', { 'class': 'stat' }, el('div', { 'class': 'k', text: s[0] }), el('div', { 'class': s[2] ? 'v small' : 'v', text: s[1] })));
    });
    frag.appendChild(grid);

    var panel = el('section', { 'class': 'panel' });
    panel.appendChild(el('h3', { text: 'How the model prices ' + row[R.NAME] }));
    var srcNote = row[R.SRC] === 'c'
      ? 'the median of ' + row[R.PEERS] + ' tokened ' + (row[R.CAT] || '') + ' protocols in this snapshot'
      : 'the global median — this category has fewer than 4 tokened peers in the snapshot';
    panel.appendChild(el('p', { 'class': 'lede', text: 'Every factor below is the number the page itself carries; multiply them and you land on the board\'s implied value to the dollar.' }));
    var bt = el('table', { 'class': 'breakdown' });
    var rowsB = [
      ['TVL (the protocol\'s own figure)', fmtUsd(row[R.TVL]), 1],
      ['× category multiple — ' + srcNote, row[R.MULT].toFixed(2) + '×', row[R.MULT]],
      ['× momentum — 7-day TVL change of ' + fmtPct(row[R.CHG]) + ', clamped and halved', row[R.MOM].toFixed(2) + '×', row[R.MOM]],
      ['× track record — ' + fmtAge(row[R.AGE]) + ' with no token, up to +30% at five years', row[R.AGEF].toFixed(2) + '×', row[R.AGEF]],
    ];
    rowsB.forEach(function (rb) {
      var tr = el('tr', null, el('td', { text: rb[0] }), el('td', { 'class': 'f', text: rb[1] }));
      bt.appendChild(tr);
      if (rb[2] !== 1) {
        var barTr = el('tr', null, el('td', { colspan: '2' }, el('div', { 'class': 'bar' }, el('i', null))));
        barTr.querySelector('i').style.width = Math.min(100, Math.max(4, (rb[2] / 2.5) * 100)) + '%';
        bt.appendChild(barTr);
      }
    });
    var tot = el('tr', { 'class': 'total' }, el('td', { text: 'Implied value' }), el('td', { 'class': 'f', text: fmtUsd(row[R.IMP]) }));
    bt.appendChild(tot);
    panel.appendChild(bt);
    frag.appendChild(panel);

    var plan = el('section', { 'class': 'panel' });
    plan.appendChild(el('h3', { text: 'Farm plan' }));
    plan.appendChild(el('p', { 'class': 'lede', text: 'Generated from ' + row[R.NAME] + '\'s category, chains, TVL and age — the same plan board.json carries for this row. Costs are per wallet, in dollars, at the snapshot date.' }));
    var ol = el('ol', { 'class': 'steps' });
    farmStepsFor(row[R.NAME], row[R.CAT], row[R.CHAINS], row[R.TVL], row[R.AGE]).forEach(function (s) {
      ol.appendChild(el('li', { text: s }));
    });
    plan.appendChild(ol);
    frag.appendChild(plan);
    frag.appendChild(foot());
    return frag;
  }

  function render() {
    app.setAttribute('aria-busy', 'true');
    app.textContent = '';
    if (state.view === 'detail' && state.selected) {
      var row = null;
      DATA.rows.forEach(function (r) { if (r[R.SLUG] === state.selected) row = r; });
      app.appendChild(row ? detailView(row) : boardView());
    } else {
      app.appendChild(boardView());
    }
    app.setAttribute('aria-busy', 'false');
  }

  render();
})();
