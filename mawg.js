/* =====================================================================
   mawg.js – the explaining Mawg (half human, half dog, his own best friend)
   ---------------------------------------------------------------------
   This file only SHOWS things – it never reads or changes your data.
   If it is missing, the app simply works without Mawg.

   What is in here:
     1. the drawing of Mawg (SVG)
     2. the texts of the tours   ← change texts / add steps here
     3. the tour machinery (spotlight + speech bubble)
   The app calls:  Mawg.svg(size)  ·  Mawg.help(page)  ·  Mawg.welcome()
   ===================================================================== */
(function () {
  'use strict';
  const KEY = 'moetervlog-mawg-v1';     // remembers that the welcome tour was shown
  let state = {};
  try { state = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { state = {}; }
  const remember = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } };

  // -------------------------------------------------------------------
  // 1. DRAWING
  // -------------------------------------------------------------------
  let mawgCount = 0;
  function mawgSvg(size) {
    // drawn after the original Möter drawing; the face is unchanged, the brown hood sits on top.
    // every drawing gets its own ids, so several Mawgs can be on screen at the same time
    const id = 'mawg' + (++mawgCount);
    return `<svg class="mawg" viewBox="110 40 1000 1060" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <defs>
        <linearGradient id="${id}Fur" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="#94703f"/><stop offset=".6" stop-color="#83613a"/><stop offset="1" stop-color="#6c4d2c"/>
        </linearGradient>
        <linearGradient id="${id}EarIn" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#3f2410"/><stop offset="1" stop-color="#6b4020"/>
        </linearGradient>
      </defs>
      <!-- left ear (wiggles too) -->
      <g class="mawg-ear-l">
      <path d="M 352 455 C 300 390 238 280 214 190 C 206 160 198 120 196 88 C 230 112 252 120 268 118 C 380 140 490 196 572 272 Z" fill="url(#${id}Fur)" stroke="#24160c" stroke-width="12" stroke-linejoin="round"/>
      <path d="M 312 196 C 380 210 440 250 470 300 C 430 330 400 350 385 360 C 350 310 322 255 312 196 Z" fill="url(#${id}EarIn)"/>
      <g fill="none" stroke="#2a190c" stroke-width="7" stroke-linecap="round" opacity=".7"><path d="M 300 212 C 340 252 372 300 386 352"/><path d="M 334 202 C 380 236 420 270 444 312"/></g>
      </g>
      <!-- right ear (wiggles) -->
      <g class="mawg-ear">
        <path d="M 662 292 C 720 230 790 180 862 152 L 966 214 C 960 300 940 370 912 425 Z" fill="url(#${id}Fur)" stroke="#24160c" stroke-width="12" stroke-linejoin="round"/>
        <path d="M 742 300 C 780 268 818 250 852 244 C 860 290 858 330 850 362 C 812 340 776 320 742 300 Z" fill="url(#${id}EarIn)"/>
        <g fill="none" stroke="#2a190c" stroke-width="7" stroke-linecap="round" opacity=".7"><path d="M 846 262 C 830 290 816 316 808 346"/><path d="M 822 256 C 800 282 784 306 776 330"/></g>
        <path d="M 856 150 L 966 214 L 950 228 C 920 262 885 272 860 266 C 846 230 846 186 856 150 Z" fill="#8b673f" stroke="#24160c" stroke-width="12" stroke-linejoin="round"/>
        <path d="M 870 178 C 900 196 925 206 948 214" fill="none" stroke="#5f4226" stroke-width="6" stroke-linecap="round"/>
      </g>
      <!-- hood: the brown cap that sits on top -->
      <path d="M 415 875 C 382 850 352 806 336 758 C 314 782 290 800 258 812 C 296 772 316 732 318 690 C 298 690 276 680 254 664 C 294 640 304 600 304 556 C 304 506 318 462 344 424 C 392 352 452 300 530 270 C 548 236 576 212 612 200 C 600 222 600 240 610 254 C 640 214 690 180 752 170 C 728 196 718 224 722 262 C 778 268 824 300 860 346 C 906 390 946 440 966 498 C 984 528 1000 548 1018 562 C 996 568 982 578 978 594 C 988 644 986 694 974 736 C 990 768 1002 792 1018 810 C 980 806 954 822 938 842 C 942 866 940 888 928 908 C 914 898 902 891 892 885 L 650 900 Z" fill="url(#${id}Fur)" stroke="#24160c" stroke-width="12" stroke-linejoin="round"/>

      <g fill="none" stroke="#2a190c" stroke-width="8" stroke-linecap="round" opacity=".7"><path d="M 740 180 C 680 206 620 250 580 316"/><path d="M 724 262 C 760 280 790 310 812 350"/><path d="M 606 210 C 570 240 536 276 506 326"/><path d="M 336 758 C 350 720 356 690 352 648"/><path d="M 318 690 C 330 650 334 610 330 572"/><path d="M 978 594 C 962 640 958 690 950 736"/><path d="M 966 498 C 958 530 954 556 956 584"/><path d="M 938 842 C 930 808 930 780 936 752"/></g>
      <g fill="none" stroke="#c9a473" stroke-width="10" stroke-linecap="round" opacity=".55"><path d="M 712 196 C 670 220 636 250 612 286"/><path d="M 742 284 C 770 302 792 326 806 352"/></g>
      <!-- soft shadow where the face sits on the hood -->
        <ellipse cx="655" cy="780" rx="250" ry="278" fill="#9a6660" stroke="#111" stroke-width="15"/>
        <path d="M 585 594 C 690 548 815 572 858 660 C 880 712 874 770 860 806 C 812 790 768 772 735 745 C 690 700 650 640 585 594 Z" fill="#f4fbf3" stroke="#5a5a5a" stroke-width="9" stroke-linejoin="round"/>
        <ellipse cx="748" cy="690" rx="86" ry="54" transform="rotate(-6 748 690)" fill="#4f4c4c" stroke="#646464" stroke-width="7"/>
        <g fill="none" stroke="#111" stroke-width="15" stroke-linecap="round">
          <path d="M 490 728 Q 546 678 606 716"/><path d="M 700 696 Q 746 658 790 692"/>
          <path d="M 512 892 Q 650 960 798 876"/><path d="M 524 872 Q 500 898 514 924"/>
        </g>
        <ellipse cx="650" cy="802" rx="49" ry="29" fill="#111"/>
    </svg>`;
  }

  // -------------------------------------------------------------------
  // 2. TOURS – one list of steps per page.
  //    target = CSS selector of the thing Mawg points at (left out: no spotlight).
  //    Steps whose target is not on the screen are skipped automatically.
  // -------------------------------------------------------------------
  const TOURS = {
    welcome: [
      { text: "Hey, I'm a Mawg – half human, half dog and my own best friend. I'll show you around Moetervlog!" },
      { target: '#fab', text: 'Everything starts with a project – one per experiment. Tap here to create one.' },
      { target: '.card', text: 'Tap a project to open it. Hold it to get its menu: rename, close, export …' },
      { target: '#topbar [aria-label="Settings & backup"]', text: 'Settings and backup live here. Your data is stored only on this phone – so back it up! I will remind you every 5 days.' },
      { target: '#topbar [aria-label="Help"]', text: 'Stuck somewhere? Tap the ? – I will explain the page you are on.' },
      { text: 'That\'s it. Have fun collecting data – woof!' },
    ],
    start: [
      { text: 'This is your list of experiments.' },
      { target: '#fab', text: 'New project: one per experiment.' },
      { target: '.card', text: 'Tap to open a project, hold it for its menu (rename, export, close …).' },
      { target: '.card.closed', text: 'Closed projects wait down here. You can still open, edit and export them – or reopen them.' },
      { target: '.banner', text: 'Time for a backup! Your data is only on this phone.' },
      { target: '#topbar [aria-label="Settings & backup"]', text: 'Settings: CSV separator, backup and restore.' },
    ],
    project: [
      { target: '.seg', text: 'Two views: tiles (like the dishes on your shelf) or a plain list.' },
      { target: '#groupBy', text: 'Choose what the tiles stand for: group, a property like colour mark or sex, origin, or alive / dead.' },
      { target: '.dish', text: 'Each dot is one ID – filled = alive, ring = dead. Tap a tile to open it. Hold it to select all its living IDs at once.' },
      { target: '#dotMode', text: 'Switch the dots to the colour marks – handy at the shelf.' },
      { target: '.idrow', text: 'Tap an ID to open it. Hold one to select several – then add one status to all of them.' },
      { target: '#search', text: 'Search for an ID.' },
      { target: '#filterBtn', text: 'Filter: tap the values you want. Several in one row = any of them, different rows = all must match.' },
      { target: '#fab', text: 'New ID: you get an automatic 4-character ID – or type your own. Watching cocoons or nests you can’t tell apart? Choose “unit” in there.' },
      { target: '#topbar [aria-label="Statistics"]', text: 'Statistics: quick charts of your data – to see what is going on while the experiment runs.' },
      { target: '#topbar [aria-label="Export CSV"]', text: 'Export: two CSV files – one row per ID, and one row per entry (best for R).' },
      { target: '#topbar [aria-label="Project menu"]', text: 'Project menu: ID details (properties and which dates you need), status types (here you give them a data type – number, yes / no or categories), add an existing ID, close the project …' },
    ],
    stats: [
      { target: '#stVar', text: 'Choose what to look at: a status, a property, or alive / dead.' },
      { target: '#stBy', text: 'Split it by group, a property, origin … – the same choice as the tiles. Every group keeps its colour.' },
      { target: '#stPath', text: 'I pick the chart like in a stats course: categories → bars, a number over time → line, a number on its own → histogram. This line tells you which way I went.' },
      { target: '#stToggles', text: 'Switch between counts and %, or between "over time" and "distribution".' },
      { target: '#stChart', text: 'Tap a bar or point to see its numbers. Filters from the project count here too.' },
      { target: '#stTable', text: 'The same numbers as a table – handy when colours are hard to tell apart.' },
    ],
    animal: [
      { target: '.facts', text: 'The details of this ID. Group, properties and the assembling date belong to this project – origin and the other dates are shared by all projects. Which ones you see: ⋮ → ID details.' },
      { target: '#hatchBtn', text: 'This is a unit – a cocoon, nest or brood. When it hatches, tap here: I create the new IDs, link them to this unit and give them its group, properties and the hatching date.' },
      { target: '#editBtn', text: 'Change the details here – and add your own dates, like the hatching date. Property changes go into the history with their date.' },
      { target: '.tb-step-wrap', text: 'Go to the previous or next ID of your list with ‹ › – or swipe left / right (arrow keys on a computer).' },
      { target: '.timeline', text: 'The history in this project. Tap an entry to fix or delete it.' },
      { target: '#fab', text: 'Add status: several lines at once. The strip on top takes you from ID to ID – swipe or use the arrows. What you type is saved when you switch. On a computer: arrow keys, or Alt + arrow keys while typing.' },
    ],
  };

  // -------------------------------------------------------------------
  // 3. TOUR MACHINERY
  // -------------------------------------------------------------------
  const css = `
    .mawg-layer { position: fixed; inset: 0; z-index: 300; }
    .mawg-spot { position: fixed; border-radius: 14px; pointer-events: none; transition: all .25s ease;
      box-shadow: 0 0 0 4px #fff, 0 0 0 9999px rgba(10, 15, 12, .62); }
    .mawg-spot.none { left: 50% !important; top: 40% !important; width: 0 !important; height: 0 !important; box-shadow: 0 0 0 9999px rgba(10, 15, 12, .62); }
    .mawg-guide { position: fixed; left: 12px; right: 12px; display: flex; align-items: flex-end; gap: 6px;
      bottom: calc(14px + env(safe-area-inset-bottom)); pointer-events: none; }
    .mawg-guide.top { bottom: auto; top: calc(64px + env(safe-area-inset-top)); align-items: flex-start; }
    .mawg-guide > * { pointer-events: auto; }
    .mawg-guide .mawg { flex: none; width: 104px; height: 104px; filter: drop-shadow(0 6px 10px rgba(0,0,0,.35)); animation: mawgHop .45s cubic-bezier(.3,1.6,.5,1); }
    .mawg-bubble { position: relative; flex: 1; max-width: 340px; background: var(--card, #fff); color: var(--ink, #111);
      border-radius: 18px; padding: 14px 16px 12px; box-shadow: 0 10px 30px rgba(0,0,0,.35); margin-bottom: 40px;
      font-size: .98rem; line-height: 1.4; }
    .mawg-guide.top .mawg-bubble { margin: 40px 0 0; }
    .mawg-bubble::before { content: ""; position: absolute; left: -9px; bottom: 26px; border: 10px solid transparent;
      border-right-color: var(--card, #fff); border-left: 0; }
    .mawg-guide.top .mawg-bubble::before { bottom: auto; top: 26px; }
    .mawg-bubble p { margin: 0 0 12px; padding-right: 26px; }
    .mawg-bubble .count { position: absolute; top: 10px; right: 14px; font-size: .74rem; color: var(--muted, #777); white-space: nowrap; }
    .mawg-row { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
    .mawg-row button { font: inherit; font-weight: 650; border-radius: 999px; padding: 8px 14px; cursor: pointer; text-transform: lowercase;
      border: 1px solid var(--line, #ddd); background: transparent; color: var(--ink, #111); }
    .mawg-row button.go { background: var(--accent, #24453a); border-color: var(--accent, #24453a); color: var(--accent-ink, #fff); }
    @keyframes mawgHop { 0% { transform: translateY(60px) scale(.6); opacity: 0; } 100% { transform: none; opacity: 1; } }
    .mawg .mawg-ear { transform-origin: 790px 330px; animation: mawgEar 4.5s ease-in-out infinite; }
    .mawg .mawg-ear-l { transform-origin: 470px 330px; animation: mawgEarL 4.5s ease-in-out infinite; }
    @keyframes mawgEar { 0%, 86%, 100% { transform: rotate(0); } 90% { transform: rotate(-9deg); } 94% { transform: rotate(5deg); } }
    @keyframes mawgEarL { 0%, 70%, 84%, 100% { transform: rotate(0); } 74% { transform: rotate(8deg); } 78% { transform: rotate(-4deg); } }
    /* on the empty pages he wiggles his ears a little more often */
    .mawg-empty .mawg .mawg-ear, .mawg-empty .mawg .mawg-ear-l { animation-duration: 2.6s; }
    .mawg-empty { display: block; margin: 0 auto 10px; }
    .mawg-mini { flex: none; margin: -6px 0 -6px -4px; }
    @media (prefers-reduced-motion: reduce) { .mawg .mawg-ear, .mawg .mawg-ear-l, .mawg-guide .mawg { animation: none; } .mawg-spot { transition: none; } }`;
  const style = document.createElement('style');
  style.textContent = css;
  document.head.appendChild(style);

  let steps = [], idx = 0, layer = null, onEnd = null;
  const visible = el => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

  function run(list, done) {
    close();
    steps = list.filter(s => !s.target || visible(document.querySelector(s.target)));
    if (!steps.length) return;
    idx = 0; onEnd = done || null;
    layer = document.createElement('div');
    layer.className = 'mawg-layer';
    layer.innerHTML = `<div class="mawg-spot none"></div>
      <div class="mawg-guide">${mawgSvg(104)}<div class="mawg-bubble" role="dialog" aria-live="polite">
        <span class="count"></span><p></p><div class="mawg-row">
        <button type="button" class="skip">skip</button><button type="button" class="back">back</button><button type="button" class="go">next</button></div></div></div>`;
    document.body.appendChild(layer);
    layer.querySelector('.skip').onclick = finish;
    layer.querySelector('.back').onclick = () => { if (idx > 0) { idx--; show(); } };
    layer.querySelector('.go').onclick = () => { if (idx < steps.length - 1) { idx++; show(); } else finish(); };
    show();
  }

  function show() {
    const s = steps[idx], spot = layer.querySelector('.spot, .mawg-spot'), guide = layer.querySelector('.mawg-guide');
    layer.querySelector('.mawg-bubble p').textContent = s.text;
    layer.querySelector('.count').textContent = steps.length > 1 ? `${idx + 1} / ${steps.length}` : '';
    layer.querySelector('.back').style.display = idx ? '' : 'none';
    layer.querySelector('.skip').style.display = idx < steps.length - 1 ? '' : 'none';
    layer.querySelector('.go').textContent = idx < steps.length - 1 ? 'next' : (steps.length > 1 ? 'done' : 'ok');
    const el = s.target && document.querySelector(s.target);
    guide.classList.remove('top');
    if (!el) { spot.className = 'mawg-spot none'; return; }
    el.scrollIntoView({ block: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect(), pad = 6;
    spot.className = 'mawg-spot';
    Object.assign(spot.style, { left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px' });
    // Mawg and the bubble move to the top if they would cover the thing he points at
    const g = guide.getBoundingClientRect();
    if (r.bottom + pad > g.top && r.top - pad < g.bottom) guide.classList.add('top');
  }

  function close() { if (layer) { layer.remove(); layer = null; } }
  function finish() { close(); if (onEnd) onEnd(); }

  // -------------------------------------------------------------------
  // what the app uses
  // -------------------------------------------------------------------
  window.Mawg = {
    svg: mawgSvg,
    help: page => run(TOURS[page] || TOURS.start),
    welcome: () => run(TOURS.welcome, () => { state.welcomed = true; remember(); }),
  };

  // first start: welcome tour (only on the start screen, only once)
  const first = () => {
    if (state.welcomed) return;
    const onStart = !location.hash || location.hash === '#/' || location.hash === '#';
    const dlgOpen = document.getElementById('dlg') && document.getElementById('dlg').open;
    if (onStart && !dlgOpen) window.Mawg.welcome();
  };
  // let the app draw Mawg where it wants him (empty pages, backup reminder)
  if (typeof window.render === 'function') { try { window.render(); } catch (e) { /* ignore */ } }
  setTimeout(first, 500);
})();
