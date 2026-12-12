// ── Leaderboard ────────────────────────────────────────────────────────────────

let _lbData          = { players: [], guests: [] };
let _lbSort          = { key: 'avg_rating', dir: 1 }; // 1 = desc, -1 = asc
let _seasons         = [];
let _currentSeasonId = null;   // null = Overall
let _allTitles       = {};     // steamid → [title objects]
let _compareMode     = { type: 'days', value: 1 }; // default: compare to 1 day ago
let _lbView          = 'r2';   // 'r2' = classic HLTV 2.0 table, 'r3' = HLTV 3.0 table
let _lbMinMaps       = (() => { try { return Math.max(0, parseInt(localStorage.getItem('lbMinMaps'), 10) || 0); } catch { return 0; } })();

// ── Season tabs ───────────────────────────────────────────────────────────────

function buildLbUrl(seasonId) {
  const base = seasonId === null ? '/leaderboard' : `/seasons/${seasonId}/leaderboard`;
  const p = new URLSearchParams();
  if (_compareMode.type === 'days' && _compareMode.value > 0) {
    const d = new Date(Date.now() - _compareMode.value * 86400000);
    p.set('compare_before', d.toISOString());
  } else if (_compareMode.type === 'matches' && _compareMode.value > 0) {
    p.set('compare_matches', _compareMode.value);
  }
  const qs = p.toString();
  return qs ? `${base}?${qs}` : base;
}

async function switchSeason(seasonId) {
  let lb;
  try {
    lb = await fetch(buildLbUrl(seasonId)).then(r => r.json());
  } catch (e) {
    return;
  }
  _currentSeasonId = seasonId;
  _lbData = lb;
  const card = document.getElementById('leaderboard-card');
  if (card) card.outerHTML = leaderboardCard(lb);
}

async function setCompareMode(type, value) {
  _compareMode = { type, value };
  await switchSeason(_currentSeasonId);
}

function seasonTabs() {
  if (!_seasons.length) return '';

  const activeSeason    = _seasons.find(s => s.id === _currentSeasonId);
  const showSummaryLink = _currentSeasonId !== null && activeSeason && !activeSeason.is_active;

  const tabs = [
    { id: null, label: 'Overall', active: _currentSeasonId === null, live: false },
    ..._seasons.map(s => ({
      id:     s.id,
      label:  s.name,
      active: _currentSeasonId === s.id,
      live:   !!s.is_active,
    })),
  ];

  const tabsHtml = tabs.map(t =>
    `<button class="season-tab${t.active ? ' active' : ''}${t.live ? ' live' : ''}"
      onclick="switchSeason(${t.id === null ? 'null' : t.id})">${esc(t.label)}</button>`
  ).join('');

  const summaryLink = showSummaryLink
    ? `<span class="season-summary-link" onclick="navigate('season/${_currentSeasonId}')">Podsumowanie →</span>`
    : '';

  return `<div class="season-tabs">${tabsHtml}${summaryLink}</div>`;
}

// ── Title badges ──────────────────────────────────────────────────────────────

function titleEmoji(label) {
  // "👑 Season MVP" → "👑"
  return label.split(' ')[0] || label;
}

// One badge per award type, stacked as "6× 🔪" instead of repeating the emoji
function titleBadges(steamid) {
  const groups = groupTitles(_allTitles[steamid]);
  if (!groups.length) return '';
  return `<span class="title-badges">${groups.map(g =>
    `<span class="title-badge" title="${esc(g.label + (g.count > 1 ? ` ×${g.count}` : '') + (g.seasons.length ? ' — ' + g.seasons.join(', ') : ''))}">${g.count > 1 ? `<span class="title-badge-count">${g.count}×</span>` : ''}${esc(g.emoji)}</span>`
  ).join('')}</span>`;
}

// ── Leaderboard card ──────────────────────────────────────────────────────────

