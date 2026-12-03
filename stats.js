/* =====================================================================
   stats.js – the statistics page
   ---------------------------------------------------------------------
   Only SHOWS your data as charts – it never changes entries.
   (The one thing it changes is the view setting "by …", the same one
   as in the group view.) If this file is missing, the app works without it.

   Which chart? The same decision tree as in a stats course:
     categorical (category, yes / no, text, properties, alive / dead) → bar chart
     number, discrete (whole numbers)                → bar chart of the values
     number, continuous, one variable                → histogram
     number, continuous + time                       → line chart
     event (e.g. death, egg sac)                     → how many IDs had it
   Pie charts are left out on purpose: shares are easier to compare as bars.

   Sections:  1. data  ·  2. small SVG helpers  ·  3. the charts  ·  4. the page
   ===================================================================== */
(function () {
  'use strict';
  const KEY = 'moetervlog-stats-v1';   // remembers the last choice per project (this phone only)
  let pref = {};
  try { pref = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { pref = {}; }
  const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (e) { /* ignore */ } };

  // validated categorical palette (colour-blind safe in this order), light + dark – see style below
  const SLOTS = 8;
  const css = `
    .stats { --s1:#257de0; --s2:#f47230; --s3:#00b894; --s4:#f2a600; --s5:#ee7fac; --s6:#008a17; --s7:#6a4ce2; --s8:#ec4647;
      --other:#9a9a9a; --grid: color-mix(in srgb, var(--ink) 10%, transparent); --axis: color-mix(in srgb, var(--ink) 35%, transparent); }
    @media (prefers-color-scheme: dark) {
      .stats { --s1:#338ced; --s2:#e76624; --s3:#00a888; --s4:#d28e05; --s5:#e24d8b; --s6:#0aac23; --s7:#9887ef; --s8:#eb6263; --other:#7a7a7a; }
    }
    .stats .ctrl { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 10px; }
    .stats .ctrl label { min-width: 0; }
    .stats .path { font-size: .85rem; color: var(--muted); margin: 6px 2px 10px; text-transform: none; }
    .stats .path b { color: var(--ink); font-weight: 650; }
    .stats .toggles { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
    .stats .card-chart { background: var(--card); border: 1px solid var(--line); border-radius: var(--radius); padding: 12px 10px 8px; }
    .stats svg { display: block; width: 100%; height: auto; overflow: visible; }
    .stats svg text { fill: var(--muted); font: 500 11px system-ui, sans-serif; }
    .stats svg text.strong { fill: var(--ink); font-weight: 650; }
    .stats .legend { display: flex; flex-wrap: wrap; gap: 6px 14px; margin: 0 4px 8px; font-size: .85rem; color: var(--ink); text-transform: none; }
    .stats .legend i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 6px; vertical-align: -1px; }
    .stats .legend i.line { height: 3px; border-radius: 2px; vertical-align: 3px; width: 16px; }
    .stats .note { font-size: .85rem; color: var(--muted); margin: 8px 2px 0; }
    .stats .tbl { width: 100%; border-collapse: collapse; font-size: .88rem; margin-top: 10px; }
    .stats .tbl th, .stats .tbl td { text-align: left; padding: 6px 8px; border-top: 1px solid var(--line); text-transform: none; }
      .stats .tbl td:first-child { white-space: nowrap; }
    .stats .tbl th { color: var(--muted); font-weight: 600; }
    .stats .tbl td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .stats .tip { position: fixed; z-index: 50; pointer-events: none; background: var(--ink); color: var(--bg); padding: 6px 10px;
      border-radius: 8px; font-size: .85rem; line-height: 1.35; max-width: 240px; opacity: 0; transition: opacity .12s; text-transform: none; }
    .stats .tip.show { opacity: 1; }
    .stats .hit { fill: transparent; cursor: pointer; }
    .stats .empty-chart { padding: 26px 10px; text-align: center; color: var(--muted); }`;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);

  // ===================================================================
  // 1. DATA
  // ===================================================================
  const dayNum = d => Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
  const dayStr = n => new Date(n * 86400000).toISOString().slice(0, 10);
  const num = v => parseFloat(String(v).replace(',', '.'));

  /** IDs of the project that match the filters: [{ m, a, ev }] */
  function rowsOf(pid) {
    const p = project(pid); ensureFilter(p);
    const idx = eventIndex(pid);
    return membersOf(pid).map(m => ({ m, a: animal(m.animalId), ev: (idx[m.animalId] || []).filter(e => e.kind !== 'trait') }))
      .filter(x => x.a && matchFilter(x, p.filter));
  }

  /** what kind of variable a status is – its data type, or a guess from the values */
  function kindOf(pid, feature, rows) {
    const t = featureType(pid, feature);
    if (t.type === 'number') return { kind: 'number', integer: !!t.integer, unit: t.unit || '' };
    if (t.type === 'event') return { kind: 'event' };
    if (t.type === 'yesno' || t.type === 'factor' || t.type === 'text') return { kind: 'cat', levels: t.type === 'yesno' ? ['yes', 'no'] : (t.levels || []) };
    // not set: guess
    const vals = rows.flatMap(x => x.ev.filter(e => same(e.feature, feature)).map(e => String(e.value || '').trim()));
    const filled = vals.filter(Boolean);
    if (!filled.length) return { kind: 'event', guessed: true };
    const nums = filled.filter(v => isNumber(v.replace(',', '.')));
    if (nums.length / filled.length >= 0.8) return { kind: 'number', integer: nums.every(v => /^[-+]?\d+$/.test(v)), unit: '', guessed: true };
    return { kind: 'cat', levels: [], guessed: true };
  }

  /** everything you can look at: statuses with entries, properties, alive / dead */
  function variablesOf(pid, rows) {
    const feats = sortNat(uniq(rows.flatMap(x => x.ev.map(e => e.feature))));
    return [
      ...feats.map(f => ({ id: 's:' + f, name: f, src: 'status', ...kindOf(pid, f, rows) })),
      ...projTraits(pid).map(t => {
        const vals = rows.map(x => traitsOf(x.m)[t]).filter(Boolean);
        const numeric = vals.length && vals.every(v => isNumber(String(v).replace(',', '.')));
        return { id: 't:' + t, name: t, src: 'property', kind: numeric ? 'number' : 'cat', integer: numeric && vals.every(v => /^\d+$/.test(v)), levels: [], perId: true };
      }),
      { id: 'alive', name: 'alive / dead', src: 'status of the ID', kind: 'cat', levels: ['alive', 'dead'], perId: true },
    ];
  }

  /** groups (by the current "by …" setting), in a fixed order – colour follows the group */
  function groupsOf(pid, rows) {
    const by = project(pid).groupBy || 'group';
    const keys = uniq(rows.map(x => groupKey(x, by)).map(k => k === '' ? '\u0000' : k)).map(k => k === '\u0000' ? '' : k);
    if (rows.some(x => groupKey(x, by) === '') && !keys.includes('')) keys.push('');
    keys.sort((a, b) => (a === '') - (b === '') || a.localeCompare(b, undefined, { numeric: true }));
    return keys.map((k, i) => ({ key: k, label: groupTitle(by, k), rows: rows.filter(x => groupKey(x, by) === k),
      color: keys.length <= SLOTS ? `var(--s${i + 1})` : 'var(--s1)' }));
  }

  // ===================================================================
  // 2. SMALL SVG HELPERS
  // ===================================================================
  const svgEl = (w, h, inner) => `<svg viewBox="0 0 ${w} ${h}" role="img">${inner}</svg>`;
  function niceTicks(min, max, count = 5) {
    if (min === max) { const d = Math.abs(min) || 1; min -= d / 2; max += d / 2; }
    const span = max - min, step0 = span / count, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(s => span / s <= count) || 10 * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step, out = [];
    for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toFixed(10));
    return { lo, hi, step, ticks: out };
  }
  const fmt = v => (Math.abs(v) >= 100 || Number.isInteger(v)) ? String(Math.round(v * 100) / 100) : String(+v.toFixed(2));
  /** a bar with rounded ends only at the data end (not at the baseline) */
  function barPath(x, y, w, h, r = 4, horizontal = false) {
    if (w <= 0 || h <= 0) return '';
    if (horizontal) { r = Math.min(r, h / 2, w); return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 ${-r},${r}h${-(w - r)}z`; }
    r = Math.min(r, w / 2, h); return `M${x},${y + h}v${-(h - r)}a${r},${r} 0 0 1 ${r},${-r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - r}z`;
  }
  const legendHtml = items => items.length < 2 ? '' : `<div class="legend">${items.map(i => `<span><i class="${i.line ? 'line' : ''}" style="background:${i.color}"></i>${esc(i.label)}</span>`).join('')}</div>`;
  const tableHtml = (head, rows) => `<table class="tbl"><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map((c, i) => `<td${i ? ' class="num"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`;

  // ===================================================================
  // 3. THE CHARTS – each returns { html, table: { head, rows }, path }
  // ===================================================================

  /** categorical → horizontal stacked bars, one row per group, segments = categories */
  function chartCategorical(v, groups, W, pct) {
    // values: statuses → every entry counts; properties / alive → one value per ID
    const valsOf = g => v.id === 'alive' ? g.rows.map(x => statusOf(x.a))
      : v.perId ? g.rows.map(x => traitsOf(x.m)[v.name] || '')
      : g.rows.flatMap(x => x.ev.filter(e => same(e.feature, v.name)).map(e => String(e.value || '').trim()));
    const all = groups.flatMap(valsOf).map(x => x || '(no value)');
    const freq = {}; all.forEach(x => { freq[x] = (freq[x] || 0) + 1; });
    let levels = (v.levels || []).filter(l => all.some(x => same(x, l)));
    sortNat(Object.keys(freq)).sort((a, b) => freq[b] - freq[a]).forEach(l => { if (!levels.some(x => same(x, l))) levels.push(l); });
    let other = false;
    if (levels.length > SLOTS) { levels = levels.slice(0, SLOTS - 1); other = true; }   // a 9th colour never – fold into "other"
    const cats = [...levels.map((l, i) => ({ label: l, color: `var(--s${i + 1})` })), ...(other ? [{ label: 'other', color: 'var(--other)' }] : [])];
    const counts = groups.map(g => {
      const vs = valsOf(g).map(x => x || '(no value)');
      const c = cats.map(cat => cat.label === 'other' ? vs.filter(x => !levels.some(l => same(l, x))).length : vs.filter(x => same(x, cat.label)).length);
      return { g, c, n: c.reduce((a, b) => a + b, 0) };
    }).filter(r => r.n);
    if (!counts.length) return null;
    const labelW = Math.min(110, Math.max(...counts.map(r => r.g.label.length)) * 7 + 10), right = 44, rowH = 26, gap = 10, top = 4;
    const plotW = W - labelW - right, max = pct ? 100 : Math.max(...counts.map(r => r.n));
    let y = top, marks = '';
    counts.forEach(r => {
      let x = labelW;
      marks += `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" class="strong">${esc(r.g.label)}</text>`;
      const segs = r.c.map((c, i) => ({ c, cat: cats[i], w: (pct ? c / r.n * 100 : c) / max * plotW })).filter(s => s.c);
      segs.forEach((s, i) => {
        const last = i === segs.length - 1, w = Math.max(0, s.w - (last ? 0 : 2));
        const tip = `${r.g.label} · ${s.cat.label}: ${s.c} (${Math.round(s.c / r.n * 100)} %)`;
        marks += last ? `<path d="${barPath(x, y, w, rowH, 4, true)}" fill="${s.cat.color}"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${rowH}" fill="${s.cat.color}"/>`;
        marks += `<rect class="hit" x="${x}" y="${y - 3}" width="${Math.max(w, 6)}" height="${rowH + 6}" data-tip="${esc(tip)}"/>`;
        x += s.w;
      });
      if (!pct) marks += `<text x="${x + 6}" y="${y + rowH / 2 + 4}">${r.n}</text>`;
      y += rowH + gap;
    });
    const what = v.id === 'alive' || v.perId ? 'IDs' : 'entries';
    return {
      html: legendHtml(cats) + svgEl(W, y, marks) + `<p class="note">${pct ? 'share within each row' : `number of ${what}`}${v.perId || v.id === 'alive' ? ' (current value of each ID)' : ''}.</p>`,
      table: { head: ['', ...cats.map(c => c.label), 'total'], rows: counts.map(r => [r.g.label, ...r.c.map(c => pct ? `${Math.round(c / r.n * 100)} %` : c), r.n]) },
      path: `<b>${esc(v.name)}</b> is categorical → <b>bar chart</b>`,
    };
  }

  /** number + time → line chart: mean per group and day; thin lines = single IDs */
  function chartLine(v, groups, W, showIds) {
    const series = groups.map(g => {
      const perId = g.rows.map(x => ({ a: x.a, pts: x.ev.filter(e => same(e.feature, v.name) && isNumber(String(e.value).replace(',', '.')))
        .map(e => ({ d: dayNum(e.date), y: num(e.value) })).sort((p, q) => p.d - q.d) })).filter(s => s.pts.length);
      const byDay = {};
      perId.forEach(s => s.pts.forEach(p => { (byDay[p.d] = byDay[p.d] || []).push(p.y); }));
      const mean = Object.keys(byDay).map(Number).sort((a, b) => a - b).map(d => ({ d, y: byDay[d].reduce((a, b) => a + b, 0) / byDay[d].length, n: byDay[d].length }));
      return { g, perId, mean };
    }).filter(s => s.mean.length);
    if (!series.length) return null;
    const many = series.length > SLOTS;   // more groups than colours → one small chart per group
    const allPts = series.flatMap(s => s.perId.flatMap(p => p.pts));
    const xs = allPts.map(p => p.d), ys = allPts.map(p => p.y);
    const xMin = Math.min(...xs), xMax = Math.max(...xs), yT = niceTicks(Math.min(...ys), Math.max(...ys), 4);
    const panel = (list, h, labelTop) => {
      const L = 40, R = 14, T = labelTop ? 18 : 8, B = 22, pw = W - L - R, ph = h - T - B;
      const X = d => L + (xMax === xMin ? pw / 2 : (d - xMin) / (xMax - xMin) * pw), Y = y => T + ph - (y - yT.lo) / (yT.hi - yT.lo) * ph;
      let g = '';
      yT.ticks.forEach(t => { g += `<line x1="${L}" x2="${W - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--grid)"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end">${fmt(t)}</text>`; });
      const xt = xMax === xMin ? [xMin] : [xMin, Math.round((xMin + xMax) / 2), xMax];
      xt.forEach((d, i) => { g += `<text x="${X(d)}" y="${T + ph + 15}" text-anchor="${xt.length === 1 ? 'middle' : i === 0 ? 'start' : i === xt.length - 1 ? 'end' : 'middle'}">${dayStr(d).slice(5)}</text>`; });
      list.forEach(s => {
        if (showIds) s.perId.forEach(p => { if (p.pts.length > 1) g += `<polyline points="${p.pts.map(q => `${X(q.d)},${Y(q.y)}`).join(' ')}" fill="none" stroke="${s.g.color}" stroke-width="1" opacity=".28"/>`; });
        if (s.mean.length > 1) g += `<polyline points="${s.mean.map(q => `${X(q.d)},${Y(q.y)}`).join(' ')}" fill="none" stroke="${s.g.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
        s.mean.forEach(q => {
          g += `<circle cx="${X(q.d)}" cy="${Y(q.y)}" r="4" fill="${s.g.color}" stroke="var(--card)" stroke-width="2"/>`;
          g += `<circle class="hit" cx="${X(q.d)}" cy="${Y(q.y)}" r="12" data-tip="${esc(`${s.g.label} · ${dayStr(q.d)}: mean ${fmt(q.y)}${v.unit ? ' ' + v.unit : ''} (${q.n} ID${q.n === 1 ? '' : 's'})`)}"/>`;
        });
        if (labelTop) g += `<text x="${L}" y="12" class="strong">${esc(s.g.label)}</text>`;
      });
      return svgEl(W, h, g);
    };
    const html = many
      ? series.map(s => panel([s], 120, true)).join('')
      : legendHtml(series.map(s => ({ label: s.g.label, color: s.g.color, line: true }))) + panel(series, 230, false);
    return {
      html: html + `<p class="note">${v.unit ? `values in ${esc(v.unit)} · ` : ''}thick line = mean per group and day${showIds ? ', thin lines = single IDs' : ''}.${many ? ' More groups than colours: one small chart per group.' : ''}</p>`,
      table: { head: ['group', 'date', 'mean', 'IDs'], rows: series.flatMap(s => s.mean.map(q => [s.g.label, dayStr(q.d), fmt(q.y), q.n])) },
      path: `<b>${esc(v.name)}</b> is a number, the second variable is time → <b>line chart</b>`,
    };
  }

  /** number, one variable → histogram (latest value per ID), one small chart per group */
  function chartHistogram(v, groups, W) {
    const latest = x => {
      if (v.perId) { const t = traitsOf(x.m)[v.name]; return t != null && isNumber(String(t).replace(',', '.')) ? num(t) : null; }
      const e = x.ev.find(e => same(e.feature, v.name) && isNumber(String(e.value).replace(',', '.')));   // ev is newest first
      return e ? num(e.value) : null;
    };
    const data = groups.map(g => ({ g, vals: g.rows.map(latest).filter(x => x != null) })).filter(d => d.vals.length);
    if (!data.length) return null;
    const all = data.flatMap(d => d.vals), min = Math.min(...all), max = Math.max(...all);
    // discrete (whole numbers, small range) → one bar per value; otherwise nice bins
    const discrete = v.integer && max - min <= 24;
    const bins = [];
    if (discrete) for (let k = min; k <= max; k++) bins.push({ lo: k, hi: k + 1, label: String(k) });
    else { const t = niceTicks(min, max, 8); for (let k = t.lo; k < t.hi - t.step / 2; k += t.step) bins.push({ lo: +k.toFixed(10), hi: +(k + t.step).toFixed(10) }); }
    const countIn = (vals, b, i) => vals.filter(x => x >= b.lo && (x < b.hi || (i === bins.length - 1 && x <= b.hi))).length;
    const counts = data.map(d => bins.map((b, i) => countIn(d.vals, b, i)));
    const yMax = Math.max(1, ...counts.flat()), yT = niceTicks(0, yMax, 3);
    const L = 30, R = 10, T = 18, B = 22, h = 120, pw = W - L - R, ph = h - T - B;
    const bw = pw / bins.length;
    const html = data.map((d, di) => {
      let g = `<text x="${L}" y="12" class="strong">${esc(d.g.label)}</text><text x="${W - R}" y="12" text-anchor="end">n = ${d.vals.length}</text>`;
      yT.ticks.forEach(t => { const y = T + ph - t / yT.hi * ph; g += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--grid)"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${t}</text>`; });
      bins.forEach((b, i) => {
        const c = counts[di][i], hh = c / yT.hi * ph, x = L + i * bw + 1;
        if (c) g += `<path d="${barPath(x, T + ph - hh, bw - 2, hh)}" fill="${d.g.color}"/>`;
        g += `<rect class="hit" x="${L + i * bw}" y="${T}" width="${bw}" height="${ph}" data-tip="${esc(`${d.g.label} · ${discrete ? b.label : `${fmt(b.lo)} – ${fmt(b.hi)}`}${v.unit ? ' ' + v.unit : ''}: ${c} ID${c === 1 ? '' : 's'}`)}"/>`;
      });
      const xl = discrete ? bins.filter((b, i) => bins.length <= 12 || i % Math.ceil(bins.length / 8) === 0).map(b => ({ x: L + (b.lo - min + .5) * bw, t: b.label }))
        : [{ x: L, t: fmt(bins[0].lo) }, { x: L + pw / 2, t: fmt((bins[0].lo + bins[bins.length - 1].hi) / 2) }, { x: W - R, t: fmt(bins[bins.length - 1].hi) }];
      xl.forEach((l, i) => { g += `<text x="${l.x}" y="${T + ph + 15}" text-anchor="${discrete ? 'middle' : i === 0 ? 'start' : i === 2 ? 'end' : 'middle'}">${esc(l.t)}</text>`; });
      return svgEl(W, h, g);
    }).join('');
    return {
      html: html + `<p class="note">${v.perId ? 'value of each ID' : 'latest value of each ID'}${v.unit ? ` in ${esc(v.unit)}` : ''} · bars = number of IDs.</p>`,
      table: { head: ['group', 'n', 'mean', 'min', 'max'], rows: data.map(d => [d.g.label, d.vals.length, fmt(d.vals.reduce((a, b) => a + b, 0) / d.vals.length), fmt(Math.min(...d.vals)), fmt(Math.max(...d.vals))]) },
      path: discrete ? `<b>${esc(v.name)}</b> is a number, discrete (whole numbers) → <b>bar chart</b>`
        : `<b>${esc(v.name)}</b> is a number, continuous, one variable → <b>histogram</b>`,
    };
  }

  /** event → how many IDs of each group had it */
  function chartEvent(v, groups, W) {
    const data = groups.map(g => ({ g, n: g.rows.length, k: g.rows.filter(x => x.ev.some(e => same(e.feature, v.name))).length })).filter(d => d.n);
    if (!data.some(d => d.k)) return null;
    const labelW = Math.min(110, Math.max(...data.map(d => d.g.label.length)) * 7 + 10), right = 64, rowH = 22, gap = 10;
    const pw = W - labelW - right, max = Math.max(...data.map(d => d.n));
    let y = 4, g = '';
    data.forEach(d => {
      g += `<text x="${labelW - 8}" y="${y + rowH / 2 + 4}" text-anchor="end" class="strong">${esc(d.g.label)}</text>`;
      g += `<rect x="${labelW}" y="${y}" width="${d.n / max * pw}" height="${rowH}" rx="4" fill="var(--grid)"/>`;
      if (d.k) g += `<path d="${barPath(labelW, y, d.k / max * pw, rowH, 4, true)}" fill="var(--s1)"/>`;
      g += `<rect class="hit" x="${labelW}" y="${y - 3}" width="${Math.max(d.n / max * pw, 6)}" height="${rowH + 6}" data-tip="${esc(`${d.g.label}: ${d.k} of ${d.n} IDs (${Math.round(d.k / d.n * 100)} %)`)}"/>`;
      g += `<text x="${labelW + d.n / max * pw + 6}" y="${y + rowH / 2 + 4}">${d.k} / ${d.n}</text>`;
      y += rowH + gap;
    });
    return {
      html: svgEl(W, y, g) + `<p class="note">blue = IDs with at least one “${esc(v.name)}”, grey = all IDs of the group.</p>`,
      table: { head: ['group', 'with ' + v.name, 'IDs', '%'], rows: data.map(d => [d.g.label, d.k, d.n, Math.round(d.k / d.n * 100) + ' %']) },
      path: `<b>${esc(v.name)}</b> is an event (no value) → <b>how many IDs had it</b>`,
    };
  }

  // ===================================================================
  // 4. THE PAGE
  // ===================================================================
  function render(pid, root) {
    const p = project(pid);
    const rows = rowsOf(pid), vars = variablesOf(pid, rows);
    const my = pref[pid] = Object.assign({ v: null, mode: 'time', pct: false, ids: true, table: false }, pref[pid]);
    if (!vars.some(v => v.id === my.v)) my.v = (vars.find(v => v.src === 'status' && v.kind === 'number' && !v.integer) || vars.find(v => v.src === 'status' && v.kind === 'number') || vars[0]).id;
    const v = vars.find(x => x.id === my.v);
    const groups = groupsOf(pid, rows);
    const active = filterChips(p).length;

    root.classList.add('stats');
    root.innerHTML = `
      <div class="ctrl">
        <label>show<select id="stVar">${['status', 'property', 'status of the ID'].map(src => {
          const list = vars.filter(x => x.src === src); if (!list.length) return '';
          return `<optgroup label="${src === 'status' ? 'statuses' : src === 'property' ? 'properties' : 'IDs'}">${list.map(x => `<option value="${esc(x.id)}" ${x.id === v.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</optgroup>`;
        }).join('')}</select></label>
        <label>by<select id="stBy">${groupByOptions(pid).map(([k, l]) => `<option value="${esc(k)}" ${k === p.groupBy ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
      </div>
      <div class="toggles" id="stToggles"></div>
      <p class="path" id="stPath"></p>
      <div class="card-chart" id="stChart"></div>
      ${active ? `<p class="note">${active} filter${active === 1 ? '' : 's'} active – the charts only use the IDs that match (like the list).</p>` : ''}
      <div class="tip" id="stTip"></div>`;

    const draw = () => {
      const W = Math.max(280, root.querySelector('#stChart').clientWidth - 20);
      let res = null, toggles = '';
      if (v.kind === 'cat') {
        res = chartCategorical(v, groups, W, my.pct);
        toggles = seg('pct', [['counts', false], ['%', true]], my.pct);
      } else if (v.kind === 'number') {
        const canTime = !v.perId;
        const mode = canTime ? my.mode : 'dist';
        if (canTime) toggles = seg('mode', [['over time', 'time'], ['distribution', 'dist']], mode);
        if (mode === 'time') { res = chartLine(v, groups, W, my.ids); toggles += ` <label class="check-line" style="font-size:.9rem"><input type="checkbox" id="stIds" ${my.ids ? 'checked' : ''}> single IDs</label>`; }
        else res = chartHistogram(v, groups, W);
      } else if (v.kind === 'event') res = chartEvent(v, groups, W);
      toggles += ` <button type="button" class="btn sm ghost" id="stTable">${my.table ? 'hide table' : 'table'}</button>`;
      root.querySelector('#stToggles').innerHTML = toggles;
      root.querySelector('#stPath').innerHTML = res ? res.path + (v.guessed ? ' <span>(data type guessed – set it under ⋮ → status types)</span>' : '') : '';
      root.querySelector('#stChart').innerHTML = res
        ? res.html + (my.table ? tableHtml(res.table.head, res.table.rows) : '')
        : `<div class="empty-chart">no values to show for “${esc(v.name)}” yet.</div>`;
      wire();
    };
    function seg(key, opts, cur) {
      return `<div class="seg">${opts.map(([l, val]) => `<button type="button" data-k="${key}" data-v="${String(val)}" aria-pressed="${String(val) === String(cur)}">${esc(l)}</button>`).join('')}</div>`;
    }
    function wire() {
      root.querySelectorAll('[data-k]').forEach(b => b.onclick = () => {
        const k = b.dataset.k, val = b.dataset.v; my[k] = val === 'true' ? true : val === 'false' ? false : val; remember(); draw();
      });
      const ids = root.querySelector('#stIds'); if (ids) ids.onchange = () => { my.ids = ids.checked; remember(); draw(); };
      root.querySelector('#stTable').onclick = () => { my.table = !my.table; remember(); draw(); };
      // tooltips: hover on a computer, tap on the phone
      const tip = root.querySelector('#stTip');
      root.querySelectorAll('.hit').forEach(h => {
        const show = e => { tip.textContent = h.dataset.tip; tip.classList.add('show');
          const x = (e.touches ? e.touches[0] : e).clientX, y = (e.touches ? e.touches[0] : e).clientY;
          tip.style.left = Math.min(window.innerWidth - 250, Math.max(8, x - 60)) + 'px'; tip.style.top = (y - 52) + 'px'; };
        h.addEventListener('pointerenter', show); h.addEventListener('pointerdown', show); h.addEventListener('pointermove', show);
        h.addEventListener('pointerleave', () => tip.classList.remove('show'));
      });
    }
    root.querySelector('#stVar').onchange = e => { my.v = e.target.value; remember(); render(pid, root); };
    root.querySelector('#stBy').onchange = e => { p.groupBy = e.target.value; save(); render(pid, root); };   // same setting as the group view
    draw();
    clearTimeout(render.t);
    window.onresize = () => { clearTimeout(render.t); render.t = setTimeout(() => { if (document.body.contains(root)) draw(); }, 150); };
  }

  window.Stats = { render };
  if (typeof window.render === 'function') { try { window.render(); } catch (e) { /* ignore */ } }
})();
