/*
 * Common pause and settings menu of "La salle de jeux". Same file in every game.
 * Load it BEFORE any game script, then call Salle.init(options) once.
 *
 * Salle.init({
 *   id: 'game-id',                         storage key
 *   music: true,                           show the music slider
 *   sfx: true,                             show the sound effects slider
 *   onVolume: ({ music, sfx }) => {},      values 0..1, called at init and on change
 *   difficulty: true,                      show Facile / Normal / Difficile
 *   onDifficulty: (level) => {},           'facile' | 'normal' | 'difficile'
 *   toggles: [{ label, get: () => bool, set: (bool) => {} }]   yes/no lines in the menu (e.g. collision)
 *   controls: [['Action', 'Clavier', 'Manette'], ...],
 *   onPause: () => {}, onResume: () => {},
 *   onTitle: () => {},                     optional "Retour au titre" (asks first)
 *   canTitle: () => true,                  false hides it (already on the title screen)
 *   onLeave: () => {},                     called just before leaving for the hub
 *   leaveWarning: 'text',                  what is lost when leaving
 *   canOpenByKey: () => true,              false lets Escape reach the game
 *   canOpenByPad: () => true,              false lets Start reach the game
 *   button: { top: '8px', left: '8px' },   floating button position, or false
 *   saveKeys: ['localStorage-key'],        what the save code carries ('prefix*' allowed).
 *                                          Settings, records and seen guides are always included.
 *   records: () => [['Label', 'value']]    shows "Records" in the menu
 *   guide: () => [{ title, text, at }]     3 or 4 bubbles for the current screen; shows "Comment jouer".
 *                                          at: CSS selector, element, {x,y,w,h} in viewport pixels, or a
 *                                          function returning one of these. Hidden or missing: centred.
 * });
 *
 * Guide (the game is paused through onPause / onResume while the bubbles are up):
 *   Salle.guide(steps?) -> Promise          show them now (default: options.guide())
 *   Salle.firstGuide(key = 'main', steps?) -> Promise<boolean>
 *                                           show them once per device and key, at the first real game
 *   Salle.resetGuides()                     forget what was seen: the next game shows them again
 *
 * Salle.open(), Salle.close(), Salle.isOpen(), Salle.confirm(text, opts) -> Promise<boolean>,
 * Salle.goPortal(), Salle.volume(), Salle.difficulty()
 *
 * Records, kept per game and carried by the save code:
 *   Salle.stat(name, fallback = 0)          read
 *   Salle.add(name, amount = 1)             counter, returns the new total
 *   Salle.set(name, value)                  plain value
 *   Salle.best(name, value, 'max' | 'min')  keeps the better one, true if it is a new record
 */