function lbSort(key) {
  if (_lbSort.key === key) {
    _lbSort.dir *= -1;
  } else {
    _lbSort.key = key;
    _lbSort.dir = 1;
  }
  const card = document.getElementById('leaderboard-card');
  if (card) card.outerHTML = leaderboardCard(_lbData);
}

function setLbMinMaps(value) {
  const v = Math.max(0, parseInt(value, 10) || 0);
  if (v === _lbMinMaps) return;
  _lbMinMaps = v;
  try { localStorage.setItem('lbMinMaps', String(v)); } catch { /* per-viewer convenience only */ }
  const card = document.getElementById('leaderboard-card');
  if (card) card.outerHTML = leaderboardCard(_lbData);
}

function setLbView(view) {
  if (_lbView === view) return;
  _lbView = view;
  _lbSort = { key: view === 'r3' ? 'avg_rating3' : 'avg_rating', dir: 1 };
  const card = document.getElementById('leaderboard-card');
  if (card) card.outerHTML = leaderboardCard(_lbData);
}

function leaderboardCard(lb) {
  _lbData = lb;
  const { players = [], guests = [] } = lb;

  const seasonThresholdNote = _currentSeasonId && lb.min_matches
    ? `<span style="font-size:.72rem;font-weight:normal;text-transform:none;letter-spacing:0;color:var(--muted);margin-left:.75rem">min. ${lb.min_matches} mecz${lb.min_matches === 1 ? '' : lb.min_matches < 5 ? 'e' : 'y'} (${lb.total_matches} w sezonie)</span>`
    : '';

  const compareBtns = [
    { label: '1 mecz',  type: 'matches', value: 1 },
    { label: '3 mecze', type: 'matches', value: 3 },
    { label: '7 dni',   type: 'days',    value: 7 },
    { label: '30 dni',  type: 'days',    value: 30 },
    { label: '—',       type: 'none',    value: 0 },
  ].map(o => {
    const active = _compareMode.type === o.type && (_compareMode.value === o.value || o.type === 'none' && _compareMode.type === 'none');
    return `<button onclick="setCompareMode('${o.type}',${o.value})"
      style="padding:2px 9px;border:1px solid ${active ? 'var(--gold)' : 'var(--border)'};background:${active ? 'var(--gold)' : 'transparent'};color:${active ? '#000' : 'var(--text-sub)'};font-family:'Barlow Condensed',sans-serif;font-size:11px;font-weight:700;letter-spacing:.08em;cursor:pointer">${o.label}</button>`;
  }).join('');

  const viewBtn = (view, label) => {
    const active = _lbView === view;
    return `<button onclick="setLbView('${view}')"
      style="padding:2px 9px;border:1px solid ${active ? 'var(--accent)' : 'var(--border)'};background:${active ? 'var(--accent)' : 'transparent'};color:${active ? '#000' : 'var(--text-sub)'};font-family:'Barlow Condensed',sans-serif;font-size:11px;font-weight:700;letter-spacing:.08em;cursor:pointer">${label}</button>`;
  };
  const viewToggle = `<div style="display:flex;align-items:center;gap:6px;font-family:'Barlow Condensed',sans-serif;font-size:11px;color:var(--text-muted);letter-spacing:.06em">
      WIDOK: ${viewBtn('r2', 'HLTV 2.0')}${viewBtn('r3', 'HLTV 3.0')}
      <span style="margin-left:10px">MIN. MAP:</span>
      <input type="number" min="0" step="1" value="${_lbMinMaps || ''}" placeholder="—"
        onchange="setLbMinMaps(this.value)" onkeydown="if(event.key==='Enter')this.blur()"
        title="Pokaż tylko graczy z co najmniej tyloma rozegranymi mapami"
        style="width:3.4rem;padding:1px 4px;border:1px solid ${_lbMinMaps ? 'var(--accent)' : 'var(--border)'};background:transparent;color:var(--text);font-family:var(--mono);font-size:11px">
      ${_lbMinMaps ? `<button onclick="setLbMinMaps(0)" title="Wyczyść filtr"
        style="padding:1px 6px;border:1px solid var(--border);background:transparent;color:var(--text-sub);font-size:11px;cursor:pointer">✕</button>` : ''}
    </div>`;

  const header = `
    <div class="grid-header">
      <div class="section-title">Ranking${seasonThresholdNote}</div>
      ${viewToggle}
      ${_lbView === 'r2' ? `<div style="display:flex;align-items:center;gap:6px;font-family:'Barlow Condensed',sans-serif;font-size:11px;color:var(--text-muted);letter-spacing:.06em">
        PORÓWNAJ DO: ${compareBtns}
      </div>` : ''}
      <div class="rating-legend">
        <span><i class="dot r-elite"></i><span class="legend-name">Legenda</span> <span class="legend-label">&ge;1.70</span></span>
        <span><i class="dot r-very-high"></i><span class="legend-name">Kozak</span> <span class="legend-label">&ge;1.20</span></span>
        <span><i class="dot r-high"></i><span class="legend-name">Niezły</span> <span class="legend-label">&ge;1.05</span></span>
        <span><i class="dot r-mid"></i><span class="legend-name">Przecietniak</span> <span class="legend-label">&ge;0.95</span></span>
        <span><i class="dot r-low"></i><span class="legend-name">Cienias</span> <span class="legend-label">&ge;0.85</span></span>
        <span><i class="dot r-very-low"></i><span class="legend-name">Dramat</span> <span class="legend-label">&lt;0.85</span></span>
        <span><i class="dot r-disaster"></i><span class="legend-name">Chujoza</span> <span class="legend-label">&lt;0.45</span></span>
      </div>
    </div>
  `;
  if (!players.length && !guests.length) {
    return `<div class="card" id="leaderboard-card">
      <div class="card-title">Ranking${seasonThresholdNote}</div>
      ${seasonTabs()}
      <p class="empty-state" style="padding:2rem 16px">Brak danych — wgraj dema.</p>
    </div>`;
  }

  const openPct = p => p.total_opening_attempts
    ? Math.round(p.total_opening_kills / p.total_opening_attempts * 100)
    : null;
  const kdRatio = p => p.total_deaths
    ? (p.total_kills / p.total_deaths).toFixed(2)
    : null;
  const clutchDisplay = p => p.total_clutch_total
    ? `${Math.round(p.total_clutch_won / p.total_clutch_total * 100)}% <span class="stat-sub">(${p.total_clutch_won}/${p.total_clutch_total})</span>`
    : '—';

  const sortVal = {
    avg_rating:          p => p.avg_rating ?? -Infinity,
    avg_rating3:         p => p.avg_rating3 ?? -Infinity,
    avg_swing:           p => p.avg_swing ?? -Infinity,
    avg_eadr:            p => p.avg_eadr ?? -Infinity,
    avg_ekast:           p => p.avg_ekast ?? -Infinity,
    winrate:             p => p.winrate ?? -Infinity,
    matches_r3:          p => p.matches_r3 ?? -Infinity,
    avg_adr:             p => p.avg_adr ?? -Infinity,
    avg_kast:            p => p.avg_kast ?? -Infinity,
    avg_hs_pct:          p => p.avg_hs_pct ?? -Infinity,
    kd:                  p => p.total_deaths ? p.total_kills / p.total_deaths : -Infinity,
    opening_pct:         p => p.total_opening_attempts ? p.total_opening_kills / p.total_opening_attempts : -Infinity,
    clutch:              p => p.total_clutch_total ? p.total_clutch_won / p.total_clutch_total : -Infinity,
    total_flash_enemies: p => p.total_flash_enemies ?? -Infinity,
    total_knife_kills:   p => p.total_knife_kills ?? -Infinity,
    total_zeus_kills:    p => p.total_zeus_kills ?? -Infinity,
    matches_played:      p => p.matches_played ?? -Infinity,
  };

  const sorted = (list) => [...list].sort((a, b) =>
    _lbSort.dir * (sortVal[_lbSort.key](b) - sortVal[_lbSort.key](a))
  );

  const arrow = (key) => {
    if (_lbSort.key !== key) return '';
    return `<span class="lb-sort-arrow">${_lbSort.dir === -1 ? '▼' : '▲'}</span>`;
  };

  const th = (label, key) =>
    `<th class="sortable${_lbSort.key === key ? ' sort-active' : ''}" onclick="lbSort('${key}')">${label}${arrow(key)}</th>`;

  const is3 = _lbView === 'r3';
  const winrateCell = p => p.winrate != null
    ? `${Math.round(p.winrate)}% <span class="stat-sub">(${p.wins}/${p.losses}${p.draws ? '/' + p.draws : ''})</span>`
    : '—';

  const thead3 = `<thead><tr>
    <th></th><th>Gracz</th>
    ${th(`<span title="${R3_TITLE}">Rating 3.0</span>`, 'avg_rating3')}
    ${th('<span title="Średnia zmiana szansy drużyny na wygranie rundy dzięki akcjom gracza (pp/rundę)">Swing</span>', 'avg_swing')}
    ${th('<span title="ADR ważony ekonomią">eADR</span>',   'avg_eadr')}
    ${th('<span title="KAST ważony ekonomią">eKAST</span>', 'avg_ekast')}
    ${th('K/D',      'kd')}
    ${th('Winrate',  'winrate')}
    ${th('<span title="Mapy z Rating 3.0 / wszystkie mapy">Mapy</span>', 'matches_r3')}
  </tr></thead>`;

  const thead = is3 ? thead3 : `<thead><tr>
    <th></th><th>Gracz</th>
    ${th('Rating',   'avg_rating')}
    ${th('ADR',      'avg_adr')}
    ${th('KAST',     'avg_kast')}
    ${th('HS%',      'avg_hs_pct')}
    ${th('K/D',      'kd')}
    ${th('Wejście%', 'opening_pct')}
    ${th('Clutch',   'clutch')}
    ${th('Flashe',   'total_flash_enemies')}
    ${th('<img src="/static/assets/icons/knife.svg" width="14" height="14" alt="knife"/>',       'total_knife_kills')}
    ${th('<img src="/static/assets/icons/taser.svg" width="14" height="14" alt="taser"/>',       'total_zeus_kills')}
    ${th('Winrate',  'winrate')}
    ${th('Mapy',     'matches_played')}
  </tr></thead>`;

  // ── Rank change indicator ────────────────────────────────────────────────────
  const ratingRanked = [...players, ...guests].sort((a, b) => (b.avg_rating ?? -Infinity) - (a.avg_rating ?? -Infinity));
  const currentRank = {};
  ratingRanked.forEach((p, i) => { currentRank[p.steamid] = i + 1; });

  const rankChange = (p) => {
    if (_lbSort.key !== 'avg_rating' || _compareMode.type === 'none') return '';
    const prev = p.prev_rank;
    const curr = currentRank[p.steamid];
    if (prev == null || prev === curr) return '';
    const delta = prev - curr;
    const color = delta > 0 ? 'var(--green)' : 'var(--red)';
    const arrow = delta > 0 ? '▲' : '▼';
    return `<span style="color:${color};font-size:0.65rem;font-weight:700;margin-left:3px">${arrow}${Math.abs(delta)}</span>`;
  };

  const nameCell = p => `<td class="player-name" style="cursor:pointer;color:var(--accent)" onclick="navigate('player/${p.steamid}')">
      ${p.avatar ? `<img class="player-avatar-sm" src="${esc(p.avatar)}" alt="">` : ''}${esc(p.name || p.steamid)}${titleBadges(p.steamid)}
    </td>`;

  const buildRows3 = (list) => sorted(list).map((p, i) => `<tr>
    <td class="rank">#${i + 1}</td>
    ${nameCell(p)}
    <td>${fmtRating(p.avg_rating3)}</td>
    <td>${fmtSwing(p.avg_swing)}</td>
    <td>${p.avg_eadr ?? '—'}</td>
    <td>${p.avg_ekast != null ? p.avg_ekast + '%' : '—'}</td>
    <td class="kd">${kdRatio(p) != null ? `${kdRatio(p)} <span class="stat-sub">(${p.total_kills}/${p.total_deaths})</span>` : '—'}</td>
    <td>${winrateCell(p)}</td>
    <td class="matches-count">${p.matches_r3 ?? 0}<span class="stat-sub">/${p.matches_played}</span></td>
  </tr>`).join('');

  const buildRows2 = (list) => sorted(list).map((p, i) => `<tr>
    <td class="rank">#${i + 1}${rankChange(p)}</td>
    <td class="player-name" style="cursor:pointer;color:var(--accent)" onclick="navigate('player/${p.steamid}')">
      ${p.avatar ? `<img class="player-avatar-sm" src="${esc(p.avatar)}" alt="">` : ''}${esc(p.name || p.steamid)}${titleBadges(p.steamid)}
    </td>
    <td>${fmtRating(p.avg_rating)}</td>
    <td>${p.avg_adr ?? '—'}</td>
    <td>${p.avg_kast != null ? p.avg_kast + '%' : '—'}</td>
    <td>${p.avg_hs_pct != null ? p.avg_hs_pct + '%' : '—'}</td>
    <td class="kd">${kdRatio(p) != null ? `${kdRatio(p)} <span class="stat-sub">(${p.total_kills}/${p.total_deaths})</span>` : '—'}</td>
    <td>${openPct(p) != null ? openPct(p) + '%' : '—'}</td>
    <td>${clutchDisplay(p)}</td>
    <td>${p.total_flash_enemies ?? '—'}</td>
    <td>${p.total_knife_kills || '—'}</td>
    <td>${p.total_zeus_kills  || '—'}</td>
    <td>${winrateCell(p)}</td>
    <td class="matches-count">${p.matches_played}</td>
  </tr>`).join('');

  const buildRows = is3 ? buildRows3 : buildRows2;

  // min. maps filter (view-only; ranks are numbered within the filtered list)
  const passes = p => (p.matches_played ?? 0) >= _lbMinMaps;
  const shownPlayers = players.filter(passes);
  const shownGuests  = guests.filter(passes);
  const hiddenCount  = players.length + guests.length - shownPlayers.length - shownGuests.length;
  const filterNote = _lbMinMaps
    ? `<p class="empty-state" style="padding:.4rem 16px;text-align:left;font-size:.75rem">Filtr: min. ${_lbMinMaps} map — ukryto ${hiddenCount} gracz${hiddenCount === 1 ? 'a' : 'y'}.</p>`
    : '';

  const playersTable = shownPlayers.length ? `
    <div class="table-wrap">
      <table class="lb-table">
        ${thead}
        <tbody>${buildRows(shownPlayers)}</tbody>
      </table>
    </div>` : `<p class="empty-state">${_lbMinMaps ? `Brak graczy z min. ${_lbMinMaps} mapami.` : 'Jeszcze brak stałych graczy.'}</p>`;

  const guestsSection = (!_currentSeasonId && shownGuests.length) ? `
    <div class="card-title" style="margin-top:0;border-top:1px solid var(--border)">Goście <span style="font-size:0.75rem;font-weight:normal;text-transform:none;letter-spacing:0;opacity:0.6">(mniej niż 5 map)</span></div>
    <div class="table-wrap">
      <table class="lb-table">
        ${thead}
        <tbody>${buildRows(shownGuests)}</tbody>
      </table>
    </div>` : '';

  return `<div class="card" id="leaderboard-card">
    <div class="card-title">Ranking${seasonThresholdNote}</div>
    ${seasonTabs()}
    <div class="card-body" style="padding-bottom:0">${header}</div>
    ${filterNote}
    ${playersTable}
    ${guestsSection}
  </div>`;
}
