// ── Player Profile ────────────────────────────────────────────────────────────

async function renderPlayerProfile(steamid) {
  app.innerHTML = '<div class="loading">Ładowanie gracza…</div>';

  let data;
  try {
    const res = await fetch(`/players/${encodeURIComponent(steamid)}`);
    if (!res.ok) { app.innerHTML = `<div class="error">Nie znaleziono gracza.</div>`; return; }
    data = await res.json();
  } catch (e) {
    app.innerHTML = `<div class="error">${e.message}</div>`;
    return;
  }

  // Load titles if not already fetched (e.g. direct URL navigation)
  if (!Object.keys(_allTitles).length) {
    _allTitles = await fetch('/titles').then(r => r.json()).catch(() => ({}));
  }
  const playerTitles = _allTitles[steamid] || [];

  const mapStats = data.map_stats || [];
  const fav  = mapStats[0];
  const worst = mapStats.length > 1 ? mapStats[mapStats.length - 1] : null;
  const kd  = data.total_deaths ? (data.total_kills / data.total_deaths).toFixed(2) : '—';
  const openPct = data.total_opening_attempts
    ? Math.round(data.total_opening_kills / data.total_opening_attempts * 100) + '%'
    : '—';
  const clutchPct = data.total_clutch_total
    ? `${data.total_clutch_won}/${data.total_clutch_total} (${Math.round(data.total_clutch_won / data.total_clutch_total * 100)}%)`
    : '—';
  const avgFlash = data.total_flash_enemies != null
    ? (data.total_flash_enemies / (data.matches_played || 1)).toFixed(1)
    : '—';

  const statCards = [
    ['Rating',          fmtRating(data.avg_rating)],
    [`<span title="${R3_TITLE}">Rating 3.0${data.matches_r3 ? ` <small>(${data.matches_r3} m.)</small>` : ''}</span>`, fmtRating(data.avg_rating3)],
    ['Swing',           fmtSwing(data.avg_swing)],
    ['ADR',             colAdr(data.avg_adr)],
    ['KAST',            colKast(data.avg_kast)],
    ['HS%',             colHs(data.avg_hs_pct)],
    ['K/D',             kd],
    ['Wejście%',        openPct],
    ['Clutch',          clutchPct],
    ['Śr. flashe',      avgFlash + '/mecz'],
    ['<img src="/static/assets/icons/knife.svg" width="14" height="14" alt="knife"/> Nóż',   data.total_knife_kills || 0],
    ['<img src="/static/assets/icons/taser.svg" width="14" height="14" alt="taser"/> Zeus',  data.total_zeus_kills  || 0],
    ['Rozegrane mapy',  data.matches_played ?? 0],
    ['Łączne rundy',    data.total_rounds ?? 0],
  ].map(([lbl, val]) => `<div class="stat"><div class="num">${val}</div><div class="lbl">${lbl}</div></div>`).join('');

  function mapStatCards(m) {
    return `
      <div class="stat"><div class="num">${fmtRating(m.avg_rating)}</div><div class="lbl">Rating</div></div>
      <div class="stat"><div class="num">${colAdr(m.avg_adr)}</div><div class="lbl">ADR</div></div>
      <div class="stat"><div class="num">${colKast(m.avg_kast)}</div><div class="lbl">KAST</div></div>
      <div class="stat"><div class="num">${colHs(m.avg_hs_pct)}</div><div class="lbl">HS%</div></div>
      <div class="stat"><div class="num">${m.matches ?? 0}</div><div class="lbl">Mecze</div></div>`;
  }

  const favSection = fav ? `<div class="card">
    <div class="card-title">Ulubiona mapa</div>
    <div class="card-body" style="display:flex;align-items:center;gap:2rem;flex-wrap:wrap">
      <span style="font-size:1.4rem;font-weight:700;color:var(--accent)">${esc(fav.map_name || '—').replace('de_', '')}</span>
      <div class="stat-row" style="gap:.5rem;margin:0">${mapStatCards(fav)}</div>
    </div>
  </div>` : '';

  const worstSection = worst ? `<div class="card">
    <div class="card-title">Najgorsza mapa</div>
    <div class="card-body" style="display:flex;align-items:center;gap:2rem;flex-wrap:wrap">
      <span style="font-size:1.4rem;font-weight:700;color:var(--red)">${esc(worst.map_name || '—').replace('de_', '')}</span>
      <div class="stat-row" style="gap:.5rem;margin:0">${mapStatCards(worst)}</div>
    </div>
  </div>` : '';

  const mapRows = mapStats.map(m => {
    return `<tr>
      <td>${esc(m.map_name || '—')}</td>
      <td>${m.matches}</td>
      <td>${fmtRating(m.avg_rating)}</td>
      <td>${fmtRating(m.avg_rating3)}</td>
      <td>${colAdr(m.avg_adr)}</td>
      <td>${colKast(m.avg_kast)}</td>
      <td>${colHs(m.avg_hs_pct)}</td>
      <td>${colKd(m.total_kills, m.total_deaths)}</td>
      <td>${m.total_flash_enemies ?? '—'}</td>
    </tr>`;
  }).join('');

  const matchRows = (data.matches || []).slice().reverse().map(m => {
    const mk  = typeof m.multi_kills === 'string' ? JSON.parse(m.multi_kills || '{}') : (m.multi_kills || {});
    const ctR = m.ct_rounds > 0 ? `<span class="${rClass(m.ct_rating)}" style="font-size:.72rem">CT ${m.ct_rating?.toFixed(2) ?? '—'}</span>` : '';
    const tR  = m.t_rounds  > 0 ? `<span class="${rClass(m.t_rating)}"  style="font-size:.72rem">T ${m.t_rating?.toFixed(2) ?? '—'}</span>`  : '';
    return `<tr onclick="navigate('match/${m.match_id}')" style="cursor:pointer">
      <td>${fmtDate(m.uploaded_at)}</td>
      <td>${esc(m.map_name || '—')}</td>
      <td>${fmtRating(m.rating)}</td>
      <td>${fmtRating(m.rating3)}</td>
      <td>${ctR} ${tR}</td>
      <td>${colKd(m.kills, m.deaths)}</td>
      <td>${colAdr(m.adr)}</td>
      <td>${colKast(m.kast)}</td>
      <td>${colHs(m.hs_pct)}</td>
      <td>${m.flash_enemies || '—'}</td>
      <td>${m.clutch_total ? `${m.clutch_won}/${m.clutch_total}` : '—'}</td>
      <td>${mkBadges(mk)}</td>
    </tr>`;
  }).join('');

  const titlesHtml = playerTitles.length
    ? `<div style="display:flex;gap:.4rem;flex-wrap:wrap;margin-top:.65rem">
        ${groupTitles(playerTitles).map(g => `<span class="player-title-badge" title="${esc(g.seasons.length ? 'Sezony: ' + g.seasons.join(', ') : g.flavor)}">${g.count > 1 ? `<span class="title-badge-count">${g.count}×</span>` : ''}${esc(g.label)}<span class="player-title-season">${g.count > 1 ? `${g.count} ${[2,3,4].includes(g.count % 10) && ![12,13,14].includes(g.count % 100) ? 'sezony' : 'sezonów'}` : esc(g.seasons[0] || '')}</span></span>`).join('')}
      </div>`
    : '';

  app.innerHTML = `
    <div class="card">
      <div class="card-body">
        <div style="display:flex;align-items:flex-start;gap:16px">
          ${data.avatarfull ? `<img class="player-avatar-full" src="${esc(data.avatarfull)}" alt="">` : ''}
          <div style="min-width:0">
            <div style="display:flex;align-items:center;gap:10px">
              <div style="font-size:1.6rem;font-weight:700;color:var(--text);font-family:'Barlow Condensed',sans-serif;letter-spacing:.04em;text-transform:uppercase">${esc(data.name || steamid)}</div>
              <a href="https://steamcommunity.com/profiles/${encodeURIComponent(steamid)}" target="_blank" rel="noopener" title="Profil Steam" style="display:inline-flex;align-items:center;opacity:0.5;transition:opacity 0.15s" onmouseover="this.style.opacity='1'" onmouseout="this.style.opacity='0.5'">
                <img src="/static/assets/icons/Steam_icon_logo.svg" width="36" height="36" alt="Steam">
              </a>
            </div>
            ${titlesHtml}
          </div>
        </div>
        <div style="border-top:1px solid var(--border);margin-top:1rem;padding-top:1rem">
          <div class="stat-row" style="flex-wrap:wrap;gap:.5rem">${statCards}</div>
        </div>
      </div>
    </div>
    ${favSection}
    ${worstSection}
    ${mapRows ? `<div class="card">
      <div class="card-title">Statystyki map</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Mapa</th><th>Mecze</th><th>Rating</th><th title="${R3_TITLE}">R 3.0</th><th>ADR</th><th>KAST</th><th>HS%</th><th>K/D</th><th>Flashe</th></tr></thead>
        <tbody>${mapRows}</tbody>
      </table></div>
    </div>` : ''}
    <div class="card">
      <div class="card-title" style="justify-content:space-between;flex-wrap:wrap">
        <span>Trend ratingu</span>
        <div id="ratingRangeBtns" style="display:flex;gap:4px">
          ${[10,20,50,0].map((d,i) => `<button onclick="setRatingRange(${d})" data-range="${d}" style="padding:3px 10px;border:1px solid #2e3850;background:${i===0?'#F5C542':'transparent'};color:${i===0?'#000':'#7a8aaa'};font-weight:${i===0?'700':'normal'};font-family:'Barlow Condensed',sans-serif;font-size:11px;letter-spacing:.08em;cursor:pointer">${d === 0 ? 'Wszystko' : 'Ostatnie '+d}</button>`).join('')}
        </div>
      </div>
      <div class="card-body" style="padding-bottom:0">
      <div style="display:flex;gap:18px;align-items:center;margin-bottom:12px">
        <span style="display:flex;align-items:center;gap:6px;font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--text-sub)">
          <span style="display:inline-block;width:12px;height:12px;border-radius:50%;border:2px solid #F5C542"></span>Rating
        </span>
        <span style="display:flex;align-items:center;gap:6px;font-family:'IBM Plex Mono',monospace;font-size:11px;color:var(--text-sub)">
          <span style="display:inline-block;width:22px;height:0;border-top:2px dashed #4ADE80"></span>Próg 1.2
        </span>
      </div>
      <div style="position:relative">
        <canvas id="chartPlayerRating" height="200"></canvas>
        <div id="playerRatingTooltip" style="position:absolute;pointer-events:none;background:#131824;border:1px solid #2e3850;padding:8px 12px;font-family:'IBM Plex Mono',monospace;font-size:12px;color:var(--text);display:none;white-space:nowrap;z-index:10">
          <div id="prt-match" style="color:var(--text-muted);margin-bottom:2px"></div>
          <div id="prt-rating" style="color:#F5C542;font-weight:600;font-size:14px"></div>
        </div>
      </div>
      <div id="playerRatingStats" style="display:flex;gap:24px;margin-top:14px;padding-top:14px;border-top:1px solid var(--border-sub);flex-wrap:wrap"></div>
      </div>
    </div>
    ${matchRows ? `<div class="card">
      <div class="card-title">Historia meczy</div>
      <div class="table-wrap"><table>
        <thead><tr><th>Data</th><th>Mapa</th><th>Rating</th><th title="${R3_TITLE}">R 3.0</th><th>CT/T</th><th>K/D</th><th>ADR</th><th>KAST</th><th>HS%</th><th>Flash</th><th>Clutch</th><th>MK</th></tr></thead>
        <tbody>${matchRows}</tbody>
      </table></div>
    </div>` : '<div class="card"><p class="empty-state" style="padding:2rem">Brak historii meczy.</p></div>'}
  `;

  const mHistory = data.matches || [];
  if (mHistory.length > 0) {
    const THRESHOLD = 1.2;

    function updatePlayerStats(ratings) {
      const avg  = allCumulAvg[allCumulAvg.length - 1];
      const peak = Math.max(...ratings);
      const diff = avg - THRESHOLD;
      const trend = ratings[ratings.length - 1] - ratings[0];
      const el = document.getElementById('playerRatingStats');
      if (!el) return;
      el.innerHTML = [
        ['Obecna śr.',  avg.toFixed(2),  '#F5C542'],
        ['Szczyt',      peak.toFixed(2), '#dde3f0'],
        ['vs 1.2',      (diff >= 0 ? '+' : '') + diff.toFixed(2), diff >= 0 ? '#4ADE80' : '#F87171'],
        ['Trend',       (trend >= 0 ? '▲ ' : '▼ ') + Math.abs(trend).toFixed(2), trend >= 0 ? '#4ADE80' : '#F87171'],
      ].map(([lbl, val, col]) => `
        <div>
          <div style="font-family:'Barlow Condensed',sans-serif;font-size:10px;letter-spacing:.1em;text-transform:uppercase;color:#3e4e6a;margin-bottom:2px">${lbl}</div>
          <div style="font-family:'Barlow Condensed',sans-serif;font-size:20px;font-weight:700;color:${col}">${val}</div>
        </div>`).join('');
    }

    const allRatings  = mHistory.map(m => parseFloat(m.rating) || 0);
    const allCumulAvg = allRatings.map((_, i) =>
      allRatings.slice(0, i + 1).reduce((s, v) => s + v, 0) / (i + 1)
    );

    function buildPlayerRatingChart(n) {
      const start   = (n === 0 || n >= mHistory.length) ? 0 : mHistory.length - n;
      const slice   = mHistory.slice(start);
      const ratings = allRatings.slice(start);
      const cumulAvg = allCumulAvg.slice(start);
      const M       = slice.length;

      document.querySelectorAll('#ratingRangeBtns button').forEach(btn => {
        const active = parseInt(btn.dataset.range) === n;
        btn.style.background  = active ? '#F5C542' : 'transparent';
        btn.style.color       = active ? '#000'    : '#7a8aaa';
        btn.style.borderColor = active ? '#F5C542' : '#2e3850';
        btn.style.fontWeight  = active ? '700'     : 'normal';
      });

      if (_charts.playerRating) _charts.playerRating.destroy();
      const canvas = document.getElementById('chartPlayerRating');
      if (!canvas) return;

      const gradFill = canvas.getContext('2d').createLinearGradient(0, 0, 0, 240);
      gradFill.addColorStop(0, 'rgba(245,197,66,0.18)');
      gradFill.addColorStop(1, 'rgba(245,197,66,0.00)');

      _charts.playerRating = new Chart(canvas, {
        type: 'line',
        data: {
          labels: cumulAvg.map((_, i) => i + 1),
          datasets: [
            {
              label: 'Overall avg',
              data: cumulAvg,
              borderColor: '#F5C542',
              borderWidth: 2.5,
              backgroundColor: gradFill,
              fill: true,
              tension: 0.45,
              pointBackgroundColor: cumulAvg.map(v => v >= THRESHOLD ? '#F5C542' : '#F87171'),
              pointBorderColor: '#131824',
              pointBorderWidth: 2,
              pointRadius: 5,
              pointHoverRadius: 8,
            },
            {
              label: 'Threshold',
              data: Array(M).fill(THRESHOLD),
              borderColor: '#4ADE80',
              borderWidth: 1.5,
              borderDash: [6, 4],
              pointRadius: 0,
              fill: false,
              tension: 0,
            },
          ],
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: { duration: 900, easing: 'easeInOutQuart' },
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { display: false },
            tooltip: { enabled: false },
          },
          scales: {
            x: {
              grid: { color: 'rgba(255,255,255,0.04)' },
              ticks: { color: '#3e4e6a', font: { size: 11 } },
              title: { display: true, text: 'Mecz #', color: '#3e4e6a', font: { size: 11 } },
            },
            y: {
              min: 0.5,
              max: Math.max(2.0, Math.max(...cumulAvg) + 0.15),
              grid: { color: 'rgba(255,255,255,0.06)' },
              ticks: { color: '#3e4e6a', font: { size: 11 }, stepSize: 0.3, callback: v => v.toFixed(1) },
            },
          },
          onHover(evt, items) {
            const tt = document.getElementById('playerRatingTooltip');
            if (!items.length) { tt.style.display = 'none'; return; }
            const idx  = items[0].index;
            const meta = _charts.playerRating.getDatasetMeta(0).data[idx];
            const m    = slice[idx];
            const date = (m.uploaded_at || '').slice(0, 10);
            const map  = (m.map_name || '?').replace('de_', '');
            document.getElementById('prt-match').textContent  = `Match ${idx + 1}  ·  ${date}  ·  ${map}`;
            document.getElementById('prt-rating').textContent = `Avg: ${cumulAvg[idx].toFixed(2)}  (this match: ${ratings[idx].toFixed(2)})`;
            tt.style.display = 'block';
            tt.style.left    = (meta.x + 14) + 'px';
            tt.style.top     = Math.max(0, meta.y - 44) + 'px';
          },
        },
      });

      updatePlayerStats(cumulAvg);
    }

    window.setRatingRange = (n) => buildPlayerRatingChart(n);
    buildPlayerRatingChart(10);
  }
}