(function () {
  'use strict';

  const PORTAL = 'https://salle-de-jeux-louis.vercel.app';
  const LEVELS = ['facile', 'normal', 'difficile'];
  const LEVEL_NAMES = { facile: 'Facile', normal: 'Normal', difficile: 'Difficile' };

  // Keep track of audio contexts so a hidden tab goes silent.
  const contexts = [];
  const suspended = [];
  const Native = window.AudioContext || window.webkitAudioContext;
  if (Native) {
    const Tracked = class extends Native {
      constructor(...args) { super(...args); contexts.push(this); }
    };
    window.AudioContext = Tracked;
    if (window.webkitAudioContext) window.webkitAudioContext = Tracked;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      contexts.forEach((c) => { if (c.state === 'running') { suspended.push(c); c.suspend(); } });
    } else {
      suspended.splice(0).forEach((c) => c.resume());
    }
  });

  let options = { id: 'jeu', controls: [] };
  let settings = { music: 0.8, sfx: 0.8, difficulty: 'normal' };
  let root = null;
  let panel = null;
  let items = [];
  let index = 0;
  let view = null;            // null (closed) | 'menu' | 'controls' | 'records' | 'save' | 'paste' | 'confirm'
  let settling = false;       // true until pad buttons are released after closing
  let pending = null;         // resolver of the current confirm dialog
  let confirm_return = null;
  let paused = false;
  let guide_state = null;     // bubbles being shown
  let guide_root = null;

  const storage_key = () => 'salle_reglages_' + options.id;
  const records_key = () => 'salle_records_' + options.id;
  const guide_key = () => 'salle_guide_' + options.id;

  function read_records() {
    try { return JSON.parse(localStorage.getItem(records_key()) || '{}') || {}; } catch (e) { return {}; }
  }
  function stat(name, fallback = 0) {
    const value = read_records()[name];
    return value === undefined ? fallback : value;
  }
  function set_stat(name, value) {
    const all = read_records();
    all[name] = value;
    try { localStorage.setItem(records_key(), JSON.stringify(all)); } catch (e) { /* private mode */ }
    return value;
  }
  function add_stat(name, amount = 1) {
    return set_stat(name, (Number(stat(name)) || 0) + amount);
  }
  function best_stat(name, value, mode = 'max') {
    const old = stat(name, null);
    if (!Number.isFinite(value) || (old !== null && (mode === 'min' ? value >= old : value <= old))) return false;
    set_stat(name, value);
    return true;
  }

  // ----- Save code: SJ1.<game>.<base64 gzip JSON> (SJ0 when gzip is missing) -----
  function save_keys() {
    const declared = [storage_key(), records_key(), guide_key(), ...(options.saveKeys || [])];
    const wanted = (key) => declared.some((d) => (d.endsWith('*') ? key.startsWith(d.slice(0, -1)) : key === d));
    return { wanted, present: Object.keys(localStorage).filter(wanted) };
  }
  async function through(bytes, stream) {
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }
  async function export_code() {
    const data = {};
    save_keys().present.forEach((key) => { data[key] = localStorage.getItem(key); });
    let bytes = new TextEncoder().encode(JSON.stringify(data));
    let kind = 'SJ0';
    if (window.CompressionStream) { bytes = await through(bytes, new CompressionStream('gzip')); kind = 'SJ1'; }
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    return kind + '.' + options.id + '.' + btoa(binary);
  }
  async function decode(code) {
    const parts = String(code).replace(/\s+/g, '').split('.');
    if (parts.length !== 3 || !/^SJ[01]$/.test(parts[0])) throw new Error('Ce n\u2019est pas un code de sauvegarde complet.');
    if (parts[1] !== options.id) throw new Error('Ce code vient d\u2019un autre jeu : ' + parts[1] + '.');
    let data;
    try {
      let bytes = Uint8Array.from(atob(parts[2]), (c) => c.charCodeAt(0));
      if (parts[0] === 'SJ1') bytes = await through(bytes, new DecompressionStream('gzip'));
      data = JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) { throw new Error('Code abîmé ou incomplet.'); }
    const { wanted } = save_keys();
    const entries = Object.entries(data || {}).filter(([key, value]) => wanted(key) && typeof value === 'string');
    if (!entries.length) throw new Error('Ce code ne contient aucune sauvegarde.');
    return entries;
  }
  async function import_code(code) {
    let entries;
    try { entries = await decode(code); } catch (error) { note(error.message); return false; }
    const yes = await ask('Remplacer la sauvegarde de cet appareil par celle du code ?\nLe jeu redémarre ensuite.', { ok: 'Remplacer' });
    if (!yes) return false;
    const kept = new Set(entries.map(([key]) => key));
    const stale = save_keys().present.filter((key) => !kept.has(key));
    const set = Storage.prototype.setItem;
    const remove = Storage.prototype.removeItem;
    stale.forEach((key) => remove.call(localStorage, key));
    entries.forEach(([key, value]) => set.call(localStorage, key, value));
    // A game saving while the page unloads must not overwrite what was just imported.
    const frozen = new Set([...kept, ...stale]);
    Storage.prototype.setItem = function (key, value) { if (!(this === localStorage && frozen.has(key))) set.call(this, key, value); };
    window.location.reload();
    return true;
  }

  function load() {
    try { settings = { ...settings, ...JSON.parse(localStorage.getItem(storage_key()) || '{}') }; } catch (e) { /* defaults */ }
    if (!LEVELS.includes(settings.difficulty)) settings.difficulty = 'normal';
  }
  function save() {
    try { localStorage.setItem(storage_key(), JSON.stringify(settings)); } catch (e) { /* private mode */ }
  }
  function apply_volume() {
    if (options.onVolume) options.onVolume({ music: settings.music, sfx: settings.sfx });
  }

  function element(tag, class_name, text) {
    const el = document.createElement(tag);
    if (class_name) el.className = class_name;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function build() {
    if (root) return;
    const style = element('style');
    style.textContent = [
      '.sj-veil{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;background:rgba(6,6,14,.78);padding:12px;font-family:system-ui,sans-serif}',
      '.sj-veil[hidden]{display:none}',
      '.sj-panel{width:min(420px,100%);max-height:100%;overflow:auto;background:#15162b;color:#f4f0e2;border:2px solid #d9a441;border-radius:14px;padding:16px;box-shadow:0 20px 60px rgba(0,0,0,.6)}',
      '.sj-panel h2{margin:0 0 12px;text-align:center;font-size:20px;color:#f6c453}',
      '.sj-panel p{margin:0 0 14px;text-align:center;line-height:1.45;white-space:pre-line}',
      '.sj-item{display:flex;justify-content:space-between;gap:10px;width:100%;margin:6px 0;padding:10px 14px;border:1px solid #4a4c72;border-radius:9px;background:#222442;color:inherit;font:inherit;font-size:15px;cursor:pointer;text-align:left}',
      '.sj-item.sj-on{border-color:#f6c453;background:#3a3358;outline:2px solid #f6c453}',
      '.sj-value{color:#f6c453;white-space:nowrap}',
      '.sj-table{width:100%;border-collapse:collapse;font-size:13px;margin-bottom:10px}',
      '.sj-table td,.sj-table th{border-bottom:1px solid #35375a;padding:5px 4px;text-align:left;vertical-align:top}',
      '.sj-code{display:block;width:100%;box-sizing:border-box;height:96px;margin:0 0 8px;padding:8px;border:1px solid #4a4c72;border-radius:9px;background:#0e0f20;color:#f4f0e2;font:12px monospace;resize:vertical;word-break:break-all}',
      '.sj-note{min-height:1.4em;margin:4px 0;color:#f6c453;font-size:13px;text-align:center}',
      '.sj-guide{position:fixed;inset:0;z-index:2147483000;font-family:system-ui,sans-serif}',
      '.sj-spot{position:fixed;border:3px solid #f6c453;border-radius:12px;box-shadow:0 0 0 200vmax rgba(6,6,14,.66);pointer-events:none}',
      '.sj-bubble{position:fixed;box-sizing:border-box;width:min(360px,calc(100vw - 20px));max-height:calc(100vh - 20px);overflow:auto;background:#15162b;color:#f4f0e2;border:2px solid #f6c453;border-radius:14px;padding:12px 14px;box-shadow:0 14px 40px rgba(0,0,0,.6)}',
      '.sj-bubble h3{margin:0 0 6px;font-size:17px;color:#f6c453}',
      '.sj-bubble p{margin:0 0 10px;font-size:15px;line-height:1.4;white-space:pre-line}',
      '.sj-bubble .sj-row{display:flex;gap:8px;align-items:center}',
      '.sj-bubble .sj-count{margin-right:auto;font-size:13px;color:#a9a7c4}',
      '.sj-bubble .sj-item{width:auto;margin:0;padding:8px 14px}',
      '.sj-fab{position:fixed;z-index:2147482000;width:38px;height:38px;border-radius:9px;border:1px solid #d9a441;background:rgba(21,22,43,.85);color:#f6c453;font-size:17px;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}',
      '.sj-fab .sj-hint{display:none;font:700 10px sans-serif;margin-left:4px}.sj-fab.pad{width:auto;padding:0 8px}.sj-fab.pad .sj-hint{display:inline}'
    ].join('');
    document.head.appendChild(style);
    root = element('div', 'sj-veil');
    root.hidden = true;
    panel = element('div', 'sj-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    root.appendChild(panel);
    document.body.appendChild(root);
    guide_root = element('div', 'sj-guide');
    guide_root.hidden = true;
    guide_root.style.display = 'none';
    document.body.appendChild(guide_root);
    // Clicks and touches inside the menu or the guide must not reach the game underneath.
    ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend'].forEach((type) => {
      [root, guide_root].forEach((layer) => layer.addEventListener(type, (event) => event.stopPropagation()));
    });
  }

  function highlight() {
    items.forEach((item, i) => item.el.classList.toggle('sj-on', i === index));
    if (items[index]) items[index].el.scrollIntoView({ block: 'nearest' });
  }

  function add_item(label, handlers, value) {
    const el = element('button', 'sj-item');
    el.type = 'button';
    el.appendChild(element('span', '', label));
    const shown = element('span', 'sj-value', value ? value() : '');
    el.appendChild(shown);
    const item = {
      el,
      press: handlers.press || (() => handlers.shift && handlers.shift(1, true)),
      shift: handlers.shift || null,
      refresh: () => { shown.textContent = value ? value() : ''; }
    };
    const position = items.length;
    el.addEventListener('click', (event) => {
      index = position;
      highlight();
      // A click on the left half of a slider lowers it, on the right half raises it.
      if (item.shift && event.clientX) {
        const box = el.getBoundingClientRect();
        item.shift(event.clientX < box.left + box.width / 2 ? -1 : 1, false);
        item.refresh();
      } else {
        item.press();
        item.refresh();
      }
    });
    items.push(item);
    panel.appendChild(el);
  }

  function volume_item(label, key) {
    add_item(label, {
      shift: (step, wrap) => {
        let next = Math.round(settings[key] * 5) + step;
        if (next > 5) next = wrap ? 0 : 5;
        if (next < 0) next = 0;
        settings[key] = next / 5;
        save();
        apply_volume();
      }
    }, () => '◀ ' + Math.round(settings[key] * 100) + ' % ▶');
  }

  function note(message) {
    const line = panel.querySelector('.sj-note');
    if (line) line.textContent = message;
  }
  function add_note() {
    panel.appendChild(element('div', 'sj-note'));
  }
  function code_box(value) {
    let box = panel.querySelector('.sj-code');
    if (!box) {
      box = element('textarea', 'sj-code');
      box.spellcheck = false;
      box.setAttribute('aria-label', 'Code de sauvegarde');
      panel.insertBefore(box, panel.querySelector('.sj-item'));
    }
    box.value = value;
    return box;
  }

  async function copy_code() {
    const code = await export_code();
    try {
      await navigator.clipboard.writeText(code);
      note('Code copié. Colle-le sur l\u2019autre appareil.');
    } catch (e) {
      code_box(code).select();
      note('Copie ce code à la main, en entier.');
    }
  }
  async function download_code() {
    const link = element('a');
    link.href = URL.createObjectURL(new Blob([await export_code()], { type: 'text/plain' }));
    link.download = 'sauvegarde-' + options.id + '-' + new Date().toISOString().slice(0, 10) + '.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    note('Fichier téléchargé.');
  }
  function pick_file() {
    const input = element('input');
    input.type = 'file';
    input.accept = '.txt,text/plain';
    input.addEventListener('change', () => {
      if (input.files[0]) input.files[0].text().then(import_code);
    });
    input.click();
  }

  function add_table(rows) {
    const table = element('table', 'sj-table');
    rows.forEach((row, i) => {
      const line = element('tr');
      row.forEach((cell) => line.appendChild(element(i || !rows.head ? 'td' : 'th', '', String(cell))));
      table.appendChild(line);
    });
    panel.appendChild(table);
  }

  function render(next_view) {
    view = next_view;
    panel.textContent = '';
    items = [];
    index = 0;
    if (view === 'menu') {
      panel.appendChild(element('h2', '', 'Pause'));
      add_item('Reprendre', { press: close });
      if (options.guide) add_item('Comment jouer', { press: () => run_guide() });
      if (options.music) volume_item('Musique', 'music');
      if (options.sfx) volume_item('Bruitages', 'sfx');
      if (options.difficulty) {
        add_item('Difficulté', {
          shift: (step) => {
            const at = (LEVELS.indexOf(settings.difficulty) + step + LEVELS.length) % LEVELS.length;
            settings.difficulty = LEVELS[at];
            save();
            if (options.onDifficulty) options.onDifficulty(settings.difficulty);
          }
        }, () => '◀ ' + LEVEL_NAMES[settings.difficulty] + ' ▶');
      }
      (options.toggles || []).forEach((t) => {
        add_item(t.label, { press: () => { t.set(!t.get()); } }, () => (t.get() ? 'oui' : 'non'));
      });
      if (window.SalleIntro) {
        add_item('Écrans d’ouverture', { press: () => window.SalleIntro.set(!window.SalleIntro.enabled()) },
          () => (window.SalleIntro.enabled() ? 'oui' : 'non'));
      }
      if (document.documentElement.requestFullscreen) {
        add_item('Plein écran', {
          press: () => {
            if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
            else document.documentElement.requestFullscreen().catch(() => {});
          }
        });
      }
      if (options.records) add_item('Records', { press: () => render('records') });
      add_item('Sauvegarde', { press: () => render('save') });
      if (options.controls && options.controls.length) add_item('Commandes', { press: () => render('controls') });
      if (options.onTitle && (!options.canTitle || options.canTitle())) {
        add_item('Retour au titre', {
          press: () => ask('Revenir au titre ?\n' + (options.leaveWarning || 'La partie en cours sera interrompue.'), { ok: 'Revenir au titre' })
            .then((yes) => { if (yes) { close(); options.onTitle(); } })
        });
      }
      add_item('Salle de jeux', { press: go_portal });
    } else if (view === 'controls') {
      panel.appendChild(element('h2', '', 'Commandes'));
      const rows = [['Action', 'Clavier', 'Manette'], ...options.controls];
      rows.head = true;
      add_table(rows);
      add_item('Retour', { press: () => render('menu') });
    } else if (view === 'records') {
      panel.appendChild(element('h2', '', 'Records'));
      const rows = options.records();
      if (rows.length) add_table(rows);
      else panel.appendChild(element('p', '', 'Aucun record pour le moment.'));
      add_item('Retour', { press: () => render('menu') });
    } else if (view === 'save') {
      panel.appendChild(element('h2', '', 'Sauvegarde'));
      panel.appendChild(element('p', '', 'Pour passer d\u2019un appareil à l\u2019autre.'));
      add_item('Copier mon code', { press: copy_code });
      add_item('Télécharger en fichier', { press: download_code });
      add_item('Coller un code', { press: () => render('paste') });
      add_item('Importer un fichier', { press: pick_file });
      add_item('Retour', { press: () => render('menu') });
      add_note();
    } else if (view === 'paste') {
      panel.appendChild(element('h2', '', 'Coller un code'));
      add_item('Importer ce code', { press: () => import_code(panel.querySelector('.sj-code').value) });
      add_item('Retour', { press: () => render('save') });
      add_note();
      code_box('').focus();
    }
    highlight();
  }

  function show() {
    build();
    root.hidden = false;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function open() {
    if (view) return;
    show();
    paused = true;
    if (options.onPause) options.onPause();
    render('menu');
  }

  function hide() {
    view = null;
    root.hidden = true;
    settling = read_pad().any;
  }

  function close() {
    if (!view) return;
    if (view === 'guide') { end_guide(); return; }
    if (view === 'confirm') { answer(false); return; }
    hide();
    if (paused) {
      paused = false;
      if (options.onResume) options.onResume();
    }
  }

  // Confirm dialog usable with mouse, touch, keyboard and gamepad.
  function ask(text, opts) {
    const labels = { ok: 'Oui', cancel: 'Annuler', ...(opts || {}) };
    if (pending) answer(false);
    if (view === 'guide') end_guide();
    confirm_return = view === 'confirm' ? confirm_return : view;
    show();
    view = 'confirm';
    panel.textContent = '';
    items = [];
    index = 0;
    panel.appendChild(element('p', '', text));
    add_item(labels.cancel, { press: () => answer(false) });
    add_item(labels.ok, { press: () => answer(true) });
    highlight();
    return new Promise((resolve) => { pending = resolve; });
  }

  function answer(value) {
    const resolve = pending;
    pending = null;
    if (confirm_return) render(confirm_return);
    else hide();
    confirm_return = null;
    if (resolve) resolve(value);
  }

  // ----- Guide: a few bubbles over the real screen -----
  function target_box(at) {
    let value = typeof at === 'function' ? at() : at;
    if (typeof value === 'string') value = Array.from(document.querySelectorAll(value)).find((el) => el.getClientRects().length) || null;
    if (!value) return null;
    if (value.getBoundingClientRect) {
      if (!value.getClientRects().length || getComputedStyle(value).visibility === 'hidden') return null;
      let box = value.getBoundingClientRect();
      if (box.bottom < 20 || box.top > innerHeight - 20) {
        value.scrollIntoView({ block: 'center' });
        box = value.getBoundingClientRect();
      }
      value = { x: box.left, y: box.top, w: box.width, h: box.height };
    }
    const left = Math.max(4, value.x - 6);
    const top = Math.max(4, value.y - 6);
    const right = Math.min(innerWidth - 4, value.x + value.w + 6);
    const bottom = Math.min(innerHeight - 4, value.y + value.h + 6);
    return right - left > 8 && bottom - top > 8 ? { left, top, right, bottom } : null;
  }

  function place_guide() {
    if (!guide_state) return;
    const { spot, bubble, steps, at } = guide_state;
    const box = target_box(steps[at].at);
    const width = bubble.offsetWidth;
    const height = bubble.offsetHeight;
    const gap = 12;
    const clamp = (value, max) => Math.max(10, Math.min(value, max - 10));
    let x = (innerWidth - width) / 2;
    let y = (innerHeight - height) / 2;
    if (box) {
      Object.assign(spot.style, { left: box.left + 'px', top: box.top + 'px', width: (box.right - box.left - 6) + 'px', height: (box.bottom - box.top - 6) + 'px', borderColor: '#f6c453' });
      const middle = (box.left + box.right) / 2 - width / 2;
      if (innerHeight - box.bottom >= height + gap + 10) { x = middle; y = box.bottom + gap; }
      else if (box.top >= height + gap + 10) { x = middle; y = box.top - gap - height; }
      else if (innerWidth - box.right >= width + gap + 10) { x = box.right + gap; y = (box.top + box.bottom - height) / 2; }
      else if (box.left >= width + gap + 10) { x = box.left - gap - width; y = (box.top + box.bottom - height) / 2; }
      else { x = middle; y = (box.top + box.bottom) / 2 > innerHeight / 2 ? 10 : innerHeight - height - 10; }
    } else {
      Object.assign(spot.style, { left: '50%', top: '50%', width: '0px', height: '0px', borderColor: 'transparent' });
    }
    bubble.style.left = clamp(x, innerWidth - width) + 'px';
    bubble.style.top = clamp(y, innerHeight - height) + 'px';
  }
  window.addEventListener('resize', place_guide);
  window.addEventListener('scroll', place_guide, true);

  function draw_guide() {
    const { steps, at } = guide_state;
    const step = steps[at];
    const spot = element('div', 'sj-spot');
    const bubble = element('div', 'sj-bubble');
    bubble.setAttribute('role', 'dialog');
    bubble.setAttribute('aria-modal', 'true');
    if (step.title) bubble.appendChild(element('h3', '', step.title));
    bubble.appendChild(element('p', '', step.text));
    const row = element('div', 'sj-row');
    row.appendChild(element('span', 'sj-count', (at + 1) + ' / ' + steps.length));
    bubble.appendChild(row);
    guide_root.textContent = '';
    guide_root.append(spot, bubble);
    Object.assign(guide_state, { spot, bubble });
    items = [];
    const button = (label, action) => {
      const el = element('button', 'sj-item', label);
      el.type = 'button';
      const position = items.length;
      // A touch that started the game must not also press a button of the first bubble.
      el.addEventListener('click', () => { if (performance.now() - guide_state.since > 300) { index = position; action(); } });
      row.appendChild(el);
      items.push({ el, press: action, shift: null, refresh: () => {} });
    };
    const last = at === steps.length - 1;
    if (!last) button('Passer', end_guide);
    button(last ? 'C\u2019est parti !' : 'Suivant', last ? end_guide : () => { guide_state.at += 1; draw_guide(); });
    index = items.length - 1;
    highlight();
    place_guide();
  }

  function run_guide(steps) {
    const list = (steps || (options.guide ? options.guide() : [])).filter((s) => s && s.text);
    if (!list.length || guide_state || view === 'confirm') return Promise.resolve(false);
    build();
    if (view) { view = null; root.hidden = true; }
    if (!paused) {
      paused = true;
      if (options.onPause) options.onPause();
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    view = 'guide';
    guide_root.hidden = false;
    guide_root.style.display = '';
    held = read_pad().any;
    return new Promise((resolve) => {
      guide_state = { steps: list, at: 0, since: performance.now(), resolve };
      draw_guide();
      // The game may still be laying out its screen.
      requestAnimationFrame(() => requestAnimationFrame(place_guide));
    });
  }

  function end_guide() {
    if (!guide_state) return;
    const resolve = guide_state.resolve;
    guide_state = null;
    guide_root.hidden = true;
    guide_root.style.display = 'none';
    guide_root.textContent = '';
    view = null;
    settling = read_pad().any;
    if (paused) {
      paused = false;
      if (options.onResume) options.onResume();
    }
    resolve(true);
  }

  function first_guide(key = 'main', steps) {
    let seen = {};
    try { seen = JSON.parse(localStorage.getItem(guide_key()) || '{}') || {}; } catch (e) { /* start over */ }
    if (seen[key] || view) return Promise.resolve(false);
    return run_guide(steps).then((shown) => {
      if (shown) {
        seen[key] = 1;
        try { localStorage.setItem(guide_key(), JSON.stringify(seen)); } catch (e) { /* private mode */ }
      }
      return shown;
    });
  }

  function go_portal() {
    const was_open = Boolean(view);
    if (!was_open && options.onPause) options.onPause();
    ask('Quitter le jeu pour revenir à la salle de jeux ?\n' + (options.leaveWarning || 'La partie en cours sera interrompue.'),
      { ok: 'Quitter le jeu', cancel: 'Rester' })
      .then((yes) => {
        if (yes) {
          if (options.onLeave) options.onLeave();
          window.location.href = PORTAL;
        } else if (!was_open && options.onResume) {
          options.onResume();
        }
      });
  }

  function move(step) {
    index = (index + step + items.length) % items.length;
    highlight();
  }
  function adjust(step) {
    const item = items[index];
    if (!item) return;
    if (item.shift) { item.shift(step, false); item.refresh(); }
    else if (view === 'confirm' || view === 'guide') move(step);
  }
  function press() {
    const item = items[index];
    if (item) { item.press(); item.refresh(); }
  }
  function back() {
    if (view === 'confirm') answer(false);
    else if (view === 'guide') end_guide();
    else if (view === 'paste') render('save');
    else if (view === 'controls' || view === 'records' || view === 'save') render('menu');
    else close();
  }

  // Registered first, in the capture phase: while open, the game sees no key press.
  window.addEventListener('keydown', (event) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target && event.target.tagName) || '');
    if (!view) {
      if (event.code === 'Escape' && !event.repeat && !typing && (!options.canOpenByKey || options.canOpenByKey())) {
        event.preventDefault();
        event.stopImmediatePropagation();
        open();
      }
      return;
    }
    event.stopImmediatePropagation();
    // Typing and pasting in the save code box keeps its normal behaviour.
    if (typing && event.target.classList.contains('sj-code')) {
      if (event.code === 'Escape') { event.preventDefault(); event.target.blur(); back(); }
      return;
    }
    if (event.code === 'Tab' || event.code === 'F5' || event.code === 'F12' || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (event.code === 'ArrowUp' || event.code === 'KeyW') move(-1);
    else if (event.code === 'ArrowDown' || event.code === 'KeyS') move(1);
    else if (event.code === 'ArrowLeft' || event.code === 'KeyA') adjust(-1);
    else if (event.code === 'ArrowRight' || event.code === 'KeyD') adjust(1);
    else if (event.repeat) return;
    else if (event.code === 'Enter' || event.code === 'NumpadEnter' || event.code === 'Space') press();
    else if (event.code === 'Escape' || event.code === 'Backspace') back();
  }, true);

  function read_pad() {
    const state = { any: false, up: false, down: false, left: false, right: false, ok: false, back: false, start: false };
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()) : [];
    pads.forEach((pad) => {
      if (!pad || !pad.connected) return;
      const held = (i) => Boolean(pad.buttons[i] && pad.buttons[i].pressed);
      state.up = state.up || held(12) || pad.axes[1] < -0.55;
      state.down = state.down || held(13) || pad.axes[1] > 0.55;
      state.left = state.left || held(14) || pad.axes[0] < -0.55;
      state.right = state.right || held(15) || pad.axes[0] > 0.55;
      state.ok = state.ok || held(0);
      state.back = state.back || held(1);
      state.start = state.start || held(9);
      state.any = state.any || pad.buttons.some((b) => b.pressed);
    });
    return state;
  }

  let previous = null;
  let held = false;           // ignore the pad until the button that started the game is released
  function poll() {
    requestAnimationFrame(poll);
    const now = read_pad();
    const before = previous || now;
    previous = now;
    const pressed = (key) => now[key] && !before[key];
    if (settling && !now.any) settling = false;
    if (!view) {
      if (!settling && pressed('start') && (!options.canOpenByPad || options.canOpenByPad())) open();
      return;
    }
    if (held) { held = now.any; return; }
    if (pressed('up')) move(-1);
    if (pressed('down')) move(1);
    if (pressed('left')) adjust(-1);
    if (pressed('right')) adjust(1);
    if (pressed('ok')) press();
    else if (pressed('back')) back();
    else if (pressed('start')) close();
  }
  requestAnimationFrame(poll);

  function init(user_options) {
    options = { controls: [], music: false, sfx: false, ...user_options };
    load();
    build();
    if (options.button !== false) {
      const fab = element('button', 'sj-fab');
      // Inline icon: the pause glyph is missing from some system fonts.
      fab.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg><span class="sj-hint">Start</span>';
      fab.type = 'button';
      fab.title = 'Pause et réglages (Échap, ou Start à la manette)';
      fab.setAttribute('aria-label', 'Pause et réglages');
      Object.assign(fab.style, options.button || { top: '8px', left: '8px' });
      ['pointerdown', 'mousedown', 'touchstart'].forEach((type) => fab.addEventListener(type, (e) => e.stopPropagation()));
      fab.addEventListener('click', (event) => { event.stopPropagation(); open(); });
      document.body.appendChild(fab);
      const mark_pad = () => {
        const has = (navigator.getGamepads ? Array.from(navigator.getGamepads()) : []).some((p) => p && p.connected);
        fab.classList.toggle('pad', has);
      };
      window.addEventListener('gamepadconnected', mark_pad);
      window.addEventListener('gamepaddisconnected', mark_pad);
      mark_pad();
    }
    apply_volume();
    if (options.difficulty && options.onDifficulty) options.onDifficulty(settings.difficulty);
  }

  window.Salle = {
    init,
    open,
    close,
    isOpen: () => Boolean(view) || settling,
    confirm: ask,
    goPortal: go_portal,
    guide: run_guide,
    firstGuide: first_guide,
    resetGuides: () => { try { localStorage.removeItem(guide_key()); } catch (e) { /* private mode */ } },
    volume: () => ({ music: settings.music, sfx: settings.sfx }),
    difficulty: () => settings.difficulty,
    stat,
    add: add_stat,
    set: set_stat,
    best: best_stat
  };
})();
