/* Shared picker for a person's OpenVibe Link machines. Pages provide a signed-in
 * Network token through OpenVibeNavbar and may declare data-needs for filtering. */
(function (root) {
  'use strict';
  // BEGIN network origin policy (scripts/build-network-origin.js)
  function ovIsLocalPage(scope = globalThis) {
      const location = scope.location || (scope.window && scope.window.location);
      const host = String(location && (location.hostname || '')).toLowerCase().replace(/\.$/, '');
      return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1' || host.endsWith('.test') || host.endsWith('.localhost');
  }
  function ovNetworkUrl(input, scope = globalThis) {
      if (!ovIsLocalPage(scope)) return input;
      const raw = typeof input === 'string' ? input : input && (input.url || input.href);
      // Do not rewrite other services, explicitly configured development endpoints, or relative requests.
      if (typeof raw !== 'string' || !/^(?:https?:)?\/\/openvibe\.network(?::\d+)?(?:[/?#]|$)/i.test(raw)) return input;
      const location = scope.location || scope.window.location;
      const doc = scope.document || (scope.window && scope.window.document);
      const html = doc && doc.documentElement;
      const named = (html && typeof html.getAttribute === 'function' && html.getAttribute('data-ov-network')) || scope.OV_NETWORK_ORIGIN;
      if (typeof named !== 'string' || !named.trim()) return null;
      try {
          const base = new URL(named.trim(), location.href || location.origin);
          if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return null;
          const asked = new URL(raw, location.href || location.origin);
          const next = base.origin + base.pathname.replace(/\/+$/, '') + asked.pathname + asked.search + asked.hash;
          if (typeof input === 'string') return next;
          if (typeof Request === 'function' && input instanceof Request) return new Request(next, input);
          return new URL(next);
      } catch { return null; }
  }
  function ovConfigureNetwork(value, scope = globalThis) {
      if (!ovIsLocalPage(scope) || typeof value !== 'string' || !value.trim() || scope.OV_NETWORK_ORIGIN) return false;
      const doc = scope.document || (scope.window && scope.window.document);
      if (doc && doc.documentElement && doc.documentElement.getAttribute && doc.documentElement.getAttribute('data-ov-network')) return false;
      try {
          const location = scope.location || scope.window.location;
          const base = new URL(value.trim(), location.href || location.origin);
          if (!/^https?:$/.test(base.protocol) || base.username || base.password || /(^|\.)openvibe\.network$/i.test(base.hostname)) return false;
          scope.OV_NETWORK_ORIGIN = base.origin + base.pathname.replace(/\/+$/, '');
          return true;
      } catch { return false; }
  }
  function ovNetworkFetch(fetcher, input, ...args) {
      const url = ovNetworkUrl(input);
      if (url === null) return Promise.reject(new TypeError('Network unavailable on this local page'));
      return fetcher(url, ...args);
  }
  function ovNetworkBeacon(input, ...args) {
      const url = ovNetworkUrl(input);
      return url !== null && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function'
          ? navigator.sendBeacon(url, ...args) : false;
  }
  function ovNetworkAsset(input) {
      // Static shared files are available on a local fixture's own /shared path.
      return ovIsLocalPage() && typeof input === 'string' && input.startsWith('https://openvibe.network/shared/')
          ? input.slice('https://openvibe.network'.length) : input;
  }
  const fetch = typeof globalThis.fetch === 'function' ? (...args) => ovNetworkFetch((...xs) => globalThis.fetch(...xs), ...args) : undefined;
  // END network origin policy
  const CSS_REV = { 'machines.css': '20294525f39c' };
  // 12-16 (the Stage editor's strict style-src): the look is a stylesheet beside this script, never an injected <style>.
  const CSS_SELF = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  function cssLink(id, file, rev, d) {
      d = d || (typeof document !== 'undefined' ? document : null);
      if (!d) return null;
      const have = d.getElementById(id);
      if (have) return have;
      const l = d.createElement('link'); l.id = id; l.rel = 'stylesheet';
      const at = /^(https?:\/\/[^?#]*\/)/.exec(CSS_SELF);
      l.href = (at ? at[1] : '/shared/') + file + (rev ? '?v=' + rev : '');
      (d.head || d.documentElement).appendChild(l);
      return l;
  }


  function safe(value) { return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
  function canRun(machine) {
    const roles = Array.isArray(machine.roles) ? machine.roles : [];
    return roles.map((role) => ({ 'codes.worker': 'coding jobs', 'desks.host': 'browser desks', 'ai.host': 'your AI models', 'bot.robot': 'robot controls' }[role] || role)).join(', ') || 'Link connection';
  }
  function needsMachine(machine, needs) {
    if (!needs) return true;
    const roles = Array.isArray(machine.roles) ? machine.roles : [];
    const map = { desktop: ['desks.host'], browser: ['desks.host'], models: ['ai.host'], worker: ['codes.worker'] };
    return (map[needs] || [needs]).some((role) => roles.includes(role));
  }
  function sessionToken() {
    try { const nav = root.OpenVibeNavbar; return nav && nav.session && nav.session.token || null; } catch (_) { return null; }
  }
  const svg = (d) => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const G = {
    pc: svg('<rect x="3" y="4.5" width="18" height="12" rx="2.5"/><path d="M8.5 20h7M12 16.5V20"/>'),
    phone: svg('<rect x="7" y="2.5" width="10" height="19" rx="3"/><path d="M10.5 18h3"/>'),
    auto: svg('<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>'),
    plus: svg('<path d="M12 5.5v13M5.5 12h13"/>'),
    lock: svg('<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
    off: svg('<path d="M4 4l16 16M8.6 8.7A6.5 6.5 0 0 0 5.5 12M18.5 12a6.5 6.5 0 0 0-5-6.3M2.5 9a12 12 0 0 1 3-2.3M21.5 9a12 12 0 0 0-6-3.4M12 18.5v.01"/>'),
    node: svg('<rect x="4" y="4" width="16" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/><path d="M8 7.5h.01M8 16.5h.01M12 7.5h4M12 16.5h4"/>'),
  };
  // Places the site itself offers beside the person's own computers (plan new 269: a shared node with its free
  // minutes left), from data-offers (a JSON list) or options.offers: { id, name, sub?, badge?, held? }. A held offer
  // is shown but cannot be chosen (its minutes are used up today). Anything malformed is left out, never guessed.
  function offersFrom(value) {
    let list = value;
    if (typeof list === 'string') { try { list = JSON.parse(list); } catch (_) { return []; } }
    if (!Array.isArray(list)) return [];
    const seen = new Set();
    return list.filter((o) => o && typeof o.id === 'string' && o.id && o.id.length <= 200 && typeof o.name === 'string' && o.name.trim() && !seen.has(o.id) && seen.add(o.id))
      .slice(0, 4)
      .map((o) => ({ id: o.id, name: o.name.trim().slice(0, 80), sub: typeof o.sub === 'string' ? o.sub.slice(0, 120) : '', badge: typeof o.badge === 'string' ? o.badge.slice(0, 40) : '', held: o.held === true }));
  }
  // "2026-11-10T08:14:00Z" → "3 h ago": when a computer was last seen, as a person would say it.
  function ago(iso) {
    const t = Date.parse(iso); if (!isFinite(t)) return String(iso || '');
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 2) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24); return d < 30 ? `${d} ${d === 1 ? 'day' : 'days'} ago` : new Date(t).toISOString().slice(0, 10);
  }
  function styles() { cssLink('ovmc-style', 'machines.css', CSS_REV['machines.css'], root.document); }
  function mount(host, options) {
    styles();
    options = options || {};
    if (!host) throw new TypeError('A machine picker host is required');
    const needs = options.needs || host.getAttribute('data-needs') || '';
    const inputName = options.name || host.getAttribute('data-name') || 'machine';
    const autoLabel = options.autoLabel || host.getAttribute('data-auto-label') || '';
    const principalName = options.principalName || host.getAttribute('data-principal-name') || '';
    let principalValue = host.getAttribute('data-principal-value') || '';
    let selected = options.value || host.getAttribute('data-value') || (host.querySelector('input[type="hidden"]') || {}).value || '';
    let machines = [];
    // True once Link has answered with the person's computers: before that (loading, signed out, unreachable) an id
    // could still be one of their own, so nothing is let go on a guess.
    let listed = false;
    let offers = offersFrom(options.offers || host.getAttribute('data-offers'));
    let state = 'loading';
    const addUrl = (options.addUrl || host.getAttribute('data-add-url') || 'https://openvibe.link/add-computer');
    function paint() {
      const hidden = host.querySelector('input[type="hidden"]');
      let value = hidden ? hidden.value : selected;
      // A held offer cannot be chosen, so it is never the form's choice either: chosen before its minutes ran out, or
      // named by data-value, it is let go (to Auto, or nothing) and the page hears the change. A computer of the
      // person's own with the same id still wins, so this waits for their list (review of #1107: an own computer named
      // by data-value was let go before the list came back).
      const dropped = listed && value && offers.some((o) => o.held && o.id === value) && !machines.some((m) => m.id === value);
      if (dropped) { selected = ''; value = ''; principalValue = ''; }
      let html = '';
      const row = (id, checked, glyph, name, meta, sub, cls, held) => `<li class="ovk-row ovmc-row${cls || ''}"><label class="ovk-row--static"><input type="radio" name="${safe(inputName)}__choice" value="${safe(id)}"${checked ? ' checked' : ''}${held ? ' disabled' : ''}><span class="ovmc-ic" aria-hidden="true">${glyph}</span><span class="ovk-row-main"><span class="ovk-row-top"><strong>${safe(name)}</strong>${meta}</span>${sub ? `<span class="ovk-row-sub"><span>${safe(sub)}</span></span>` : ''}</span><span class="ovmc-tick" aria-hidden="true"></span></label></li>`;
      const auto = (checked) => (autoLabel ? row('', checked, G.auto, autoLabel, '', 'OpenVibe picks where it runs') : '');
      // A computer of the person's own with the same id wins: an offer never stands in for one.
      const offerRows = () => offers.filter((o) => !machines.some((m) => m.id === o.id)).map((o) => row(o.id, o.id === value, G.node, o.name,
        o.badge ? `<span class="ovk-row-meta ovmc-badge${o.held ? ' is-held' : ''}">${safe(o.badge)}</span>` : '', o.sub, ` ovmc-offer${o.held ? ' is-off' : ''}`, o.held)).join('');
      const note = (glyph, text) => `<p class="ovmc-note" role="status"><span class="ovmc-ic" aria-hidden="true">${glyph}</span><span>${text}</span></p>`;
      if (state === 'loading') html = '<p class="ovmc-wait" role="status"><span>Loading your Link computers…</span><i></i><i></i></p>';
      else if (state === 'signed-out') html = note(G.lock, 'Sign in to choose a computer.');
      else if (state === 'unreachable') html = note(G.off, 'Link could not be reached. Your current choice is kept.');
      else if (!machines.length) html = note(G.pc, needs ? 'None of your computers can run this yet.' : 'You have no computers on Link yet.') + ((autoLabel || offers.length) ? `<ul class="ovk-list ovmc-list">${auto(!offers.some((o) => o.id === value))}${offerRows()}</ul>` : '');
      else {
        html = '<ul class="ovk-list ovmc-list">' + auto(!value) + machines.map((m) => {
          const system = m.system || m.os || m.kind || 'Link computer';
          const meta = `<span class="ovk-row-meta ovmc-state${m.online ? ' is-on' : ''}">${m.online ? 'Online' : (m.last_seen_at ? `Seen ${safe(ago(m.last_seen_at))}` : 'Offline')}</span>`;
          return row(m.id, m.id === value, /phone|android|ios/i.test(system) ? G.phone : G.pc, m.name || m.id, meta, `${system} · Can run: ${canRun(m)}`, m.online ? '' : ' is-off');
        }).join('') + offerRows() + '</ul>';
      }
      html += `<p class="ovmc-add"><a class="ovk-btn ovk-btn--quiet" href="${safe(addUrl)}?return_to=${encodeURIComponent(location.href)}"><span class="ovmc-ic" aria-hidden="true">${G.plus}</span><span><b>Add a computer</b><small>Through OpenVibe Link, once, for every site</small></span></a></p>`;
      host.classList.add('ovmc');
      host.innerHTML = html;
      // No computer can run this and nothing picks for the person (12-11, UI note #473: Party said so and still made
      // Start the party its main button): the form's submit rests, quiet, and Add a computer is the action. It wakes
      // again when a computer appears.
      const none = !['loading', 'signed-out', 'unreachable'].includes(state) && !machines.length && !autoLabel && !offers.some((o) => !o.held);
      host.dataset.state = state === 'loading' ? 'loading' : (state === 'signed-out' || state === 'unreachable') ? state : machines.length ? 'ready' : 'none';
      const form = typeof host.closest === 'function' ? host.closest('form') : null;
      if (form) {
        form.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"]').forEach((btn) => {
          if (none) { if (!btn.disabled) { btn.disabled = true; btn.setAttribute('data-ovmc-held', ''); btn.classList.add('is-quiet'); } }
          else if (btn.hasAttribute('data-ovmc-held')) { btn.disabled = false; btn.removeAttribute('data-ovmc-held'); btn.classList.remove('is-quiet'); }
        });
      }
      const addBtn = host.querySelector('.ovmc-add a');
      if (addBtn && none) { addBtn.classList.remove('ovk-btn--quiet'); addBtn.classList.add('ovk-btn--primary'); }
      let hiddenInput = host.querySelector('input[type="hidden"]');
      if (!hiddenInput) { hiddenInput = document.createElement('input'); hiddenInput.type = 'hidden'; host.appendChild(hiddenInput); }
      hiddenInput.name = inputName; hiddenInput.value = selected;
      host.value = selected;
      if (principalName) {
        let principal = host.querySelector('input[type="hidden"][data-machine-principal]');
        if (!principal) { principal = document.createElement('input'); principal.type = 'hidden'; principal.setAttribute('data-machine-principal', ''); host.appendChild(principal); }
        principal.name = principalName;
        principal.value = (machines.find((m) => m.id === selected) || {}).principal_id || principalValue;
      }
      host.querySelectorAll('input[type="radio"]').forEach((radio) => radio.addEventListener('change', () => {
        if (!radio.checked) return;
        selected = radio.value; hiddenInput.value = selected;
        host.value = selected;
        const chosen = machines.find((m) => m.id === selected);
        if (principalName) {
          const principal = host.querySelector('input[type="hidden"][data-machine-principal]');
          principalValue = chosen && chosen.principal_id || '';
          if (principal) principal.value = principalValue;
        }
        host.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { id: selected, machine: chosen || null, offer: chosen ? null : (offers.find((o) => o.id === selected) || null) } }));
      }));
      if (dropped) host.dispatchEvent(new CustomEvent('change', { bubbles: true, detail: { id: '', machine: null, offer: null } }));
    }
    let waited = false;
    async function load() {
      const token = options.getToken ? await options.getToken() : sessionToken();
      // 4.261.0 (the owner's shot of openvibe.actor/you: "Sign in to choose a computer" while signed in): the bar resolves
      // the person a moment after the page, so a picker that asked first waits for it (its auth event, then a few
      // tries) before saying "Sign in".
      if (!token) {
        if (!waited) {
          waited = true; state = 'loading'; paint();
          const again = () => { document.removeEventListener('openvibe-navbar-auth', again); clearTimeout(timer); load(); };
          document.addEventListener('openvibe-navbar-auth', again);
          let tries = 0;
          const poll = () => { if (sessionToken() || ++tries > 16) again(); else timer = setTimeout(poll, 250); };
          let timer = setTimeout(poll, 250);
          return;
        }
        state = 'signed-out'; paint(); return;
      }
      state = 'loading'; paint();
      try {
        const api = options.apiBase || host.getAttribute('data-api-base') || 'https://openvibe.network';
        const response = await ovNetworkFetch(options.fetch || fetch, `${api.replace(/\/$/, '')}/api/v1/machines`, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' }, credentials: 'omit' });
        if (!response.ok) throw new Error(`Link returned ${response.status}`);
        const data = await response.json();
        machines = (Array.isArray(data.machines) ? data.machines : []).filter((m) => m && typeof m.id === 'string' && needsMachine(m, needs));
        listed = true;
        state = 'ready';
      } catch (_) { state = 'unreachable'; }
      paint();
    }
    // A page that learns its offers late (a fetch after the page) sets data-offers again, or calls setOffers.
    if (typeof MutationObserver === 'function' && !options.offers) {
      new MutationObserver(() => { offers = offersFrom(host.getAttribute('data-offers')); paint(); }).observe(host, { attributes: true, attributeFilter: ['data-offers'] });
    }
    paint(); load();
    return { reload: load, get value() { return selected; }, setValue(id) { selected = String(id || ''); paint(); }, setOffers(list) { offers = offersFrom(list); paint(); } };
  }
  root.OpenVibeMachines = { mount, needsMachine, canRun, offersFrom };
  if (root.document) root.document.querySelectorAll('[data-ov-machines]').forEach((host) => mount(host));
  if (typeof module === 'object' && module.exports) module.exports = root.OpenVibeMachines;
})(typeof window !== 'undefined' ? window : globalThis);
