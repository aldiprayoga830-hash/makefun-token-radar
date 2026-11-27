// Launch Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts from the
// same board board.json carries) and renders the ranked board, its filters, the model's own
// evidence and a detail view per protocol. No network: every byte it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('app');
  var state = { q: '', category: 'all', chain: 'all', wl: false, minTvl: 0, sort: 'rank', dir: 1, detail: null };

  var usd0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return '$' + usd0.format(n);
  }
  function fmtFull(n) { return '$' + usd0.format(n); }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtMult(n) { return n.toFixed(2) + 'x'; }
  function fmtFactor(n) { return 'x' + n.toFixed(4).replace(/0+$/, '').replace(/\.$/, '.0'); }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365.25).toFixed(1) + 'y';
    if (days >= 30) return Math.round(days / 30.4) + 'mo';
    return days + 'd';
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== false) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  /* ------------------------------------------------ state in the hash */

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('cat')) state.category = params.get('cat');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('wl') === '1') state.wl = true;
    if (params.get('min')) state.minTvl = Number(params.get('min')) || 0;
    if (params.get('sort')) state.sort = params.get('sort');
    if (params.get('dir')) state.dir = Number(params.get('dir')) < 0 ? -1 : 1;
    if (params.get('p')) state.detail = params.get('p');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('cat', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.wl) params.set('wl', '1');
    if (state.minTvl) params.set('min', String(state.minTvl));
    if (state.sort !== 'rank') params.set('sort', state.sort);
    if (state.dir !== 1) params.set('dir', String(state.dir));
    if (state.detail) params.set('p', state.detail);
    var next = params.toString();
    window.history.replaceState(null, '', next ? '#' + next : window.location.pathname + window.location.search);
  }

  /* ------------------------------------------------ filtering and sorting */

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.wl && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || '') !== state.category) return false;
      if (state.chain !== 'all' && r.chains.indexOf(state.chain) < 0) return false;
      if (state.minTvl && r.tvl_usd < state.minTvl) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category || '', r.chains.join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }

  function sortValue(r, key) {
    switch (key) {
      case 'name': return r.name.toLowerCase();
      case 'category': return (r.category || '').toLowerCase();
      case 'chains': return r.chains.length;
      case 'tvl': return r.tvl_usd;
      case 'change': return r.change_7d === null ? -Infinity : r.change_7d;
      case 'implied': return r.implied_value_usd;
      case 'multiple': return r.implied_multiple;
      default: return r.rank;
    }
  }
  function sorted(list) {
    var key = state.sort;
    var dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av = sortValue(a, key);
      var bv = sortValue(b, key);
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.rank - b.rank;
    });
  }

  /* ------------------------------------------------ shared chrome */

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' },
        el('span', { class: 'scope', 'aria-hidden': 'true' }),
        el('span', { class: 'brand-name' }, 'Launch ', el('em', { text: 'Radar' }))
      ),
      el('div', { class: 'top-meta' },
        el('span', null, 'Snapshot ', el('b', { text: DATA.as_of })),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', null, 'Model ', el('b', { text: DATA.model_version }))
      )
    );
  }

  function footer() {
    return el('footer', null,
      el('p', { text: 'Implied value is a model built only from the snapshot\u2019s own figures: what trading peers fetch per dollar of TVL, adjusted for momentum, maturity and breadth. It is not a prediction that a token will launch, or that it would trade at that price. Farm plans are starting points, not advice; every position here can lose money.' })
    );
  }

  /* ------------------------------------------------ the board */

  var tableBox = null;
  var countBox = null;

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', null, 'Every pre-token protocol, ', el('span', { class: 'hl', text: 'priced by the peers that already trade' })),
        el('p', null,
          'The snapshot\u2019s ', el('b', { text: String(DATA.peer_protocols) }), ' trading protocols state what the market pays per dollar of TVL in each category. Launch Radar applies that median multiple to the ',
          el('b', { text: String(DATA.candidate_count) }), ' protocols with no token yet, then adjusts for momentum, maturity and breadth. The ',
          el('b', { text: String(DATA.watchlist_size) }), ' watchlist protocols above the ', el('b', { text: fmtUsd(DATA.floor_usd) }), ' floor are all here, and so are ',
          el('b', { text: String(DATA.below_floor_size) }), ' candidates below it.'
        )
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Protocols scanned' }), el('b', { text: String(DATA.protocol_count) })),
        el('div', { class: 'fact' }, el('span', { text: 'Trading peers (reference)' }), el('b', { text: String(DATA.peer_protocols) })),
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', null, String(DATA.watchlist_size), el('span', { class: 'unit', text: ' / ' + DATA.watchlist_size }))),
        el('div', { class: 'fact' }, el('span', { text: 'Global peer median' }), el('b', { text: fmtMult(DATA.global_multiple) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || ''; }))).sort();
    var chainSet = new Set();
    DATA.rows.forEach(function (r) { r.chains.forEach(function (c) { chainSet.add(c); }); });
    var chains = Array.from(chainSet).sort();

    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); updateResults(); });

    var catSelect = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) {
        return el('option', { value: c, text: c === '' ? '(no category)' : c, selected: c === state.category ? 'selected' : null });
      })
    );
    catSelect.addEventListener('change', function () { state.category = catSelect.value; writeHash(); updateResults(); });

    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); updateResults(); });

    var minSelect = el('select', { id: 'mintvl', 'aria-label': 'Minimum TVL' },
      [['0', 'Any TVL'], ['10000000', '$10M and up'], ['25000000', '$25M and up'], ['50000000', '$50M and up (the floor)'], ['100000000', '$100M and up'], ['250000000', '$250M and up'], ['1000000000', '$1B and up']]
        .map(function (pair) { return el('option', { value: pair[0], text: pair[1], selected: Number(pair[0]) === state.minTvl ? 'selected' : null }); })
    );
    minSelect.addEventListener('change', function () { state.minTvl = Number(minSelect.value) || 0; writeHash(); updateResults(); });

    var wlBox = el('input', { type: 'checkbox', id: 'wl', checked: state.wl ? 'checked' : null });
    wlBox.addEventListener('change', function () { state.wl = wlBox.checked; writeHash(); updateResults(); });

    countBox = el('span', { class: 'count', text: '' });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), catSelect),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('label', { for: 'mintvl', text: 'Minimum TVL' }), minSelect),
      el('label', { class: 'field check' }, wlBox, 'Watchlist only'),
      countBox
    );
  }

  function sortHeader(key, label, numeric) {
    var active = state.sort === key;
    var btn = el('button', { type: 'button', onclick: function () {
      if (state.sort === key) state.dir = -state.dir;
      else { state.sort = key; state.dir = (key === 'name' || key === 'category' || key === 'rank') ? 1 : -1; }
      writeHash();
      updateResults();
    } }, label, active ? el('span', { class: 'dir', text: state.dir > 0 ? ' \u25B2' : ' \u25BC' }) : null);
    return el('th', { scope: 'col', class: numeric ? 'num' : null }, btn);
  }

  function boardTable(list) {
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Loosen the search, the minimum TVL or a filter to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () {
          state.q = ''; state.category = 'all'; state.chain = 'all'; state.wl = false; state.minTvl = 0; writeHash(); render();
        } })
      ));
    }
    var max = list.reduce(function (m, r) { return Math.max(m, r.implied_value_usd); }, 1);
    var tbody = el('tbody');
    list.forEach(function (r) {
      var changeClass = r.change_7d === null ? 'flat' : r.change_7d > 0 ? 'pos' : r.change_7d < 0 ? 'neg' : 'flat';
      var chainText = r.chains.length === 0 ? 'no chain recorded' : r.chains.slice(0, 2).join(', ') + (r.chains.length > 2 ? ' +' + (r.chains.length - 2) : '');
      var tr = el('tr', {
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'rank', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          r.watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null,
          el('span', { class: 'sub', text: chainText })
        )),
        el('td', { text: r.category || '(none)' }),
        el('td', { class: 'num', text: String(r.chains.length) }),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + changeClass, text: fmtPct(r.change_7d) }),
        el('td', { class: 'num' }, el('div', { class: 'implied' },
          el('span', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', { class: 'num', text: fmtMult(r.implied_multiple) })
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { text: 'Pre-token protocols ranked by implied launch value. Select a row for its model breakdown and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('rank', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('category', 'Category'),
            sortHeader('chains', 'Chains', true),
            sortHeader('tvl', 'TVL', true),
            sortHeader('change', '7d', true),
            sortHeader('implied', 'Implied value', true),
            sortHeader('multiple', 'Mult', true)
          )),
          tbody
        )
      )
    );
  }

  function updateResults() {
    if (!tableBox) return;
    var list = sorted(filtered());
    tableBox.textContent = '';
    tableBox.appendChild(boardTable(list));
    if (countBox) countBox.textContent = list.length + ' of ' + DATA.board_size + ' rows';
  }

  /* ------------------------------------------------ methodology */

  function methodPanel() {
    var kids = [
      el('h2', { text: 'How the radar prices a launch' }),
      el('p', null,
        'A protocol earns a place on this board by recording ', el('b', { text: 'no token' }), ' (no CoinGecko id, no symbol) and by not being a wrapped, staked or bridged product of a token that already trades: the excluded categories, a whole word ',
        el('b', { text: 'wrapped, staked or staking' }), ' in the name, a version marker at the end of the name, or an exchange\u2019s name at its start. The rule draws ',
        el('b', { text: String(DATA.candidate_count) + ' candidates' }), ' from ', el('b', { text: String(DATA.protocol_count) }), ' protocols, the snapshot\u2019s ',
        el('b', { text: String(DATA.watchlist_size) + ' watchlist slugs' }), ' among them, and the board carries the set whole: no TVL cut was needed, so the ',
        el('b', { text: fmtUsd(DATA.floor_usd) }), ' floor is the watchlist\u2019s line, not the board\u2019s.'
      ),
      el('div', { class: 'formula', text: 'implied value = TVL x category multiple x momentum x maturity x breadth' }),
      el('ul', null,
        el('li', null, el('b', { text: 'Category multiple. ' }), 'The median market-cap-to-TVL ratio of the category\u2019s own trading peers, each ratio clamped to 0.01\u201310 first. A category needs at least ', el('b', { text: String(DATA.min_peers) + ' peers' }), ' before its median is trusted; the rest are priced on the global median of ', el('b', { text: fmtMult(DATA.global_multiple) }), ' across all ', el('b', { text: String(DATA.peer_protocols) }), ' peers.'),
        el('li', null, el('b', { text: 'Momentum. ' }), 'The seven-day TVL change, clamped to \u00B130%: a full +30% lifts value by a fifth (x1.20), a full -30% cuts it to x0.85. No recorded change is neutral.'),
        el('li', null, el('b', { text: 'Maturity. ' }), 'Four per cent per year since the protocol was first tracked, capped at five years: a long pre-token life is evidence the product is real. No date on record reads as one year.'),
        el('li', null, el('b', { text: 'Breadth. ' }), 'Two per cent per chain beyond the first, capped at eight chains: a protocol that runs everywhere has more users to launch to.')
      ),
      el('p', null,
        'The ', el('b', { text: 'reference peers below are not ranked' }), ': they already trade, so their market caps are facts the model borrows, not values it claims. Every row on the board above records no token, and no figure leaves the snapshot: no name is scored by hand and no outside price is fetched.'
      )
    ];
    var tbody = el('tbody');
    DATA.peers.forEach(function (p) {
      tbody.appendChild(el('tr', null,
        el('td', { text: p.category === '' ? '(no category)' : p.category }),
        el('td', { class: 'num', text: String(p.peers) }),
        el('td', { class: 'num', text: fmtMult(p.multiple) }),
        el('td', { class: p.used ? 'used' : 'unused', text: p.used ? 'prices its category' : 'under ' + DATA.min_peers + ' peers: global median applies' })
      ));
    });
    tbody.appendChild(el('tr', null,
      el('td', null, el('b', { text: 'All categories' })),
      el('td', { class: 'num', text: String(DATA.peer_protocols) }),
      el('td', { class: 'num', text: fmtMult(DATA.global_multiple) }),
      el('td', { class: 'used', text: 'the fallback multiple' })
    ));
    kids.push(el('div', { class: 'peer-wrap' },
      el('table', null,
        el('caption', { text: 'The peer evidence: what the market pays per dollar of TVL, by category, from this snapshot alone.' }),
        el('thead', null, el('tr', null,
          el('th', { scope: 'col', text: 'Category' }),
          el('th', { scope: 'col', class: 'num', text: 'Trading peers' }),
          el('th', { scope: 'col', class: 'num', text: 'Median mcap / TVL' }),
          el('th', { scope: 'col', text: 'Used for' })
        )),
        tbody
      )
    ));
    return el('section', { class: 'panel method' }, kids);
  }

  /* ------------------------------------------------ detail view */

  function splitStep(s) {
    var at = s.indexOf(' Cost: ');
    if (at < 0) return { action: s, cost: '' };
    return { action: s.slice(0, at), cost: s.slice(at + 1) };
  }

  function openDetail(slug) {
    state.detail = slug;
    writeHash();
    render();
    window.scrollTo(0, 0);
  }

  function closeDetail() {
    state.detail = null;
    writeHash();
    render();
  }

  function detailView(row) {
    var m = row.model;
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(el('div', { class: 'backrow' },
      el('button', { class: 'button', type: 'button', onclick: closeDetail, text: '\u2190 Back to the board' })
    ));
    shell.appendChild(el('div', { class: 'detail-head' },
      el('span', { class: 'kicker', text: 'RANK #' + row.rank + ' OF ' + DATA.board_size + ' \u00B7 PRE-TOKEN' }),
      row.watchlist ? el('span', { class: 'badge', text: 'WATCHLIST' }) : null,
      el('h1', { text: row.name }),
      el('p', { text: (row.category || 'No category recorded') + ' \u00B7 ' + (row.chains.length ? row.chains.join(', ') : 'no chain recorded') })
    ));

    var peerRow = DATA.peers.filter(function (p) { return p.category === (row.category || ''); })[0];
    var basisWhy = m.peer_basis === 'category'
      ? 'Median of ' + m.peer_count + ' trading ' + (row.category || '') + ' peers in this snapshot'
      : peerRow
        ? 'Only ' + peerRow.peers + ' trading peer' + (peerRow.peers === 1 ? '' : 's') + ' in this category, under the ' + DATA.min_peers + '-peer minimum: the global median of ' + m.peer_count + ' peers applies'
        : 'No trading peers in this category: the global median of ' + m.peer_count + ' peers applies';
    var momentumWhy = row.change_7d === null
      ? 'No seven-day change on record: neutral'
      : 'Seven-day TVL change ' + fmtPct(row.change_7d) + ', clamped to \u00B130%';
    var maturityWhy = row.listed_at === null
      ? 'No listing date on record: read as one year'
      : 'First tracked ' + row.listed_at + ' \u2014 ' + fmtAge(row.age_days) + ' with no token (premium capped at five years)';
    var breadthWhy = 'Runs on ' + row.chains.length + (row.chains.length === 1 ? ' chain' : ' chains') + ' (bonus capped at eight)';

    function brow(label, value, why) {
      return el('tr', null,
        el('td', null, label, why ? el('span', { class: 'why', text: why }) : null),
        el('td', { class: 'num', text: value })
      );
    }
    var breakdown = el('table', { class: 'breakdown' },
      el('tbody', null,
        brow('TVL', fmtFull(row.tvl_usd), 'Total value locked, from the snapshot'),
        brow('Category multiple', fmtMult(m.category_multiple), basisWhy),
        brow('Momentum', fmtFactor(m.momentum_factor), momentumWhy),
        brow('Maturity', fmtFactor(m.maturity_factor), maturityWhy),
        brow('Breadth', fmtFactor(m.breadth_factor), breadthWhy),
        el('tr', { class: 'total' }, el('td', { text: 'Implied launch value' }), el('td', { class: 'num', text: fmtFull(row.implied_value_usd) }))
      )
    );

    var stats = el('div', { class: 'stats' },
      el('div', { class: 'stat' }, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
      el('div', { class: 'stat' }, el('span', { text: '7d change' }), el('b', { text: fmtPct(row.change_7d) })),
      el('div', { class: 'stat' }, el('span', { text: 'Implied value' }), el('b', { text: fmtUsd(row.implied_value_usd) })),
      el('div', { class: 'stat' }, el('span', { text: 'Implied multiple' }), el('b', { text: fmtMult(row.implied_multiple) })),
      el('div', { class: 'stat' }, el('span', { text: 'First tracked' }), el('b', { text: row.listed_at || 'unknown' })),
      el('div', { class: 'stat' }, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) }))
    );

    var steps = el('ol', { class: 'steps' }, row.farm_steps.map(function (s) {
      var parts = splitStep(s);
      return el('li', null,
        el('span', { class: 'action', text: parts.action }),
        parts.cost ? el('span', { class: 'cost', text: parts.cost }) : null
      );
    }));

    shell.appendChild(el('div', { class: 'detail-grid' },
      el('section', { class: 'panel' },
        el('h2', { text: 'The protocol' }), stats,
        el('h2', { text: 'How the model prices it' }), breakdown,
        el('p', { class: 'note', text: 'TVL times the four factors, rounded to whole dollars. The same function prices every row on the board; nothing about this protocol\u2019s name enters it.' })
      ),
      el('section', { class: 'panel' },
        el('h2', { text: 'Farm plan' }), steps,
        el('p', { class: 'note', text: 'Written from this protocol\u2019s category, chains, TVL and age. Costs are estimates at ordinary network congestion; check the protocol\u2019s own pages before funding anything.' })
      )
    ));
    shell.appendChild(footer());
    return shell;
  }

  /* ------------------------------------------------ render */

  function render() {
    app.textContent = '';
    if (state.detail) {
      var row = DATA.rows.filter(function (r) { return r.slug === state.detail; })[0];
      if (row) {
        app.appendChild(detailView(row));
        app.setAttribute('aria-busy', 'false');
        return;
      }
      state.detail = null;
    }
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    tableBox = el('div', null);
    shell.appendChild(tableBox);
    shell.appendChild(methodPanel());
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    updateResults();
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.detail) closeDetail();
  });
})();
