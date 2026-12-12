function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function tag(text, cls) {
  return `<span class="tag ${cls}">${text}</span>`;
}

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
}

function fmtDuration(seconds) {
  if (!seconds) return '—';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

// Rating 3.0 (approx., HLTV 3.0 port) — shown next to the 2.0 rating, never instead of it
const R3_TITLE = 'Rating 3.0 (przybliżenie HLTV 3.0: eco-adjusted KPR/DPR/ADR/KAST + Swing + multi-kille). Liczony tylko dla meczów wgranych po jego dodaniu.';
// Group a player's titles by award: [{ label, emoji, count, seasons: [..], flavor }], most frequent first.
// Grouped by the full label, not the emoji (⚡ is used by two different awards).
function groupTitles(titles) {
  const groups = new Map();
  for (const t of titles || []) {
    const g = groups.get(t.award_label) || { label: t.award_label, emoji: (t.award_label || '').split(' ')[0], count: 0, seasons: [], flavor: t.flavor_text || '' };
    g.count++;
    if (t.season_name) g.seasons.push(t.season_name);
    groups.set(t.award_label, g);
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
}

function fmtSwing(s) {
  if (s == null) return '—';
  const v = Number(s);
  const color = v > 0 ? 'var(--green)' : v < 0 ? 'var(--red)' : 'inherit';
  return `<span style="color:${color}">${v > 0 ? '+' : ''}${v.toFixed(2)}%</span>`;
}

function fmtRating(r) {
  if (r == null) return '—';
  return `<span class="${rClass(r)}">${Number(r).toFixed(2)}</span>`;
}

function rClass(r) {
  if (r == null) return '';
  if (r >= 1.70) return 'r-elite';
  if (r >= 1.20) return 'r-very-high'; // green
  if (r >= 1.05) return 'r-high';       // light green
  if (r >= 0.95) return 'r-mid';        // yellow
  if (r >= 0.85) return 'r-low';        // orange
  if (r >= 0.45) return 'r-very-low';   // red
  return 'r-disaster';              // dark red
}

function mkBadges(mk) {
  if (!mk) return '';
  const labels = { '2': '2K', '3': '3K', '4': '4K', '5': 'ACE' };
  const colors  = { '2': '#7a8aaa', '3': '#F5C542', '4': '#7EB8D4', '5': '#4ADE80' };
  return Object.entries(mk).map(([k, v]) =>
    `<span style="background:var(--bg-deep);border:1px solid ${colors[k]};color:${colors[k]};font-family:'IBM Plex Mono',monospace;padding:.1rem .35rem;font-size:.7rem;font-weight:700;margin-left:.2rem">${labels[k]}×${v}</span>`
  ).join('');
}

function popcount(n) {
  let c = 0; while (n) { c += n & 1; n >>>= 1; } return c;
}

function colAdr(v) {
  if (v == null) return '—';
  const c = v >= 80 ? 'var(--green)' : v >= 60 ? 'var(--gold)' : 'var(--red)';
  return `<span style="color:${c};font-weight:700">${v}</span>`;
}
function colKast(v) {
  if (v == null) return '—';
  const c = v >= 75 ? 'var(--green)' : v >= 60 ? 'var(--gold)' : 'var(--red)';
  return `<span style="color:${c};font-weight:700">${v}%</span>`;
}
function colHs(v) {
  if (v == null) return '—';
  const c = v >= 50 ? 'var(--green)' : v >= 35 ? 'var(--gold)' : 'var(--red)';
  return `<span style="color:${c};font-weight:700">${v}%</span>`;
}
function colKd(k, d) {
  if (k == null || d == null) return '—';
  const ratio = d ? k / d : k;
  const c = ratio >= 1.2 ? 'var(--green)' : ratio >= 0.9 ? 'var(--gold)' : 'var(--red)';
  return `<span style="color:${c};font-weight:700">${k}/${d}</span>`;
}
