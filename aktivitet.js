// Hjälp med aktivitetsrapporten (Mina sidor → Aktivitetsrapportera).
// Visar de jobb du markerat som ansökta i kartoteket för en månad, och fyller i formuläret "Sökta jobb" åt dig.
// Tillägget sparar eller skickar aldrig något själv: du väljer yrkesroll och ort i listorna, kontrollerar
// uppgifterna och trycker på Spara och Kontrollera och skicka in. All data stannar i webbläsaren.
(function () {
  'use strict';
  const api = (typeof browser !== 'undefined' && browser.storage) ? browser : ((typeof chrome !== 'undefined' && chrome.storage) ? chrome : null);
  if (!api || window.top !== window.self) return;
  const ROUTE = '/for-arbetssokande/mina-sidor/aktivitetsrapportera';
  const CARDS_KEY = 'pb_kartotek', DONE_KEY = 'pb_aktivitet_done';
  const FORM = '#soktjobb';

  let enabled = true, cards = [], done = {}, host = null, root = null, month = '', manual = false, lastSig = '', fillingId = '', msg = '', collapsed = false, chips = [];

  const pad = (n) => String(n).padStart(2, '0');
  const monthKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1);
  const monthLabel = (k) => { try { const l = new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, 1).toLocaleDateString('sv-SE', { month: 'long', year: 'numeric' }); return l.charAt(0).toUpperCase() + l.slice(1); } catch { return k; } };
  const recentMonths = () => { const out = [], t = new Date(); for (let i = 0; i < 5; i++) out.push(monthKey(new Date(t.getFullYear(), t.getMonth() - i, 1))); return out; };
  const formDate = () => document.querySelector(FORM + '-aktivitetsdatum, #soktjobb-aktivitetsdatum');
  function autoMonth() {
    const fd = formDate();
    if (fd && /^\d{4}-\d{2}/.test(fd.getAttribute('min') || '')) return fd.getAttribute('min').slice(0, 7);
    const t = new Date(), prev = monthKey(new Date(t.getFullYear(), t.getMonth() - 1, 1)), cur = monthKey(t);
    // Utan öppet formulär: förra månaden, men finns inga ansökta jobb där och några denna månad visas denna månad
    const has = (k) => cards.some((c) => c && !c.example && typeof c.applied === 'string' && c.applied.slice(0, 7) === k);
    return (!has(prev) && has(cur)) ? cur : prev;
  }

  /* ---------- data ---------- */
  async function load() {
    try {
      const r = await api.storage.local.get({ [CARDS_KEY]: [], [DONE_KEY]: {}, enabled: true });
      cards = Array.isArray(r[CARDS_KEY]) ? r[CARDS_KEY] : []; done = r[DONE_KEY] && typeof r[DONE_KEY] === 'object' ? r[DONE_KEY] : {}; enabled = r.enabled !== false;
    } catch {}
  }
  const saveDone = () => { try { api.storage.local.set({ [DONE_KEY]: done }); } catch {} };
  try {
    api.storage.onChanged.addListener((ch, area) => {
      if (area !== 'local') return;
      if (ch[CARDS_KEY] || ch[DONE_KEY] || ch.enabled) load().then(render);
    });
  } catch {}
  const monthCards = () => cards.filter((c) => c && !c.example && typeof c.applied === 'string' && c.applied.slice(0, 7) === month)
    .sort((a, b) => String(a.applied).localeCompare(String(b.applied)));

  /* ---------- ifyllning ---------- */
  const firstPart = (s, re) => String(s || '').split(re)[0].trim();
  function setText(input, text) {
    const max = Number(input.getAttribute('maxlength')) || 0;
    if (max && text.length > max) text = text.slice(0, max);
    input.focus();
    try { input.select(); } catch {}
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch {}
    if (!ok || input.value !== text) {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      set.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function setDate(input, iso) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    input.focus();
    set.call(input, iso);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  const isMob = () => typeof matchMedia === 'function' && (matchMedia('(max-width:800px)').matches || matchMedia('(pointer:coarse) and (max-height:600px)').matches);
  function fill(c) {
    const form = document.querySelector(FORM);
    if (!form) { msg = 'Öppna först Lägg till aktiviteter → Sökta jobb, så fylls formuläret i.'; render(); return; }
    const need = [];
    const role = form.querySelector('#soktjobb-soktTjanst-search'), emp = form.querySelector('#soktjobb-arbetsgivare'), ort = form.querySelector('#soktjobb-ort'), dat = form.querySelector('#soktjobb-aktivitetsdatum');
    if (emp) setText(emp, String(c.company || '').trim());
    if (dat && c.applied) {
      const mn = dat.getAttribute('min'), mx = dat.getAttribute('max');
      setDate(dat, c.applied);
      if ((mn && c.applied < mn) || (mx && c.applied > mx)) need.push('datumet ligger utanför månaden som formuläret tillåter');
    }
    // Omfattning, om kortet säger det
    const h = String(c.hours || '');
    const want = /deltid/i.test(h) ? 'DELTID' : (/heltid/i.test(h) ? 'HELTID' : (/timm|behov/i.test(h) ? 'NAGRA_TIMMAR' : ''));
    const radio = want && form.querySelector('input[type=radio][value="' + want + '"]');
    if (radio) radio.click(); else need.push('omfattning');
    if (ort) setText(ort, firstPart(c.place, / · /));
    // Yrkesroll: bara grundordet (före snedstreck och komma), så att listan visar alla inriktningar och du väljer själv.
    // Är yrket flera (Vård/Arbetshandledare/...) kan du klicka på ett av orden i panelen för att söka på det i stället.
    const occParts = String(c.occupation || '').split('/').map((x) => firstPart(x, /,/)).filter(Boolean);
    chips = occParts.filter((x, i) => occParts.indexOf(x) === i);
    if (role) setText(role, occParts[0] || firstPart(c.title, /\s[-–—|]\s|[,/(|]/));
    fillingId = String(c.id);
    msg = 'Ifyllt för ' + (c.company || 'jobbet') + '. Välj yrkesroll (och inriktning) och ort i listorna'+(c.occupation ? '' : ' (yrket saknas på kortet, så rubriken användes)') + (need.length ? ', och kontrollera ' + need.join(', ') : '') + '. Kontrollera uppgifterna och tryck på Spara.';
    render();
    if (role) { role.scrollIntoView({ block: 'center' }); }
    flash(form);
  }
  // Formuläret blinkar en gång så att man ser att det fyllts i på nytt
  function flash(f) {
    try { f.animate([{ backgroundColor: 'rgba(46,190,100,.6)', outline: '4px solid rgba(30,160,80,.9)' }, { backgroundColor: 'rgba(46,190,100,0)', outline: '4px solid rgba(30,160,80,0)' }], { duration: 900, easing: 'ease-out' }); } catch {}
  }
  // Efter Spara: försvinner formuläret eller töms datumet har aktiviteten sparats
  document.addEventListener('submit', (e) => {
    if (!e.target || e.target.id !== 'soktjobb' || !fillingId) return;
    const id = fillingId;
    setTimeout(() => {
      const d = formDate();
      if (!document.querySelector(FORM) || !d || !d.value) { done[id] = new Date().toISOString().slice(0, 10); saveDone(); fillingId = ''; msg = 'Sparad. Välj nästa jobb i listan.'; render(); }
    }, 2000);
  }, true);

  /* ---------- panel ---------- */
  const CSS = ':host{all:initial}*{box-sizing:border-box}.p{position:fixed;right:16px;top:90px;width:340px;max-height:72vh;display:flex;flex-direction:column;background:#fff;color:#1b2330;border:1px solid #cdd5df;border-radius:10px;box-shadow:0 6px 24px rgba(0,0,0,.2);font:13px/1.35 "Open Sans",system-ui,sans-serif;z-index:2147483000}'
    + '.h{display:flex;align-items:center;gap:8px;padding:9px 12px;background:#0b2b66;color:#fff;border-radius:9px 9px 0 0;cursor:pointer;font-weight:600}.h span{flex:1}.b{overflow:auto;padding:10px 12px}'
    + 'select{font:inherit;padding:3px 6px;margin:0 0 8px}.m{margin:0 0 8px;padding:7px 9px;background:#e8f1fb;border-radius:6px}.r{display:flex;gap:8px;align-items:flex-start;padding:7px 0;border-top:1px solid #e3e8ee}'
    + '.r .t{flex:1;min-width:0}.r b{display:block;overflow-wrap:anywhere}.r small{color:#55616f;display:block;overflow-wrap:anywhere}.r.d .t{opacity:.6}.k{font-size:11px;color:#1a7a3a;font-weight:600}'
    + '.p.m{left:10px;right:10px;top:10px;bottom:auto;width:auto;max-height:46vh;border-radius:14px}.p.m .h{border-radius:13px 13px 0 0;padding:12px 14px}.p.m button{padding:7px 12px}.p.m .pk{max-height:30vh}.p.m select{padding:6px}'
    + 'button{font:inherit;cursor:pointer;border:1px solid #0b2b66;background:#0b2b66;color:#fff;border-radius:6px;padding:3px 9px}button.s{background:#fff;color:#0b2b66}button:disabled{opacity:.5;cursor:default}.f{display:flex;gap:6px;margin:0 0 8px;flex-wrap:wrap}.e{color:#55616f}';
  function ensureHost() {
    if (host && host.isConnected) return;
    host = document.createElement('div'); host.id = 'pb-aktivitet';
    root = host.attachShadow({ mode: 'open' });
    (document.body || document.documentElement).appendChild(host);
  }
  function el(tag, props, kids) {
    const n = document.createElement(tag);
    if (props) Object.keys(props).forEach((k) => { if (k === 'text') n.textContent = props[k]; else if (k === 'class') n.className = props[k]; else if (k.slice(0, 2) === 'on') n.addEventListener(k.slice(2), props[k]); else n.setAttribute(k, props[k]); });
    (kids || []).forEach((x) => n.appendChild(x));
    return n;
  }
  function render() {
    if (!enabled || !location.pathname.startsWith(ROUTE)) { if (host) { host.remove(); host = null; } return; }
    ensureHost();
    if (!manual) month = autoMonth();
    const list = monthCards(), formOpen = !!document.querySelector(FORM);
    const sig = JSON.stringify([month, list.map((c) => [c.id, c.title, c.company, c.applied, done[c.id]]), formOpen, msg, collapsed, Array.from(checkedOff), chips]);
    if (sig === lastSig && root.firstChild) return;
    lastSig = sig;
    root.textContent = '';
    root.appendChild(el('style', { text: CSS }));
    const todoN = list.filter((c) => !done[c.id]).length;
    const head = el('div', { class: 'h', onclick: () => { collapsed = !collapsed; render(); } }, [el('span', { text: isMob() ? 'Ansökta jobb: ' + todoN + ' kvar att lägga in' : 'Platsbanken Improved: ansökta jobb' }), el('span', { text: collapsed ? '▾' : '▴', style: 'flex:none' })]);
    const p = el('div', { class: 'p' + (isMob() ? ' m' : '') }, [head]);
    if (collapsed && isMob() && formOpen && msg) {
      const pk = el('div', { class: 'b pk' });
      if (msg) pk.appendChild(el('div', { class: 'm', text: msg }));
      p.appendChild(pk);
    }
    if (!collapsed) {
      const body = el('div', { class: 'b' });
      const sel = el('select', { onchange: (e) => { month = e.target.value; manual = true; render(); } });
      recentMonths().concat(month && recentMonths().indexOf(month) < 0 ? [month] : []).forEach((k) => { const o = el('option', { value: k, text: monthLabel(k) }); if (k === month) o.selected = true; sel.appendChild(o); });
      body.appendChild(sel);
      if (msg) body.appendChild(el('div', { class: 'm', text: msg }));
      if (!formOpen) body.appendChild(el('div', { class: 'm', text: 'Öppna Lägg till aktiviteter → Sökta jobb för att kunna fylla i formuläret.' }));
      if (!list.length) body.appendChild(el('div', { class: 'e', text: 'Inga jobb markerade som ansökta i ' + monthLabel(month) + '.' }));
      list.forEach((c) => {
        const isDone = !!done[c.id], off = checkedOff.has(String(c.id));
        const cb = el('input', { type: 'checkbox', title: 'Ta med' }); cb.checked = !off && !isDone;
        cb.addEventListener('change', () => { if (cb.checked) checkedOff.delete(String(c.id)); else checkedOff.add(String(c.id)); render(); });
        const t = el('div', { class: 't' }, [
          el('b', { text: c.title || '(utan titel)' }),
          el('small', { text: [c.company, firstPart(c.place, / · /), c.applied].filter(Boolean).join(' · ') })
        ]);
        if (isDone) t.appendChild(el('span', { class: 'k', text: 'Sparad ' + done[c.id] + ' ', title: 'Klicka för att ångra markeringen', onclick: () => { delete done[c.id]; saveDone(); render(); } }));
        const row = el('div', { class: 'r' + (isDone ? ' d' : '') }, [cb, t, el('button', { class: 's', text: 'Fyll i', disabled: formOpen ? null : 'disabled', onclick: () => fill(c) })]);
        if (!formOpen) row.lastChild.setAttribute('disabled', 'disabled'); else row.lastChild.removeAttribute('disabled');
        body.appendChild(row);
      });
      body.appendChild(el('div', { class: 'e', style: 'margin-top:8px', text: 'Tillägget fyller bara i. Du kontrollerar och sparar själv, och skickar in rapporten själv.' }));
      p.appendChild(body);
    }
    root.appendChild(p);
  }
  const checkedOff = new Set();

  load().then(() => { collapsed = isMob(); render(); setInterval(() => { render(); }, 1000); });
})();
