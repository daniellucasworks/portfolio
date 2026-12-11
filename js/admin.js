/* =====================================================================
   admin.js  -  dein privater Admin-Bereich (admin.html)

   Was er macht:
   - Du meldest dich mit einem GitHub-Token an (siehe ADMIN-ANLEITUNG.md).
   - Er liest data/content.js aus deinem Repository (Werke, Leistungen).
   - Du änderst Werke und Leistungen in Formularen. Du schreibst nur Deutsch,
     Englisch und Französisch kann er automatisch übersetzen (MyMemory) oder du
     füllst sie in den Tabs selbst aus.
   - "Veröffentlichen" schreibt alles in EINEM Commit nach GitHub. Danach
     baut GitHub Pages die Seite neu (1 bis 2 Minuten).
   Neue Bilder werden im Browser in WebP (max. 1600 px) umgewandelt und richtig benannt.
   ===================================================================== */
(function () {
  'use strict';

  var SITE = window.SITE || {};
  var TR = window.TRANSLATIONS || { de: {} };
  var GH = SITE.github || { owner: '', repo: '', branch: '' };
  var API = 'https://api.github.com';
  var MAX_SIDE = 1600;                       // längste Bildseite in Pixel
  var KNOWN_SOCIAL = ['instagram', 'behance', 'deviantart', 'artstation', 'etsy', 'kofi', 'patreon',
                      'tiktok', 'youtube', 'pinterest', 'threads', 'facebook', 'x', 'linkedin', 'discord'];
  var SOCIAL_NAMES = { instagram: 'Instagram', behance: 'Behance', deviantart: 'DeviantArt', artstation: 'ArtStation',
    etsy: 'Etsy', kofi: 'Ko-fi', patreon: 'Patreon', tiktok: 'TikTok', youtube: 'YouTube', pinterest: 'Pinterest',
    threads: 'Threads', facebook: 'Facebook', x: 'X', linkedin: 'LinkedIn', discord: 'Discord' };
  var LANGS = ['de', 'fr', 'en'];
  var LANG_NAMES = { de: 'Deutsch', en: 'English', fr: 'Français' };

  var st = {
    token: '', branch: '', content: null, orig: null, contentSha: '',
    existing: {},        // Dateien, die schon im Repo liegen: { 'images/portfolio/x.webp': true }
    newFiles: {},        // neue/ersetzte Dateien: { pfad: Blob }
    delFiles: {},        // zu löschende Dateien: { pfad: true }
    urls: {},            // Vorschau-Adressen neuer Dateien
    tab: 'portfolio', filter: 'all', dirty: false,
    q: '', sort: 'site', page: 1, svcView: 'blocks', svcFilter: 'all',
    // Entwürfe: welcher Editor offen ist (zum Wiederherstellen), Startwerte des Editors,
    // Sperre bis zur Entscheidung "Weitermachen/Verwerfen", gibt es einen Entwurf auf GitHub?
    editorRef: null, editorInit: null, draftHold: false, remoteDraft: false,
    edImgs: [], edImgInit: null   // Bilderlisten im offenen Editor (für Entwürfe)
  };

  /* ------------------------------ kleine Helfer ------------------------------ */
  function $(id) { return document.getElementById(id); }
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') e.className = attrs[k];
      else if (k === 'text') e.textContent = attrs[k];
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
      else if (attrs[k] !== false && attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function toast(msg, kind) {
    var t = el('div', { class: 'toast ' + (kind || ''), text: msg });
    $('toasts').appendChild(t);
    setTimeout(function () { t.remove(); }, kind === 'err' ? 9000 : 4500);
  }
  function isHttp(u) { return /^https?:\/\/\S+$/i.test(u || ''); }
  function emptyL() { return { de: '', fr: '', en: '' }; }
  function lget(o, l) { return (o && o[l]) || ''; }
  function catName(id) {
    var own = (st.content.categories || []).filter(function (c) { return c.id === id; })[0];
    if (own) return own.label.de || id;
    return TR.de['cat.' + id] || id.charAt(0).toUpperCase() + id.slice(1);
  }
  function allCats() {
    var ids = (st.content.categories || []).map(function (c) { return c.id; });
    (SITE.categories || []).forEach(function (c) { if (ids.indexOf(c) === -1) ids.push(c); });
    return ids;
  }
  function svcCatName(id) {
    var own = (st.content.serviceCategories || []).filter(function (c) { return c.id === id; })[0];
    return own ? (own.label.de || id) : '';
  }
  var PER_PAGE = 12, MAX_EXAMPLES = 6;
  function setDirty(v) {
    st.dirty = v;
    $('publish').hidden = !v;
    var n = Object.keys(st.newFiles).length, d = Object.keys(st.delFiles).length;
    $('publish-info').textContent = 'Ungespeicherte Änderungen' + (n || d ? ' (' + n + ' Bild(er) neu, ' + d + ' gelöscht)' : '');
    scheduleDraftSave();
  }
  window.addEventListener('beforeunload', function (e) { if (st.dirty) { e.preventDefault(); e.returnValue = ''; } });

  /* ------------------------------ GitHub-Zugriff ------------------------------ */
  async function gh(path, opts) {
    opts = opts || {};
    var res = await fetch(API + path, {
      method: opts.method || 'GET',
      headers: {
        'Authorization': 'Bearer ' + st.token,
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'Content-Type': 'application/json'
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
    if (!res.ok) {
      var msg = '';
      try { msg = (await res.json()).message || ''; } catch (e) {}
      var err = new Error('GitHub ' + res.status + (msg ? ': ' + msg : ''));
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  function repoPath(rest) { return '/repos/' + GH.owner + '/' + GH.repo + rest; }
  function b64ToText(b64) {
    var bin = atob(b64.replace(/\s/g, ''));
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }
  function textToB64(text) {
    var bytes = new TextEncoder().encode(text), bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }
  function blobToB64(blob) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1]); };
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }
  function parseContent(text) {
    var a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b < 0) throw new Error('data/content.js hat ein unerwartetes Format.');
    return JSON.parse(text.slice(a, b + 1));
  }
  function serializeContent(obj) {
    return '/* data/content.js - wird vom Admin (admin.html) geschrieben. Nicht von Hand bearbeiten, ausser du weisst, was du tust. */\n' +
           'window.CONTENT = ' + JSON.stringify(obj, null, 2) + ';\n';
  }
  function registerExisting(content) {
    st.existing = {};
    var sl = content.slots || {};
    ['hero', 'about'].forEach(function (k) { if (sl[k]) st.existing['images/' + sl[k]] = true; });
    (sl.manga || []).forEach(function (f) { st.existing['images/' + f] = true; });
    (content.testimonials || []).forEach(function (q) {
      (q.images || []).forEach(function (f) { st.existing['images/' + f] = true; });
      if (q.avatar) st.existing['images/' + q.avatar] = true;
    });
    (content.works || []).forEach(function (w) {
      st.existing['images/portfolio/' + w.file] = true;
      (w.images || []).forEach(function (f) { st.existing['images/portfolio/' + f] = true; });
    });
  }

  /* ------------------------------ Anmeldung ------------------------------ */
  async function login(token, remember) {
    st.token = token.trim();
    var repo = await gh(repoPath(''));
    if (repo.permissions && repo.permissions.push === false) {
      throw new Error('Dieser Token darf nicht ins Repository schreiben (Contents: Read and write fehlt).');
    }
    st.branch = GH.branch || repo.default_branch || 'main';
    var who = '';
    try { who = (await gh('/user')).login; } catch (e) { who = GH.owner; }
    var f = await gh(repoPath('/contents/data/content.js?ref=' + encodeURIComponent(st.branch)));
    st.contentSha = f.sha;
    st.content = parseContent(b64ToText(f.content));
    st.content.categories = st.content.categories || [];
    // Standard-Kategorien aus translations.js in die Liste übernehmen, damit Namen und Reihenfolge im Admin änderbar sind
    (SITE.categories || []).forEach(function (id) {
      if (st.content.categories.some(function (c) { return c.id === id; })) return;
      var lab = {}; LANGS.forEach(function (l) { lab[l] = (TR[l] && TR[l]['cat.' + id]) || id.charAt(0).toUpperCase() + id.slice(1); });
      st.content.categories.push({ id: id, label: lab });
    });
    st.content.serviceCategories = st.content.serviceCategories || [];
    st.content.works = st.content.works || [];
    st.content.services = st.content.services || [];
    st.content.texts = st.content.texts || {};
    st.content.watermarked = st.content.watermarked || {};
    st.content.noWatermarkFiles = st.content.noWatermarkFiles || {};   // einzelne Fotos ohne Wasserzeichen (z. B. Mockups)   // { 'portfolio/x.webp': true } = hat schon ein Wasserzeichen
    st.content.testimonials = st.content.testimonials || [];
    st.content.extras = st.content.extras || {};
    if (!st.content.slots) st.content.slots = await detectSlots();
    st.orig = clone(st.content);
    registerExisting(st.content);
    try {
      localStorage.removeItem('dlw-admin-token'); sessionStorage.removeItem('dlw-admin-token');
      (remember ? localStorage : sessionStorage).setItem('dlw-admin-token', st.token);
    } catch (e) {}
    $('who').textContent = who + ' · ' + GH.owner + '/' + GH.repo;
    $('login').hidden = true; $('app').hidden = false;
    render();
    checkDrafts();
  }
  // Welche Bilder für Startbild, Über mich und Manga schon im Repo liegen (falls content.js noch keine Liste hat)
  async function detectSlots() {
    var slots = { hero: null, about: null, manga: [] };
    try {
      var list = await gh(repoPath('/contents/images?ref=' + encodeURIComponent(st.branch)));
      var names = list.filter(function (f) { return f.type === 'file'; }).map(function (f) { return f.name; });
      var exts = ['webp', 'jpg', 'jpeg', 'png'];
      function find(base) { for (var i = 0; i < exts.length; i++) { if (names.indexOf(base + '.' + exts[i]) !== -1) return base + '.' + exts[i]; } return null; }
      slots.hero = find('hero'); slots.about = find('about');
      for (var n = 1; n <= (SITE.maxManga || 6); n++) { var f = find('manga-' + pad(n)); if (!f) break; slots.manga.push(f); }
    } catch (e) { /* Standard: nichts erkannt */ }
    return slots;
  }

  function logout() {
    try { localStorage.removeItem('dlw-admin-token'); sessionStorage.removeItem('dlw-admin-token'); } catch (e) {}
    location.reload();
  }

  /* ------------------------------ Übersetzung ------------------------------ */
  function decodeEntities(s) { var t = document.createElement('textarea'); t.innerHTML = s; return t.value; }
  async function mm(q, to) {
    var url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(q) + '&langpair=de|' + to +
              (SITE.translateEmail ? '&de=' + encodeURIComponent(SITE.translateEmail) : '');
    var res = await fetch(url);
    if (!res.ok) throw new Error('Übersetzungsdienst nicht erreichbar (' + res.status + ')');
    var j = await res.json();
    if (Number(j.responseStatus) !== 200) throw new Error(j.responseDetails || 'Übersetzung nicht möglich (Tageslimit erreicht?)');
    return decodeEntities(j.responseData.translatedText || '');
  }
  // lange Zeilen in Sätze zerlegen (Dienst erlaubt ca. 500 Zeichen pro Anfrage)
  async function trLine(line, to) {
    if (!line.trim()) return line;
    var lead = line.match(/^\s*/)[0], trail = line.match(/\s*$/)[0], core = line.trim();
    var chunks = core.length <= 450 ? [core] : (core.match(/[^.!?]+[.!?]*\s*/g) || [core]);
    var packed = [], cur = '';
    chunks.forEach(function (c) { if ((cur + c).length > 450 && cur) { packed.push(cur); cur = c; } else cur += c; });
    if (cur) packed.push(cur);
    var out = [];
    for (var i = 0; i < packed.length; i++) out.push((await mm(packed[i].trim(), to)));
    return lead + out.join(' ') + trail;
  }
  async function translateText(text, to) {
    if (!text || !text.trim()) return '';
    // Links [Text](https://...) bleiben erhalten, nur der Text darin wird übersetzt
    var parts = text.split(/(\[[^\]]+\]\(https?:\/\/[^\s)]+\))/);
    var out = '';
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], m = p.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (m) { out += '[' + (await mm(m[1], to)) + '](' + m[2] + ')'; continue; }
      var lines = p.split('\n');
      for (var j = 0; j < lines.length; j++) lines[j] = await trLine(lines[j], to);
      out += lines.join('\n');
    }
    return out;
  }

  /* ------------------------------ Bild umwandeln ------------------------------ */
  /* ------------------------------ Wasserzeichen ------------------------------
     Wird fest ins Bild gerechnet (nur Portfolio-Werke). Einstellung im Tab Portfolio:
     'corner' = vollständiges Logo unten rechts, 'full' = zusätzlich gross und dezent in der Mitte, 'off' = keins.
     Weiss oder Schwarz je nach Helligkeit der Bildstelle. */
  function wmStyle() { var v = st.content && st.content.watermark; return v === 'off' || v === 'full' ? v : 'corner'; }
  // Vollständiges Logo (Zeichen + DANIEL LUCAS WORKS, Schrift als Formen) in Weiss und Schwarz
  var wmLogos = null;
  function loadWmLogos() {
    if (wmLogos) return wmLogos;
    function load(src) {
      return new Promise(function (res) { var im = new Image(); im.onload = function () { res(im); }; im.onerror = function () { res(null); }; im.src = src; });
    }
    wmLogos = Promise.all([load('images/watermark-white.svg'), load('images/watermark-black.svg')])
      .then(function (r) { return { white: r[0], black: r[1] }; });
    return wmLogos;
  }
  // mittlere Helligkeit (0–255) eines Bildbereichs
  function areaLuma(ctx, x, y, w, h) {
    try {
      var d = ctx.getImageData(Math.max(0, Math.round(x)), Math.max(0, Math.round(y)), Math.max(1, Math.round(w)), Math.max(1, Math.round(h))).data;
      var sum = 0, n = 0;
      for (var i = 0; i < d.length; i += 16) { sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
      return n ? sum / n : 0;
    } catch (e) { return 0; }
  }
  async function drawWatermark(ctx, w, h, style) {
    if (style === 'off') return;
    var logos = await loadWmLogos();
    if (!logos.white || !logos.black) return;
    var ratio = logos.white.naturalWidth / logos.white.naturalHeight || (1014 / 1229);
    var m = Math.min(w, h);
    ctx.save();
    if (style === 'full') {   // gross und dezent in der Mitte
      var bh = m * 0.72, bw = bh * ratio;
      var bx = (w - bw) / 2, by = (h - bh) / 2;
      var light = areaLuma(ctx, bx, by, bw, bh) > 140;
      ctx.globalAlpha = 0.12;
      ctx.drawImage(light ? logos.black : logos.white, bx, by, bw, bh);
    }
    // Ecke unten rechts
    var lh = Math.max(56, m * 0.17), lw = lh * ratio, pad = Math.round(m * 0.03);
    var x = w - pad - lw, y = h - pad - lh;
    var lightCorner = areaLuma(ctx, x, y, lw, lh) > 150;
    ctx.globalAlpha = lightCorner ? 0.55 : 0.7;
    ctx.shadowColor = lightCorner ? 'rgba(255,255,255,0.5)' : 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = Math.round(lh * 0.06);
    ctx.drawImage(lightCorner ? logos.black : logos.white, x, y, lw, lh);
    ctx.restore();
  }

  async function processImage(file, withWatermark) {
    var bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await createImageBitmap(file); }
    var scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
    var w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    var cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    cv.getContext('2d').drawImage(bmp, 0, 0, w, h);
    if (withWatermark) await drawWatermark(cv.getContext('2d'), w, h, wmStyle());
    var q = 0.82, blob;
    for (var i = 0; i < 5; i++) {
      blob = await new Promise(function (r) { cv.toBlob(r, 'image/webp', q); });
      if (!blob) throw new Error('Dieser Browser kann kein WebP erzeugen.');
      if (blob.size <= 450 * 1024) break;
      q -= 0.08;
    }
    return blob;
  }

  /* ------------------------------ Feld mit Sprach-Tabs ------------------------------
     Zeigt Deutsch gross und darunter Tabs für English und Français.
     get(l) / set(l, text, auto) lesen und setzen die Werte. */
  function langField(label, value, opt) {
    opt = opt || {};
    value = value || emptyL();
    var inputs = {}, auto = {}, active = 'en';
    var root = el('div', { class: 'a-field' });
    root.appendChild(el('label', { text: label }));
    function mk(l) {
      var i = el(opt.multiline ? 'textarea' : 'input', opt.multiline ? {} : { type: 'text' });
      i.value = value[l] || '';
      i.placeholder = LANG_NAMES[l];
      i.addEventListener('input', function () { auto[l] = false; note(); });
      inputs[l] = i; return i;
    }
    root.appendChild(mk('de'));
    var tabs = el('div', { class: 'a-ltabs', role: 'tablist' });
    var noteEl = el('p', { class: 'a-auto' });
    ['en', 'fr'].forEach(function (l) {
      var b = el('button', { type: 'button', role: 'tab', text: LANG_NAMES[l], 'aria-selected': l === active ? 'true' : 'false',
        onclick: function () { active = l; show(); } });
      b.dataset.l = l; tabs.appendChild(b);
    });
    root.appendChild(tabs);
    root.appendChild(mk('en')); root.appendChild(mk('fr'));
    root.appendChild(noteEl);
    if (opt.hint) root.appendChild(el('p', { class: 'a-hint', text: opt.hint }));
    function show() {
      ['en', 'fr'].forEach(function (l) { inputs[l].hidden = l !== active; });
      tabs.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.l === active)); });
      note();
    }
    function note() { noteEl.textContent = auto[active] ? 'Automatisch übersetzt – bitte kurz prüfen.' : ''; }
    show();
    return {
      root: root,
      get: function (l) { return inputs[l].value.trim(); },
      getAll: function () { return { de: inputs.de.value.trim(), fr: inputs.fr.value.trim(), en: inputs.en.value.trim() }; },
      set: function (l, text, isAuto) { inputs[l].value = text; auto[l] = !!isAuto; note(); },
      isAuto: function (l) { return !!auto[l]; }
    };
  }

  // Alle Sprachfelder eines Formulars aus dem Deutschen übersetzen
  async function translateFields(fields, overwrite, btn) {
    var jobs = 0, fail = '';
    btn.disabled = true;
    var old = btn.textContent; btn.textContent = 'Übersetze …';
    try {
      for (var f = 0; f < fields.length; f++) {
        var fld = fields[f], de = fld.get('de');
        if (!de) continue;
        for (var k = 0; k < 2; k++) {
          var l = ['en', 'fr'][k];
          var has = !!fld.get(l);
          if (has && !fld.isAuto(l) && !overwrite) continue;
          try { fld.set(l, await translateText(de, l), true); jobs++; }
          catch (e) { fail = e.message; }
        }
      }
    } finally { btn.disabled = false; btn.textContent = old; }
    if (fail) toast('Übersetzen hat nicht überall geklappt: ' + fail + ' Du kannst EN/FR in den Tabs selbst eintragen.', 'err');
    else if (jobs) toast('Übersetzt. Bitte EN und FR kurz prüfen (Tabs).', 'ok');
    else toast('Nichts zu übersetzen (alles schon ausgefüllt). Mit „überschreiben“ wird neu übersetzt.');
  }

  function translateBar(fields) {
    var over = el('input', { type: 'checkbox', id: 'ow' });
    var btn = el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Aus Deutsch übersetzen (EN + FR)',
      onclick: function () { translateFields(fields, over.checked, btn); } });
    return el('div', { class: 'a-section' }, [
      el('h3', { text: 'Übersetzung' }),
      el('p', { class: 'a-hint', text: 'Schreib nur Deutsch. EN und FR füllt der Knopf vor (kostenloser Dienst, nicht perfekt). Schon ausgefüllte Übersetzungen bleiben stehen: Hast du den deutschen Text geändert, setze den Haken „überschreiben“. Alles lässt sich in den Tabs ändern.' }),
      el('div', { class: 'a-toolbar' }, [btn, el('label', { class: 'check', for: 'ow' }, [over, 'vorhandene Übersetzungen überschreiben'])])
    ]);
  }

  /* ------------------------------ Seite zeichnen ------------------------------ */
  function render() {
    document.querySelectorAll('.a-tabs button').forEach(function (b) { b.setAttribute('aria-selected', String(b.dataset.tab === st.tab)); });
    var cur = document.querySelector('.a-tabs button[data-tab="' + st.tab + '"]');
    $('a-current').textContent = cur ? cur.textContent : '';
    var p = $('panel'); p.textContent = '';
    if (st.tab === 'portfolio') renderPortfolio(p); else if (st.tab === 'services') renderServices(p);
    else if (st.tab === 'extras') renderExtras(p); else renderPage(p);
  }

  function thumbUrl(path) { return st.urls[path] || path; }

  function norm(x) { return (x || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }
  function workTitleAny(w) { return LANGS.map(function (l) { return lget(w.title, l); }).join(' '); }

  function pager(p, total, pages) {
    if (pages <= 1) return;
    var bar = el('div', { class: 'a-pager' }, [
      el('button', { type: 'button', class: 'btn btn-outline btn-small', text: '‹ Zurück', disabled: st.page <= 1, onclick: function () { st.page--; render(); window.scrollTo(0, 0); } }),
      el('span', { text: 'Seite ' + st.page + ' von ' + pages + ' · ' + total + ' Treffer' }),
      el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Weiter ›', disabled: st.page >= pages, onclick: function () { st.page++; render(); window.scrollTo(0, 0); } })
    ]);
    p.appendChild(bar);
  }

  // Bilder der Werke ohne Wasserzeichen (Titelbild + Zusatzbilder)
  function filesWithoutWatermark() {
    var out = [];
    st.content.works.forEach(function (w) {
      if (w.noWatermark) return;   // für dieses Werk ganz ausgeschaltet (z. B. nur Fotos/Mockups)
      [w.file].concat(w.images || []).forEach(function (f) {
        // jede Datei nur einmal (manche Bilder gehören zu zwei Werken), sonst gäbe es ein doppeltes Wasserzeichen
        if (f && !st.content.watermarked['portfolio/' + f] && !st.content.noWatermarkFiles['portfolio/' + f] && out.indexOf(f) === -1) out.push(f);
      });
    });
    return out;
  }
  // Wasserzeichen entfernen = Version von GitHub zurückholen, die VOR dem Wasserzeichen gespeichert war.
  // Ältere Einträge (true) haben kein Datum: vor dem 11.12.2026 13:55 UTC gab es noch keine Wasserzeichen.
  var WM_FIRST_DAY = '2026-12-11T13:55:12Z';
  async function originalBeforeWatermark(key) {
    var entry = st.content.watermarked[key];
    if (entry && entry.upload) throw new Error('mit Wasserzeichen hochgeladen, auf GitHub gibt es keine Version ohne');
    var cutoff = (entry && entry.at) || WM_FIRST_DAY;
    var path = 'images/' + key;
    var commits = await gh(repoPath('/commits?path=' + encPath(path) + '&sha=' + encodeURIComponent(st.branch) + '&per_page=50'));
    commits = commits || [];
    // Wurde die Datei seit dem Wasserzeichen mehr als einmal gespeichert (z. B. mit ⟳ ersetzt),
    // wäre die alte Version ein anderes Bild -> lieber nichts tun.
    var after = commits.filter(function (c) { return c.commit.committer.date >= cutoff; });
    if (after.length > 1) throw new Error('wurde danach nochmal ersetzt, die alte Version wäre ein anderes Bild');
    var before = commits.filter(function (c) { return c.commit.committer.date < cutoff; })[0];
    if (!before) throw new Error('keine ältere Version ohne Wasserzeichen gefunden');
    var f = await gh(repoPath('/contents/' + encPath(path) + '?ref=' + before.sha));
    var b64 = f.content;
    if (!b64) b64 = (await gh(repoPath('/git/blobs/' + f.sha))).content;
    return b64ToBlob(b64, path);
  }

  // Auswahl pro Foto: alle Bilder aller Werke, jedes mit eigenem Häkchen.
  // Bilder mit schon eingerechnetem Wasserzeichen werden angezeigt, lassen sich aber nicht mehr abwählen.
  function openWatermarkPicker() {
    st.editorRef = null;
    var wm = st.content.watermarked, off = st.content.noWatermarkFiles;
    openEditor(function (d) {
      d.appendChild(el('h2', { text: 'Wasserzeichen auf bestehende Fotos' }));
      d.appendChild(el('p', { class: 'a-hint', text: 'Jedes Foto hat ein eigenes Häkchen: angehakt = bekommt ein Wasserzeichen. Fotos und Mockups einfach abwählen. Bei Fotos, die schon eins haben: Häkchen weg = Wasserzeichen entfernen (die Version von vorher wird von GitHub zurückgeholt). Deine Auswahl merkt sich der Admin.' }));
      var checks = [], seen = {};
      var list = el('div', { class: 'a-wm-works' });
      st.content.works.forEach(function (w) {
        var files = [w.file].concat(w.images || []).filter(function (f) { if (!f || seen[f]) return false; seen[f] = true; return true; });
        if (!files.length) return;
        var row = el('div', { class: 'a-wm-pick' });
        var mine = [];
        files.forEach(function (f, i) {
          var key = 'portfolio/' + f, done = !!wm[key];
          var c = el('input', { type: 'checkbox' });
          c.checked = done || !(off[key] || w.noWatermark);
          var label = el('span', { text: ' ' + (done ? 'hat Wasserzeichen' : (i === 0 ? 'Titelbild' : 'Bild ' + (i + 1))) });
          var item = el('label', { class: 'a-wm-item' + (done ? ' is-done' : '') }, [
            el('img', { src: thumbUrl('images/' + key), alt: '', loading: 'lazy' }),
            el('span', {}, [c, label])
          ]);
          if (done) c.addEventListener('change', function () {
            label.textContent = c.checked ? ' hat Wasserzeichen' : ' Wasserzeichen entfernen';
            item.classList.toggle('is-remove', !c.checked);
          });
          checks.push({ w: w, key: key, c: c, done: done });
          if (!done) mine.push(c);   // "alle/keine" nur für Fotos ohne Wasserzeichen; Entfernen nur einzeln
          row.appendChild(item);
        });
        var head = el('div', { class: 'a-wm-head' }, [el('strong', { text: lget(w.title, 'de') || w.id })]);
        if (mine.length > 1) {
          head.appendChild(el('button', { type: 'button', class: 'a-link', text: 'alle', onclick: function () { mine.forEach(function (c) { c.checked = true; }); } }));
          head.appendChild(el('button', { type: 'button', class: 'a-link', text: 'keine', onclick: function () { mine.forEach(function (c) { c.checked = false; }); } }));
        }
        list.appendChild(el('div', { class: 'a-wm-work' }, [head, row]));
      });
      if (!checks.length) d.appendChild(el('p', { class: 'a-note', text: 'Alle Fotos haben schon ein Wasserzeichen.' }));
      d.appendChild(el('div', { class: 'a-row' }, [
        el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Alle neuen anhaken', onclick: function () { checks.forEach(function (x) { if (!x.done) x.c.checked = true; }); } }),
        el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Alle neuen abwählen', onclick: function () { checks.forEach(function (x) { if (!x.done) x.c.checked = false; }); } })
      ]));
      d.appendChild(list);
      var actions = el('div', { class: 'a-actions' });
      actions.appendChild(el('span', { style: 'flex:1' }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Abbrechen', onclick: closeEditor }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Auf angehakte Fotos anwenden', onclick: function (ev) {
        var byWork = {};
        var removals = checks.filter(function (x) { return x.done && !x.c.checked; });
        checks.forEach(function (x) {
          if (x.c.checked) delete off[x.key]; else off[x.key] = true;
          var id = x.w.id; byWork[id] = byWork[id] || { w: x.w, any: false };
          if (x.c.checked) byWork[id].any = true;
        });
        // Werk-Häkchen (für neue Bilder) anpassen: alles abgewählt = Werk ohne Wasserzeichen
        Object.keys(byWork).forEach(function (id) { if (byWork[id].any) delete byWork[id].w.noWatermark; else byWork[id].w.noWatermark = true; });
        setDirty(true);
        var btn = ev.currentTarget;
        (async function () {
          if (removals.length) await removeWatermarks(removals, btn);
          applyWatermarkToExisting(btn);
        })();
      } }));
      d.appendChild(actions);
    });
  }

  async function removeWatermarks(items, btn) {
    if (!confirm('Bei ' + items.length + ' Foto(s) das Wasserzeichen entfernen? Dafür wird die Version von vor dem Wasserzeichen von GitHub zurückgeholt.')) return;
    btn.disabled = true;
    var ok = 0, errs = [];
    for (var i = 0; i < items.length; i++) {
      btn.textContent = 'Entferne ' + (i + 1) + ' von ' + items.length + ' …';
      var key = items[i].key, path = 'images/' + key;
      try {
        var blob = await originalBeforeWatermark(key);
        queueFile(path, blob); st.urls[path] = URL.createObjectURL(blob);
        delete st.content.watermarked[key];
        ok++;
      } catch (e) { errs.push(key.replace('portfolio/', '') + ': ' + e.message); delete st.content.noWatermarkFiles[key]; }
    }
    btn.disabled = false;
    if (ok) toast(ok + ' Foto(s): Wasserzeichen entfernt (Version von vorher zurückgeholt).', 'ok');
    if (errs.length) toast('Nicht möglich: ' + errs.join(' · ') + '. Lade das Original mit ⟳ im Werk neu hoch.', 'err');
  }

  async function applyWatermarkToExisting(btn) {
    var list = filesWithoutWatermark();
    if (!list.length) { closeEditor(); render(); toast('Gespeichert. Mit „Veröffentlichen“ geht es online.', 'ok'); return; }
    if (!confirm('Das Wasserzeichen wird fest in ' + list.length + ' Bild(er) gerechnet und lässt sich danach nicht mehr entfernen. Bewahre deine Originale auf dem PC auf. Fortfahren?')) return;
    btn.disabled = true;
    var done = 0, failed = 0;
    for (var i = 0; i < list.length; i++) {
      var path = 'images/portfolio/' + list[i];
      btn.textContent = 'Bild ' + (i + 1) + ' von ' + list.length + ' …';
      try {
        var src = st.newFiles[path] || await (await fetch(path + '?v=' + Date.now(), { cache: 'no-store' })).blob();
        var blob = await processImage(src, true);
        queueFile(path, blob); st.urls[path] = URL.createObjectURL(blob);
        st.content.watermarked['portfolio/' + list[i]] = { at: new Date().toISOString() };   // Zeitpunkt: davor liegt das Original auf GitHub
        done++;
      } catch (e) { failed++; }
    }
    closeEditor();
    setDirty(true); render();
    toast(done + ' Bild(er) mit Wasserzeichen versehen' + (failed ? ', ' + failed + ' fehlgeschlagen' : '') + '. Mit „Veröffentlichen“ geht es online.', failed ? 'err' : 'ok');
  }

  function renderPortfolio(p) {
    p.appendChild(el('h2', { text: 'Portfolio' }));
    // Wasserzeichen
    var wmSel = el('select', { id: 'wm-style', 'aria-label': 'Wasserzeichen' }, [
      el('option', { value: 'corner', text: 'Logo unten rechts' }),
      el('option', { value: 'full', text: 'Logo unten rechts + gross und dezent in der Mitte (stärkerer Schutz)' }),
      el('option', { value: 'off', text: 'Kein Wasserzeichen' })
    ]);
    wmSel.value = wmStyle();
    wmSel.addEventListener('change', function () { st.content.watermark = wmSel.value; setDirty(true); render(); });
    var missing = filesWithoutWatermark().length;
    var wmBtn = el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Auf bestehende Werke anwenden …', onclick: openWatermarkPicker });
    p.appendChild(el('div', { class: 'a-headline a-wm' }, [
      el('span', { class: 'a-note', text: 'Wasserzeichen für neue Bilder:' }), wmSel,
      wmStyle() === 'off' ? null : wmBtn,
      wmStyle() === 'off' ? null : el('span', { class: 'a-note', text: missing ? missing + ' Bild(er) noch ohne Wasserzeichen' : 'Alle ausgewählten Werke haben ein Wasserzeichen.' })
    ]));
    // Überschrift der Portfolio-Sektion (steht auf der Seite direkt unter „Portfolio“)
    p.appendChild(el('div', { class: 'a-headline' }, [
      el('span', { class: 'a-note', text: 'Überschrift auf der Seite:' }),
      el('strong', { text: textValue('portfolio.title').de }),
      el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Überschrift ändern', onclick: function () { openSectionEditor(PORTFOLIO_HEAD); } })
    ]));

    var sel = el('select', { 'aria-label': 'Kategorie filtern', onchange: function () { st.filter = sel.value; st.page = 1; render(); } });
    sel.appendChild(el('option', { value: 'all', text: 'Alle Kategorien' }));
    allCats().forEach(function (c) { sel.appendChild(el('option', { value: c, text: catName(c) })); });
    sel.value = st.filter;
    var sortSel = el('select', { 'aria-label': 'Sortierung', onchange: function () { st.sort = sortSel.value; st.page = 1; render(); } }, [
      el('option', { value: 'site', text: 'Neueste zuerst (wie auf der Seite)' }),
      el('option', { value: 'old', text: 'Älteste zuerst' }),
      el('option', { value: 'title', text: 'Name A–Z' })
    ]);
    sortSel.value = st.sort;
    var search = el('input', { type: 'search', placeholder: 'Werk suchen (Name oder Nummer) …', 'aria-label': 'Werk suchen', value: st.q });
    var timer;
    search.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { st.q = search.value; st.page = 1; render(); var s2 = document.querySelector('#panel input[type=search]'); if (s2) { s2.focus(); s2.setSelectionRange(s2.value.length, s2.value.length); } }, 250);
    });
    p.appendChild(el('div', { class: 'a-toolbar' }, [
      el('button', { type: 'button', class: 'btn btn-primary', text: '+ Neues Werk', onclick: function () { openWorkEditor(-1); } }),
      el('button', { type: 'button', class: 'btn btn-outline', text: 'Kategorien verwalten', onclick: function () { openCatManager('work'); } })
    ]));
    p.appendChild(el('div', { class: 'a-toolbar' }, [search, sel, sortSel]));

    var items = st.content.works.map(function (w, idx) { return { w: w, idx: idx }; });
    if (st.filter !== 'all') items = items.filter(function (x) { return x.w.cat === st.filter; });
    var q = norm(st.q).trim();
    if (q) items = items.filter(function (x) { return norm(workTitleAny(x.w) + ' ' + x.w.id + ' ' + x.w.file + ' ' + catName(x.w.cat)).indexOf(q) !== -1; });
    if (st.sort === 'old') items.reverse();
    else if (st.sort === 'title') items.sort(function (a, b) { return norm(lget(a.w.title, 'de') || a.w.id).localeCompare(norm(lget(b.w.title, 'de') || b.w.id)); });
    var canMove = st.sort === 'site' && !q && st.filter === 'all';
    var pages = Math.max(1, Math.ceil(items.length / PER_PAGE));
    if (st.page > pages) st.page = pages;
    p.appendChild(el('p', { class: 'a-note', text: st.content.works.length + ' Werke insgesamt' + (canMove ? ' · Reihenfolge = Reihenfolge auf der Seite (ändern mit ↑ ↓)' : ' · ↑ ↓ gibt es nur bei „Neueste zuerst“ ohne Suche und Filter') }));
    var grid = el('div', { class: 'a-grid' });
    items.slice((st.page - 1) * PER_PAGE, st.page * PER_PAGE).forEach(function (x) {
      var w = x.w, idx = x.idx;
      var title = lget(w.title, 'de') || '(ohne Titel)';
      var row = [el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Bearbeiten', onclick: function () { openWorkEditor(idx); } })];
      if (canMove) {
        row.push(el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach vorne', text: '↑', onclick: function () { move(st.content.works, idx, -1); } }));
        row.push(el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach hinten', text: '↓', onclick: function () { move(st.content.works, idx, 1); } }));
      }
      grid.appendChild(el('div', { class: 'a-card' }, [
        el('img', { src: thumbUrl('images/portfolio/' + w.file), alt: '', loading: 'lazy' }),
        el('h3', { text: title }),
        el('p', { class: 'a-meta' }, [el('span', { class: 'a-badge', text: catName(w.cat) }), ' ' + w.file + ((w.images || []).length ? ' +' + w.images.length : '')]),
        el('div', { class: 'a-row' }, row)
      ]));
    });
    if (!items.length) p.appendChild(el('p', { class: 'a-hint', text: 'Nichts gefunden.' }));
    p.appendChild(grid);
    pager(p, items.length, pages);
  }

  function move(arr, idx, d) {
    var j = idx + d; if (j < 0 || j >= arr.length) return;
    var t = arr[idx]; arr[idx] = arr[j]; arr[j] = t;
    setDirty(true); render();
  }

  /* ------------------------------ Kategorien verwalten (Werke und Leistungen) ------------------------------ */
  function openCatManager(kind) {
    st.editorRef = { k: 'cat', a: kind };
    var isWork = kind === 'work';
    var list = isWork ? st.content.categories : st.content.serviceCategories;
    var rows = list.map(function (c) { return { id: c.id, label: c.label, lf: null }; });
    function used(id) {
      return (isWork ? st.content.works : st.content.services).filter(function (x) { return x.cat === id; }).length;
    }
    openEditor(function (d) {
      d.appendChild(el('h2', { text: isWork ? 'Portfolio-Kategorien' : 'Gruppen der Leistungen' }));
      d.appendChild(el('p', { class: 'a-hint', text: isWork
        ? 'Namen ändern ist jederzeit möglich: Alle Werke bleiben dabei in ihrer Kategorie, es gibt keine alten Namen, die irgendwo hängen bleiben. Die Reihenfolge hier ist auch die Reihenfolge der Filterknöpfe auf der Seite. Löschen geht nur bei leeren Kategorien.'
        : 'Gruppen wie „Branding“ oder „Illustration“. Auf der Seite erscheinen Filterknöpfe und die Leistungen sind nach Gruppen geordnet. Beim Löschen einer Gruppe landen ihre Leistungen unter „Weitere“.' }));
      var box = el('div', { class: 'a-catlist' });
      d.appendChild(box);
      var bar = el('div', {});
      d.appendChild(bar);
      function draw() {
        box.textContent = ''; var lfs = [];
        rows.forEach(function (r, i) {
          r.lf = langField('Name', r.label);
          lfs.push(r.lf);
          var n = r.id ? used(r.id) : 0;
          var del = el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Löschen', onclick: function () {
            syncLabels();
            if (r.id && n && isWork) { toast('„' + (r.label.de || r.id) + '“ enthält noch ' + n + ' Werk(e). Erst die Werke in eine andere Kategorie verschieben.', 'err'); return; }
            if (r.id && n && !confirm(n + ' Leistung(en) verlieren diese Gruppe. Trotzdem löschen?')) return;
            rows.splice(i, 1); draw();
          } });
          box.appendChild(el('div', { class: 'a-catrow' }, [
            el('div', { class: 'a-row' }, [
              el('strong', { text: (i + 1) + '.' }),
              el('span', { class: 'a-note', text: r.id ? n + (isWork ? ' Werk(e)' : ' Leistung(en)') : 'neu' }),
              el('span', { style: 'flex:1' }),
              el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach oben', text: '↑', onclick: function () { if (i > 0) { syncLabels(); var t = rows[i]; rows[i] = rows[i - 1]; rows[i - 1] = t; draw(); } } }),
              el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach unten', text: '↓', onclick: function () { if (i < rows.length - 1) { syncLabels(); var t = rows[i]; rows[i] = rows[i + 1]; rows[i + 1] = t; draw(); } } }),
              del
            ]),
            r.lf.root
          ]));
        });
        bar.textContent = '';
        bar.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: '+ Neue ' + (isWork ? 'Kategorie' : 'Gruppe'), onclick: function () { syncLabels(); rows.push({ id: '', label: emptyL(), lf: null }); draw(); } }));
        bar.appendChild(translateBar(lfs));
      }
      function syncLabels() { rows.forEach(function (r) { if (r.lf) r.label = r.lf.getAll(); }); }
      draw();
      d.appendChild(el('div', { class: 'a-actions' }, [
        el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Abbrechen', onclick: closeEditor }),
        el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Übernehmen', onclick: function () {
          try {
            syncLabels();
            var out = [], seen = {};
            rows.forEach(function (r) {
              if (!r.label.de) throw new Error('Jeder Eintrag braucht einen deutschen Namen.');
              var id = r.id;
              if (!id) {
                id = slugify(r.label.de);
                if (!id) throw new Error('Der Name „' + r.label.de + '“ braucht Buchstaben oder Zahlen.');
                var base = id, k = 2; while (seen[id] || list.some(function (c) { return c.id === id; })) id = base + (k++);
              }
              seen[id] = true;
              out.push({ id: id, label: { de: r.label.de, fr: r.label.fr || r.label.de, en: r.label.en || r.label.de } });
            });
            // Gelöschte Gruppen: Leistungen davon werden gruppenlos
            if (!isWork) {
              var keepIds = {}; out.forEach(function (c) { keepIds[c.id] = true; });
              st.content.services.forEach(function (s) { if (s.cat && !keepIds[s.cat]) s.cat = ''; });
              st.content.serviceCategories = out;
            } else {
              if (!out.length) throw new Error('Mindestens eine Kategorie muss bleiben.');
              st.content.categories = out;
              if (st.filter !== 'all' && !keepWork(out, st.filter)) st.filter = 'all';
            }
            setDirty(true); render(); closeEditor();
            toast('Übernommen. Mit „Veröffentlichen“ geht es online.', 'ok');
          } catch (e) { toast(e.message, 'err'); }
        } })
      ]));
    });
  }
  function keepWork(list, id) { return list.some(function (c) { return c.id === id; }); }

  /* ------------------------------ Tab Leistungen ------------------------------ */
  function exampleWorks(s) {
    return (s.examples || []).map(function (id) { return st.content.works.filter(function (w) { return w.id === id; })[0]; }).filter(Boolean);
  }
  function renderServices(p) {
    p.appendChild(el('h2', { text: 'Leistungen' }));
    // Überschrift und Einleitung des Bereichs "Leistungen" (früher im Tab „Seite“)
    var svcSec = SECTIONS.filter(function (x) { return x.id === 'services'; })[0];
    p.appendChild(el('div', { class: 'a-headline' }, [
      el('span', { class: 'a-note', text: 'Überschrift auf der Seite:' }),
      el('strong', { text: textValue('services.title').de }),
      el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Überschrift & Einleitung ändern', onclick: function () { openSectionEditor(svcSec); } })
    ]));
    p.appendChild(el('div', { class: 'a-toolbar' }, [
      el('button', { type: 'button', class: 'btn btn-primary', text: '+ Neue Leistung', onclick: function () { openServiceEditor(-1); } }),
      el('button', { type: 'button', class: 'btn btn-outline', text: 'Gruppen verwalten', onclick: function () { openCatManager('service'); } })
    ]));
    var fsel = el('select', { 'aria-label': 'Gruppe filtern', onchange: function () { st.svcFilter = fsel.value; render(); } });
    fsel.appendChild(el('option', { value: 'all', text: 'Alle Gruppen' }));
    st.content.serviceCategories.forEach(function (c) { fsel.appendChild(el('option', { value: c.id, text: c.label.de || c.id })); });
    fsel.appendChild(el('option', { value: '', text: '(ohne Gruppe)' }));
    fsel.value = st.svcFilter;
    if (fsel.value !== st.svcFilter) { st.svcFilter = 'all'; fsel.value = 'all'; }
    var views = el('div', { class: 'a-views' }, [
      el('button', { type: 'button', text: '▦ Blöcke', 'aria-pressed': String(st.svcView === 'blocks'), onclick: function () { st.svcView = 'blocks'; render(); } }),
      el('button', { type: 'button', text: '☰ Liste', 'aria-pressed': String(st.svcView === 'list'), onclick: function () { st.svcView = 'list'; render(); } })
    ]);
    p.appendChild(el('div', { class: 'a-toolbar' }, [fsel, views,
      el('span', { class: 'a-note', text: st.svcFilter === 'all' ? 'Reihenfolge = Reihenfolge auf der Seite (innerhalb der Gruppe)' : 'Zum Verschieben „Alle Gruppen“ wählen' })]));
    var blocks = st.svcView === 'blocks';
    var wrap = el('div', { class: blocks ? 'a-grid' : 'a-list' });
    st.content.services.forEach(function (s, idx) {
      if (st.svcFilter !== 'all' && (s.cat || '') !== st.svcFilter) return;
      var ex = exampleWorks(s);
      var row = [el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Bearbeiten', onclick: function () { openServiceEditor(idx); } })];
      if (st.svcFilter === 'all') {
        row.push(el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach oben', text: '↑', onclick: function () { move(st.content.services, idx, -1); } }));
        row.push(el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach unten', text: '↓', onclick: function () { move(st.content.services, idx, 1); } }));
      }
      var meta = el('p', { class: 'a-meta' }, [
        s.cat && svcCatName(s.cat) ? el('span', { class: 'a-badge', text: svcCatName(s.cat) }) : null,
        ' ' + (lget(s.price, 'de') || 'kein Preis') + (s.inquiry === false ? ' · ohne Anfrage-Knopf' : '') + (ex.length ? ' · ' + ex.length + ' Beispiel(e)' : '')
      ]);
      var thumbs = ex.length ? el('div', { class: 'a-thumbs' }, ex.slice(0, MAX_EXAMPLES).map(function (w) {
        return el('img', { src: thumbUrl('images/portfolio/' + w.file), alt: '', title: lget(w.title, 'de') || w.id, loading: 'lazy' });
      })) : null;
      if (blocks) {
        wrap.appendChild(el('div', { class: 'a-card' }, [
          el('h3', { text: lget(s.title, 'de') || '(ohne Titel)' }), meta,
          el('p', { class: 'a-desc', text: (lget(s.text, 'de') || '').slice(0, 110) + ((lget(s.text, 'de') || '').length > 110 ? '…' : '') }),
          thumbs, el('div', { class: 'a-row' }, row)
        ]));
      } else {
        wrap.appendChild(el('div', { class: 'a-card' }, [
          el('div', {}, [el('h3', { text: lget(s.title, 'de') || '(ohne Titel)' }), meta, thumbs]),
          el('div', { class: 'a-row' }, row)
        ]));
      }
    });
    if (!st.content.services.length) p.appendChild(el('p', { class: 'a-hint', text: 'Noch keine Leistungen.' }));
    p.appendChild(wrap);
  }

  /* ------------------------------ Tab "Stimmen & Support" ------------------------------
     Kundenstimmen (mit Zustimmung des Kunden), Google-Links, Wunschliste und Spenden-Link.
     Leere Felder = auf der Seite nichts davon zu sehen. */
  var TESTI_HEAD = { id: 'testimonials', title: 'Kundenstimmen – Überschrift', note: 'Kleine Zeile und Überschrift über den Stimmen',
    fields: [['testimonials.eyebrow', 'Kleine Zeile über dem Titel'], ['testimonials.title', 'Überschrift'],
             ['testimonials.all', 'Text Knopf „Alle Bewertungen“'], ['testimonials.write', 'Text Knopf „Bewertung schreiben“']] };
  var SUPPORT_SEC = { id: 'support', title: 'Support me – Texte', note: 'Der kleine Bereich über dem Footer',
    fields: [['support.title', 'Überschrift'], ['support.text', 'Text', 'multi'],
             ['support.wishlist', 'Text Knopf Wunschliste'], ['support.donate', 'Text Knopf Spenden']] };
  var EXTRA_LINKS = [
    ['googleReviewsUrl', 'Google: Link zu allen Bewertungen', 'Dein Google-Profil (z. B. Link aus Google Maps). Gefüllt = Knopf „Alle Bewertungen auf Google“.'],
    ['googleWriteUrl', 'Google: Link „Bewertung schreiben“', 'Den Kurzlink aus „Bewertungen anfordern“ in deinem Google-Unternehmensprofil.'],
    ['wishlistUrl', 'Amazon-Wunschliste', 'Link zu „Support DANIEL LUCAS WORKS“. Gefüllt = Bereich „Unterstütze mich“ erscheint.'],
    ['donateUrl', 'Spenden-Link (optional)', 'z. B. Ko-fi oder PayPal.me. Erst eintragen, wenn steuerlich geklärt ist, wie Spenden zählen.']
  ];
  function stars(n) { n = Math.max(0, Math.min(5, parseInt(n, 10) || 0)); return '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n); }

  function renderExtras(p) {
    var list = st.content.testimonials;
    p.appendChild(el('h2', { text: 'Kundenstimmen' }));
    p.appendChild(el('p', { class: 'a-note', text: 'Nur Stimmen mit Zustimmung des Kunden erscheinen auf der Seite. Ohne Stimmen (und ohne Google-Link) bleibt der Bereich unsichtbar.' }));
    p.appendChild(el('div', { class: 'a-toolbar' }, [
      el('button', { type: 'button', class: 'btn btn-primary', text: '+ Neue Kundenstimme', onclick: function () { openTestimonialEditor(-1); } }),
      el('button', { type: 'button', class: 'btn btn-outline', text: 'Überschrift ändern', onclick: function () { openSectionEditor(TESTI_HEAD); } })
    ]));
    var wrap = el('div', { class: 'a-grid' });
    list.forEach(function (q, idx) {
      var live = q.visible !== false && q.consent === true;
      wrap.appendChild(el('div', { class: 'a-card' }, [
        el('h3', { text: q.name || '(ohne Name)' }),
        el('p', { class: 'a-meta' }, [
          el('span', { class: 'a-badge', text: live ? 'sichtbar' : (q.consent === true ? 'ausgeblendet' : 'ohne Zustimmung') }),
          ' ' + stars(q.stars) + (lget(q.project, 'de') ? ' · ' + lget(q.project, 'de') : '')
        ]),
        el('p', { class: 'a-desc', text: (lget(q.text, 'de') || '').slice(0, 140) + ((lget(q.text, 'de') || '').length > 140 ? '…' : '') }),
        (q.images || []).length ? el('div', { class: 'a-thumbs' }, q.images.map(function (f) { return el('img', { src: thumbUrl('images/' + f), alt: '', loading: 'lazy' }); })) : null,
        el('div', { class: 'a-row' }, [
          el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Bearbeiten', onclick: function () { openTestimonialEditor(idx); } }),
          el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach oben', text: '↑', onclick: function () { move(list, idx, -1); } }),
          el('button', { type: 'button', class: 'btn btn-outline btn-small', 'aria-label': 'nach unten', text: '↓', onclick: function () { move(list, idx, 1); } })
        ])
      ]));
    });
    if (!list.length) p.appendChild(el('p', { class: 'a-hint', text: 'Noch keine Kundenstimmen.' }));
    p.appendChild(wrap);

    p.appendChild(el('h2', { text: 'Links: Google und Support' }));
    var ex = st.content.extras;
    var box = el('div', { class: 'a-section' });
    EXTRA_LINKS.forEach(function (f) {
      var inp = el('input', { type: 'url', id: 'x-' + f[0], placeholder: 'https://…' });
      inp.value = ex[f[0]] || '';
      inp.addEventListener('change', function () {
        var v = inp.value.trim();
        if (v && !isHttp(v)) { toast('Bitte eine vollständige Adresse mit https:// eintragen.', 'err'); inp.value = ex[f[0]] || ''; return; }
        if ((ex[f[0]] || '') === v) return;
        if (v) ex[f[0]] = v; else delete ex[f[0]];
        setDirty(true);
        toast('Übernommen. Mit „Veröffentlichen“ geht es online.', 'ok');
      });
      box.appendChild(el('div', { class: 'a-field' }, [el('label', { for: 'x-' + f[0], text: f[1] }), inp, el('p', { class: 'a-hint', text: f[2] })]));
    });
    box.appendChild(el('div', { class: 'a-row' }, [
      el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Support-Texte bearbeiten', onclick: function () { openSectionEditor(SUPPORT_SEC); } })
    ]));
    p.appendChild(box);
  }

  function openTestimonialEditor(idx) {
    st.editorRef = { k: 'testi', a: idx };
    var isNew = idx < 0;
    var today = new Date(); var iso = today.getFullYear() + '-' + pad(today.getMonth() + 1) + '-' + pad(today.getDate());
    var q = isNew ? { name: '', project: emptyL(), stars: 5, text: emptyL(), consent: false, visible: true, images: [], date: iso, source: 'google' } : st.content.testimonials[idx];
    var photos = (q.images || []).map(function (f) { return { file: f, blob: null, url: thumbUrl('images/' + f) }; });
    var avatar = q.avatar ? [{ file: q.avatar, blob: null, url: thumbUrl('images/' + q.avatar) }] : [];
    var oldPhotos = (q.images || []).slice(); if (q.avatar) oldPhotos.push(q.avatar);
    openEditor(function (d) {
      d.appendChild(el('h2', { text: isNew ? 'Neue Kundenstimme' : 'Kundenstimme bearbeiten' }));
      var name = el('input', { type: 'text', id: 't-name', placeholder: 'z. B. Mara A. oder nur Vorname' });
      name.value = q.name || '';
      d.appendChild(el('label', { for: 't-name', text: 'Name (so, wie der Kunde es erlaubt hat)' }));
      d.appendChild(name);
      var starSel = el('select', { id: 't-stars' });
      [5, 4, 3, 2, 1].forEach(function (n) { starSel.appendChild(el('option', { value: String(n), text: stars(n) + '  (' + n + ')' })); });
      starSel.value = String(q.stars || 5);
      d.appendChild(el('label', { for: 't-stars', text: 'Sterne' }));
      d.appendChild(starSel);
      var dateIn = el('input', { type: 'date', id: 't-date' }); dateIn.value = q.date || '';
      d.appendChild(el('label', { for: 't-date', text: 'Datum der Bewertung' }));
      d.appendChild(dateIn);
      d.appendChild(el('p', { class: 'a-hint', text: 'Auf der Seite steht dann z. B. „vor 3 Tagen“. In den ersten 30 Tagen erscheint „Neu“.' }));
      var srcSel = el('select', { id: 't-source' });
      srcSel.appendChild(el('option', { value: 'google', text: 'Google-Bewertung (zeigt „via Google“)' }));
      srcSel.appendChild(el('option', { value: '', text: 'Direkt vom Kunden (E-Mail, Nachricht, persönlich)' }));
      srcSel.value = q.source || '';
      d.appendChild(el('label', { for: 't-source', text: 'Woher kommt die Bewertung?' }));
      d.appendChild(srcSel);
      var fProj = langField('Projekt (optional)', q.project, { hint: 'z. B. „Visitenkarte“, „A3-Poster“' });
      var fText = langField('Was hat der Kunde gesagt?', q.text, { multiline: true, hint: 'Original-Worte des Kunden, nicht umschreiben. Kürzen nur mit seinem OK.' });
      d.appendChild(fProj.root); d.appendChild(fText.root);
      d.appendChild(translateBar([fProj, fText]));
      d.appendChild(el('div', { class: 'a-section' }, [
        el('h3', { text: 'Profilbild (optional)' }),
        el('p', { class: 'a-hint', text: 'Ohne Bild erscheint der Anfangsbuchstabe des Namens im orangen Kreis. Ein Foto der Person nur mit ihrer Erlaubnis.' }),
        imageList(avatar, { max: 1, label: 'Profilbild' }),
        el('h3', { text: 'Fotos (optional, bis 3)' }),
        el('p', { class: 'a-hint', text: 'Zum Beispiel das Foto, das der Kunde vom Werk bei sich zu Hause geschickt hat. Besucher tippen darauf und sehen es gross. Wird automatisch in WebP umgewandelt. Nur Fotos, die du zeigen darfst.' }),
        imageList(photos, { max: 3, multi: true, label: 'Foto' })
      ]));
      var consent = el('input', { type: 'checkbox', id: 't-consent' }); consent.checked = q.consent === true;
      var vis = el('input', { type: 'checkbox', id: 't-vis' }); vis.checked = q.visible !== false;
      d.appendChild(el('div', { class: 'a-section' }, [
        el('label', { class: 'check', for: 't-consent' }, [consent, 'Der Kunde hat zugestimmt, dass ich das veröffentliche (am besten schriftlich)']),
        el('label', { class: 'check', for: 't-vis' }, [vis, 'Auf der Seite zeigen'])
      ]));
      var actions = el('div', { class: 'a-actions' });
      if (!isNew) actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Stimme löschen', onclick: function () {
        if (!confirm('Diese Kundenstimme wirklich löschen?')) return;
        oldPhotos.forEach(function (f) { queueDelete('images/' + f); });
        st.content.testimonials.splice(idx, 1); setDirty(true); render(); closeEditor();
      } }));
      actions.appendChild(el('span', { style: 'flex:1' }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Abbrechen', onclick: closeEditor }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Übernehmen', onclick: function () {
        try {
          if (!name.value.trim()) throw new Error('Bitte einen Namen eintragen.');
          var txt = fText.getAll();
          if (!txt.de) throw new Error('Bitte den Text auf Deutsch eintragen.');
          var base = 'testimonials/' + (slugify(name.value) || 'kunde') + '-' + Date.now().toString(36);
          photos.forEach(function (im, i) {
            if (!im.file) im.file = base + '-' + (i + 1) + '.webp';
            if (im.blob) { queueFile('images/' + im.file, im.blob); st.urls['images/' + im.file] = im.url; }
          });
          avatar.forEach(function (im) {
            if (!im.file) im.file = base + '-avatar.webp';
            if (im.blob) { queueFile('images/' + im.file, im.blob); st.urls['images/' + im.file] = im.url; }
          });
          var keep = {}; photos.concat(avatar).forEach(function (im) { keep[im.file] = true; });
          oldPhotos.forEach(function (f) { if (!keep[f]) queueDelete('images/' + f); });
          var obj = { name: name.value.trim(), project: fProj.getAll(), stars: parseInt(starSel.value, 10), text: txt,
                      consent: consent.checked, visible: vis.checked, images: photos.map(function (im) { return im.file; }),
                      date: dateIn.value || '', source: srcSel.value };
          if (avatar.length) obj.avatar = avatar[0].file;
          if (isNew) st.content.testimonials.push(obj); else st.content.testimonials[idx] = obj;
          setDirty(true); render(); closeEditor();
          toast(consent.checked ? 'Übernommen. Mit „Veröffentlichen“ geht es online.' : 'Gespeichert, aber ohne Zustimmung erscheint die Stimme nicht auf der Seite.', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      } }));
      d.appendChild(actions);
    });
  }

  /* ------------------------------ Tab "Seite": Texte und Bilder der Bereiche ------------------------------ */
  var SECTIONS = [
    { id: 'hero', title: 'Startbereich (Hero)', note: 'Titel, Text, Knöpfe und das grosse Startbild',
      fields: [['hero.eyebrow', 'Kleine Zeile über dem Titel'], ['hero.title', 'Titel'], ['hero.text', 'Text', 'multi'],
               ['hero.cta', 'Text Knopf 1 (Anfrage)'], ['hero.cta2', 'Text Knopf 2 (Portfolio)'], ['hero.alt', 'Bildbeschreibung (für Screenreader)']],
      image: { slot: 'hero', max: 1, label: 'Startbild' } },
    { id: 'services', title: 'Leistungen – Überschrift und Einleitung', note: 'Überschrift, Einleitung und Standard-Zusatzzeile über den Karten',
      fields: [['services.title', 'Überschrift'], ['services.intro', 'Einleitung', 'multi'], ['services.meta', 'Standard-Zusatzzeile in den Karten']] },
    { id: 'manga', title: 'Manga', note: 'Eyebrow, Titel, Text und Manga-Bilder',
      fields: [['manga.eyebrow', 'Kleine Zeile über dem Titel'], ['manga.title', 'Titel'], ['manga.text', 'Text', 'multi']],
      image: { slot: 'manga', max: SITE.maxManga || 6, multi: true, label: 'Manga-Bilder' } },
    { id: 'about', title: 'Über mich', note: 'Text, Badges und Foto',
      fields: [['about.eyebrow', 'Kleine Zeile über dem Titel'], ['about.title', 'Titel'], ['about.text', 'Text', 'multi'],
               ['about.badge1', 'Badge 1'], ['about.badge2', 'Badge 2'], ['about.alt', 'Bildbeschreibung (für Screenreader)']],
      image: { slot: 'about', max: 1, label: 'Foto' } },
    { id: 'contact', title: 'Kontakt', note: 'Überschrift, Text und Beispieltext im Nachrichtenfeld',
      fields: [['contact.title', 'Überschrift'], ['contact.text', 'Text', 'multi'], ['contact.message.ph', 'Allgemeiner Beispieltext im Nachrichtenfeld', 'multi'],
               ['contact.ref.hint', 'Hinweis unter dem Bild-Link', 'multi']] },
    { id: 'meta', title: 'Google: Titel und Beschreibung', note: 'So erscheint die Seite in Suchergebnissen und im Browser-Tab',
      fields: [['meta.title', 'Seitentitel'], ['meta.description', 'Kurzbeschreibung', 'multi']] }
  ];

  var PORTFOLIO_HEAD = { id: 'portfolio', title: 'Portfolio – Überschrift', note: 'Die Überschrift über den Werken auf der Seite',
    fields: [['portfolio.title', 'Überschrift']] };

  // aktueller Text eines Schlüssels: Admin-Wert, sonst Standard aus translations.js
  function textValue(key) {
    var own = (st.content.texts || {})[key] || {};
    var o = {};
    LANGS.forEach(function (l) { o[l] = own[l] || (TR[l] && TR[l][key]) || ''; });
    return o;
  }
  function slotFiles(slot) {
    var v = (st.content.slots || {})[slot];
    return slot === 'manga' ? (v || []).slice() : (v ? [v] : []);
  }

  function renderPage(p) {
    p.appendChild(el('h2', { text: 'Seite' }));
    p.appendChild(el('p', { class: 'a-note', text: 'Texte und Bilder der Bereiche der Startseite. Portfolio, Leistungen und Kundenstimmen bearbeitest du (mit ihren Überschriften) in ihren eigenen Tabs.' }));
    var grid = el('div', { class: 'a-grid' });
    SECTIONS.forEach(function (sec) {
      if (sec.id === 'services') return;   // steht im Tab „Leistungen“
      var first = slotFiles(sec.image && sec.image.slot)[0];
      grid.appendChild(el('div', { class: 'a-card' }, [
        first ? el('img', { src: thumbUrl('images/' + first), alt: '', loading: 'lazy' }) : null,
        el('h3', { text: sec.title }),
        el('p', { class: 'a-meta', text: sec.note }),
        el('div', { class: 'a-row' }, [el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Bearbeiten', onclick: function () { openSectionEditor(sec); } })])
      ]));
    });
    p.appendChild(grid);
  }

  // Bildliste für Bereiche: items = [{file, blob, url}]
  function imageList(items, cfg) {
    var box = el('div', { class: 'a-imgs' });
    var fileIn = el('input', { type: 'file', accept: 'image/*', hidden: true });
    var replaceAt = -1;
    function draw() {
      box.textContent = '';
      items.forEach(function (im, i) {
        box.appendChild(el('div', { class: 'a-img' }, [
          el('img', { src: im.url, alt: '' }),
          el('small', { text: cfg.multi ? 'Bild ' + (i + 1) : cfg.label }),
          el('div', { class: 'a-row' }, [
            el('button', { type: 'button', title: 'Ersetzen', 'aria-label': 'ersetzen', text: '⟳', onclick: function () { replaceAt = i; fileIn.click(); } }),
            cfg.multi ? el('button', { type: 'button', title: 'Nach vorne', 'aria-label': 'nach vorne', text: '←', onclick: function () { if (i > 0) { var t = items[i]; items[i] = items[i - 1]; items[i - 1] = t; draw(); } } }) : null,
            el('button', { type: 'button', title: 'Entfernen', 'aria-label': 'entfernen', text: '×', onclick: function () { items.splice(i, 1); draw(); } })
          ])
        ]));
      });
      if (items.length < cfg.max) box.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: '+ Bild hinzufügen', onclick: function () { replaceAt = -1; fileIn.click(); } }));
      scheduleDraftSave();
    }
    registerEdImgs(items, draw);
    fileIn.addEventListener('change', async function () {
      var f = fileIn.files[0]; fileIn.value = '';
      if (!f) return;
      try {
        var blob = await processImage(f);
        var item = { file: null, blob: blob, url: URL.createObjectURL(blob) };
        if (replaceAt < 0 && items.length >= cfg.max && !cfg.multi) replaceAt = items.length - 1;   // Einzelbild: ersetzen
        if (replaceAt >= 0) items[replaceAt] = item; else if (items.length < cfg.max) items.push(item);
        toast(f.name + ' → WebP, ' + Math.round(blob.size / 1024) + ' KB', 'ok');
      } catch (e) { toast('Bild konnte nicht gelesen werden: ' + f.name, 'err'); }
      draw();
    });
    draw();
    return el('div', {}, [box, fileIn]);
  }

  function openSectionEditor(sec) {
    st.editorRef = { k: 'sec', a: sec.id };
    var items = slotFiles(sec.image && sec.image.slot).map(function (f) { return { file: f, blob: null, url: thumbUrl('images/' + f) }; });
    openEditor(function (d) {
      d.appendChild(el('h2', { text: sec.title }));
      d.appendChild(el('p', { class: 'a-hint', text: sec.note }));
      var lfs = [];
      var wrap = el('div', { class: 'a-section' });
      sec.fields.forEach(function (f) {
        var lf = langField(f[1], textValue(f[0]), { multiline: f[2] === 'multi', hint: f[2] === 'multi' ? 'Leerzeile = neuer Absatz. Links: [Text](https://…)' : '' });
        lfs.push(lf); wrap.appendChild(lf.root);
      });
      d.appendChild(wrap);
      d.appendChild(translateBar(lfs));
      if (sec.image) {
        d.appendChild(el('div', { class: 'a-section' }, [
          el('h3', { text: sec.image.label }),
          el('p', { class: 'a-hint', text: 'Wird automatisch in WebP (max. 1600 px) umgewandelt.' }),
          imageList(items, sec.image)
        ]));
      }
      d.appendChild(el('div', { class: 'a-actions' }, [
        el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Abbrechen', onclick: closeEditor }),
        el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Übernehmen', onclick: function () {
          try { applySection(sec, lfs, items); closeEditor(); } catch (e) { toast(e.message, 'err'); }
        } })
      ]));
    });
  }

  function applySection(sec, lfs, items) {
    sec.fields.forEach(function (f, i) {
      var v = lfs[i].getAll();
      if (!v.de) throw new Error('Bitte „' + f[1] + '“ auf Deutsch ausfüllen (oder den Standardtext stehen lassen).');
      st.content.texts[f[0]] = v;
    });
    if (sec.image) {
      var slot = sec.image.slot, old = slotFiles(slot);
      var used = {}, n = 0;
      items.forEach(function (im) { if (im.file) { used[im.file] = true; var m = im.file.match(/^manga-(\d+)\./); if (m) n = Math.max(n, parseInt(m[1], 10)); } });
      old.forEach(function (f) { var m = f.match(/^manga-(\d+)\./); if (m) n = Math.max(n, parseInt(m[1], 10)); });
      items.forEach(function (im) {
        if (!im.file) im.file = slot === 'manga' ? 'manga-' + pad(++n) + '.webp' : slot + '.webp';
        if (im.blob) queueFile('images/' + im.file, im.blob);
      });
      var keep = {}; items.forEach(function (im) { keep[im.file] = true; });
      old.forEach(function (f) { if (!keep[f]) queueDelete('images/' + f); });
      st.content.slots = st.content.slots || {};
      st.content.slots[slot] = slot === 'manga' ? items.map(function (im) { return im.file; }) : (items[0] ? items[0].file : null);
      // Vorschau des neuen Bildes merken
      items.forEach(function (im) { if (im.blob) { st.urls['images/' + im.file] = im.url; } });
    }
    setDirty(true); render();
    toast('Übernommen. Mit „Veröffentlichen“ geht es online.', 'ok');
  }

  /* ------------------------------ Editor: Werk ------------------------------ */
  function openEditor(build) {
    var d = $('editor'); d.textContent = '';
    st.edImgs = [];
    build(d);
    // In Formularen (nicht im Entwurf-Hinweis): Entwurf direkt aus dem Formular auf GitHub speichern
    var act = d.querySelector('.a-actions');
    if (act && st.editorRef) act.insertBefore(el('button', { type: 'button', class: 'btn btn-outline btn-small a-draft-btn',
      title: 'Speichert alles (auch dieses Formular) auf GitHub, ohne die Webseite zu ändern',
      text: 'Entwurf speichern', onclick: saveRemoteDraft }), act.firstChild);
    if (!d.open) d.showModal();
    st.editorInit = editorValues();   // Startwerte: nur echte Änderungen kommen in den Entwurf
    st.edImgInit = JSON.stringify(editorImages());
  }
  // Eine Bilderliste im offenen Editor anmelden (items = [{file, blob, url}], redraw = neu zeichnen)
  function registerEdImgs(items, redraw) { st.edImgs.push({ items: items, redraw: redraw }); }
  var blobSeq = 0;
  function blobKey(blob) { if (!blob._dk) blob._dk = Date.now().toString(36) + '-' + (++blobSeq); return blob._dk; }
  function editorImages() {
    return st.edImgs.map(function (l) {
      return l.items.map(function (im) { return { file: im.file || null, key: im.blob ? blobKey(im.blob) : null, url: im.blob ? null : im.url, wm: !!im.wm }; });
    });
  }
  function editorBlobs() {   // { 'editor/<key>': Blob } aller neuen Bilder im offenen Editor
    var out = {};
    if (!$('editor').open || !st.editorRef) return out;
    st.edImgs.forEach(function (l) { l.items.forEach(function (im) { if (im.blob) out['editor/' + blobKey(im.blob)] = im.blob; }); });
    return out;
  }
  function closeEditor() { var d = $('editor'); if (d.open) d.close(); }

  function openWorkEditor(idx) {
    st.editorRef = { k: 'work', a: idx };
    var isNew = idx < 0;
    var orig = isNew ? null : st.content.works[idx];
    // Bilder: [{file, blob, url}], Index 0 = Titelbild
    var imgs = [];
    if (orig) {
      imgs.push({ file: orig.file, blob: null, url: thumbUrl('images/portfolio/' + orig.file) });
      (orig.images || []).forEach(function (f) { imgs.push({ file: f, blob: null, url: thumbUrl('images/portfolio/' + f) }); });
    }
    var origFiles = imgs.map(function (i) { return i.file; });

    openEditor(function (d) {
      d.appendChild(el('h2', { text: isNew ? 'Neues Werk' : 'Werk bearbeiten' }));

      // Kategorie
      var catSel = el('select', { id: 'w-cat' });
      allCats().forEach(function (c) { catSel.appendChild(el('option', { value: c, text: catName(c) })); });
      catSel.appendChild(el('option', { value: '__new', text: '+ Neue Kategorie …' }));
      catSel.value = orig ? orig.cat : (st.filter !== 'all' ? st.filter : catSel.options[0].value);
      var newCat = langField('Name der neuen Kategorie', emptyL());
      newCat.root.hidden = true;
      catSel.addEventListener('change', function () { newCat.root.hidden = catSel.value !== '__new'; });
      d.appendChild(el('label', { for: 'w-cat', text: 'Kategorie' }));
      d.appendChild(catSel);
      d.appendChild(newCat.root);

      // Position (nur neu)
      var posSel = el('select', { id: 'w-pos' }, [
        el('option', { value: 'start', text: 'Am Anfang (neuestes zuerst)' }),
        el('option', { value: 'end', text: 'Am Ende' })
      ]);
      if (isNew) { d.appendChild(el('label', { for: 'w-pos', text: 'Position im Portfolio' })); d.appendChild(posSel); }

      // Bilder
      var imgBox = el('div', { class: 'a-imgs' });
      var fileIn = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true });
      var replaceIn = el('input', { type: 'file', accept: 'image/*', hidden: true });
      var replaceIdx = 0;
      registerEdImgs(imgs, function () { drawImgs(); });
      function drawImgs() {
        scheduleDraftSave();
        imgBox.textContent = '';
        imgs.forEach(function (im, i) {
          imgBox.appendChild(el('div', { class: 'a-img' }, [
            el('img', { src: im.url, alt: '' }),
            el('small', { text: i === 0 ? 'Titelbild' : 'Bild ' + (i + 1) }),
            el('div', { class: 'a-row' }, [
              el('button', { type: 'button', 'aria-label': 'ersetzen', title: 'Ersetzen', text: '⟳', onclick: function () { replaceIdx = i; replaceIn.click(); } }),
              el('button', { type: 'button', 'aria-label': 'nach vorne', title: 'Nach vorne', text: '←', onclick: function () { if (i > 0) { var t = imgs[i]; imgs[i] = imgs[i - 1]; imgs[i - 1] = t; drawImgs(); } } }),
              el('button', { type: 'button', 'aria-label': 'entfernen', title: 'Entfernen', text: '×', onclick: function () { imgs.splice(i, 1); drawImgs(); } })
            ])
          ]));
        });
        imgBox.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: '+ Bild hinzufügen', onclick: function () { fileIn.click(); } }));
      }
      async function addFiles(files, replaceAt) {
        for (var i = 0; i < files.length; i++) {
          try {
            var blob = await processImage(files[i], false);   // Wasserzeichen kommt erst beim Übernehmen (je nach Häkchen)
            var item = { file: null, blob: blob, url: URL.createObjectURL(blob), wm: false };
            if (replaceAt !== undefined) {
              var oldItem = imgs[replaceAt];
              item.file = oldItem.file;             // gleicher Dateiname wird überschrieben
              imgs[replaceAt] = item;
            } else imgs.push(item);
            toast(files[i].name + ' → WebP, ' + Math.round(blob.size / 1024) + ' KB', 'ok');
          } catch (e) { toast('Bild konnte nicht gelesen werden: ' + files[i].name, 'err'); }
        }
        drawImgs();
      }
      fileIn.addEventListener('change', function () { addFiles(Array.from(fileIn.files)); fileIn.value = ''; });
      replaceIn.addEventListener('change', function () { if (replaceIn.files[0]) addFiles([replaceIn.files[0]], replaceIdx); replaceIn.value = ''; });
      d.appendChild(el('div', { class: 'a-section' }, [
        el('h3', { text: 'Bilder' }),
        el('p', { class: 'a-hint', text: 'Das erste Bild ist das Titelbild im Raster. Weitere Bilder (z. B. Fortschritt) erscheinen in der Grossansicht als Serie. Der Dateiname wird automatisch vergeben (z. B. illustration-04.webp).' }),
        imgBox, fileIn, replaceIn
      ]));
      drawImgs();

      // Texte
      var fTitle = langField('Titel', orig ? orig.title : emptyL());
      var fDesc = langField('Beschreibung', orig ? orig.desc : emptyL(), { multiline: true, hint: 'Leerzeile = neuer Absatz. Optional Links im Text: [Text](https://…)' });
      d.appendChild(el('div', { class: 'a-section' }, [el('h3', { text: 'Texte' }), fTitle.root, fDesc.root]));
      var fields = [fTitle, fDesc, newCat];
      d.appendChild(translateBar(fields));

      // Social-Links
      var linkInputs = {};
      var linkGrid = el('div', { class: 'a-links-grid' });
      function addLink(key, val) {
        if (linkInputs[key]) return;
        var i = el('input', { type: 'url', placeholder: 'https://…', id: 'lk-' + key });
        i.value = val || '';
        linkInputs[key] = i;
        linkGrid.appendChild(el('label', { for: 'lk-' + key, text: SOCIAL_NAMES[key] || key }));
        linkGrid.appendChild(i);
      }
      var shown = KNOWN_SOCIAL.filter(function (k) { return (SITE.social && SITE.social[k]) || (orig && orig.links && orig.links[k]); });
      if (!shown.length) shown = ['instagram', 'behance', 'deviantart'];
      shown.forEach(function (k) { addLink(k, orig && orig.links && orig.links[k]); });
      var more = el('select', { 'aria-label': 'Weitere Plattform', onchange: function () { if (more.value) { addLink(more.value, ''); more.value = ''; } } },
        [el('option', { value: '', text: '+ weitere Plattform …' })]);
      KNOWN_SOCIAL.forEach(function (k) { more.appendChild(el('option', { value: k, text: SOCIAL_NAMES[k] })); });
      d.appendChild(el('div', { class: 'a-section' }, [
        el('h3', { text: 'Dieses Werk auch auf (Social-Links)' }),
        el('p', { class: 'a-hint', text: 'Link zum Post dieses Werks. Leer lassen = kein Icon. Es erscheinen nur Plattformen mit Link.' }),
        linkGrid, more
      ]));

      // Herkunft: Eigene Kreation / Fan-Art / Kundenauftrag
      var originSel = el('select', { id: 'w-origin' }, [
        el('option', { value: '', text: '– keine Angabe –' }),
        el('option', { value: 'original', text: 'Eigene Kreation (von mir erfunden)' }),
        el('option', { value: 'fanart', text: 'Fan-Art (bekannte Figur, nicht verkäuflich)' }),
        el('option', { value: 'client', text: 'Kundenauftrag (gehört dem Kunden)' })
      ]);
      originSel.value = (orig && orig.origin) || '';
      // Produkte, auf denen es dieses Motiv gibt (nur eigene Kreationen)
      var PRODUCT_NAMES = { poster: 'Poster (A4 / A3)', sticker: 'Sticker', mug: 'Tasse', sketchbook: 'Sketchbook (A5)', tshirt: 'T-Shirt' };
      var curProducts = orig ? (Array.isArray(orig.products) ? orig.products : (orig.forSale ? ['poster'] : [])) : [];
      var prodChecks = {};
      var saleRow = el('div', { class: 'a-products' }, [el('p', { class: 'a-hint', text: 'Erhältlich als (Schild auf dem Bild + Knopf „Als … anfragen“):' })]);
      Object.keys(PRODUCT_NAMES).forEach(function (k) {
        var c = el('input', { type: 'checkbox', id: 'w-prod-' + k }); c.checked = curProducts.indexOf(k) !== -1;
        prodChecks[k] = c;
        saleRow.appendChild(el('label', { class: 'check', for: 'w-prod-' + k }, [c, PRODUCT_NAMES[k]]));
      });
      function syncSale() { saleRow.hidden = originSel.value !== 'original'; }
      originSel.addEventListener('change', syncSale); syncSale();
      d.appendChild(el('div', { class: 'a-section' }, [
        el('h3', { text: 'Herkunft' }),
        el('p', { class: 'a-hint', text: 'Erscheint als Schild auf dem Bild. Produkte erst ankreuzen, wenn du verkaufen darfst (Genehmigung des Arbeitgebers).' }),
        el('label', { for: 'w-origin', text: 'Was ist das für ein Werk?' }), originSel, saleRow
      ]));

      // Wasserzeichen für dieses Werk
      var wmChk = el('input', { type: 'checkbox', id: 'w-wm' }); wmChk.checked = orig ? !orig.noWatermark : true;
      d.appendChild(el('div', { class: 'a-section' }, [
        el('label', { class: 'check', for: 'w-wm' }, [wmChk, 'Wasserzeichen auf die Bilder dieses Werks']),
        el('p', { class: 'a-hint', text: 'Für Fotos und Mockups ausschalten. Gilt für neu hochgeladene Bilder (beim Übernehmen). Ein schon eingerechnetes Wasserzeichen bleibt; zum Entfernen das Original mit ⟳ neu hochladen.' })
      ]));

      // Anfrage-Knopf
      var inq = el('input', { type: 'checkbox', id: 'w-inq' }); inq.checked = orig ? orig.inquiry !== false : true;
      d.appendChild(el('div', { class: 'a-section' }, [el('label', { class: 'check', for: 'w-inq' }, [inq, 'Knopf „Anfrage zu diesem Werk“ zeigen'])]));

      // Knöpfe
      var actions = el('div', { class: 'a-actions' });
      if (!isNew) actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Werk löschen', onclick: function () {
        if (!confirm('Dieses Werk samt Bildern wirklich löschen? (Nach dem Veröffentlichen ist es weg, nur über den GitHub-Verlauf zurückholbar.)')) return;
        deleteWork(idx); closeEditor();
      } }));
      actions.appendChild(el('span', { style: 'flex:1' }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Abbrechen', onclick: closeEditor }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Übernehmen', onclick: async function (ev) {
        var btn = ev.currentTarget;
        try {
          if (!imgs.length) throw new Error('Mindestens ein Bild wird gebraucht.');
          // neue Bilder: Wasserzeichen jetzt einrechnen, wenn das Häkchen gesetzt ist
          if (wmChk.checked && wmStyle() !== 'off') {
            btn.disabled = true;
            for (var i = 0; i < imgs.length; i++) {
              if (imgs[i].blob && !imgs[i].wm) {
                imgs[i].blob = await processImage(imgs[i].blob, true);
                imgs[i].url = URL.createObjectURL(imgs[i].blob);
                imgs[i].wm = true;
              }
            }
          }
          applyWork(idx, { imgs: imgs, origFiles: origFiles, catSel: catSel, newCat: newCat, posSel: posSel, fTitle: fTitle, fDesc: fDesc, linkInputs: linkInputs, inq: inq,
                           origin: originSel.value, noWatermark: !wmChk.checked,
                           products: originSel.value === 'original' ? Object.keys(prodChecks).filter(function (k) { return prodChecks[k].checked; }) : [] });
          closeEditor();
        } catch (e) { toast(e.message, 'err'); }
        finally { btn.disabled = false; }
      } }));
      d.appendChild(actions);
    });
  }

  function nextNumber(cat) {
    var max = 0;
    st.content.works.forEach(function (w) {
      var m = w.id.match(/^(.*)-(\d+)$/);
      if (m && m[1] === cat) max = Math.max(max, parseInt(m[2], 10));
    });
    return max + 1;
  }
  function slugify(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }
  function queueFile(path, blob) {
    st.newFiles[path] = blob;
    delete st.delFiles[path];
    st.urls[path] = URL.createObjectURL(blob);
  }
  function queueDelete(path) {
    if (st.newFiles[path] && !st.existing[path]) { delete st.newFiles[path]; delete st.urls[path]; return; }
    delete st.newFiles[path]; delete st.urls[path];
    if (st.existing[path]) st.delFiles[path] = true;
  }

  function applyWork(idx, f) {
    var isNew = idx < 0;
    if (!f.imgs.length) throw new Error('Mindestens ein Bild wird gebraucht.');
    // Links prüfen
    var links = {};
    Object.keys(f.linkInputs).forEach(function (k) {
      var v = f.linkInputs[k].value.trim();
      if (!v) return;
      if (!isHttp(v)) throw new Error('Der Link bei ' + (SOCIAL_NAMES[k] || k) + ' muss mit https:// beginnen.');
      links[k] = v;
    });
    // Kategorie
    var cat = f.catSel.value;
    if (cat === '__new') {
      var lab = f.newCat.getAll();
      if (!lab.de) throw new Error('Bitte einen Namen für die neue Kategorie eintragen.');
      cat = slugify(lab.de);
      if (!cat) throw new Error('Der Kategoriename braucht Buchstaben oder Zahlen.');
      if (allCats().indexOf(cat) !== -1) throw new Error('Diese Kategorie gibt es schon (' + catName(cat) + ').');
      st.content.categories.push({ id: cat, label: { de: lab.de, fr: lab.fr || lab.de, en: lab.en || lab.de } });
    }
    var work = isNew ? { id: cat + '-' + pad(nextNumber(cat)), cat: cat } : st.content.works[idx];
    work.cat = cat;   // die Werk-Nummer (id) und die Dateinamen bleiben beim Kategoriewechsel gleich
    // Dateinamen vergeben
    var used = {};
    f.imgs.forEach(function (im) { if (im.file) used[im.file] = true; });
    var extraMax = 1;
    f.imgs.forEach(function (im) { var m = (im.file || '').match(/-(\d+)\.[a-z0-9]+$/i); if (m && im.file !== work.file && (im.file || '').indexOf(work.id + '-') === 0) extraMax = Math.max(extraMax, parseInt(m[1], 10)); });
    f.imgs.forEach(function (im, i) {
      if (!im.file) {
        im.file = i === 0 ? work.id + '.webp' : work.id + '-' + (++extraMax) + '.webp';
        // Name schon belegt (z. B. neues Foto an Platz 1 gezogen, das alte Titelbild heisst noch work.id.webp)?
        // -> nächste freie Nummer. Früher galt das nicht für Platz 1, dadurch wurde das alte Titelbild überschrieben.
        while (used[im.file]) im.file = work.id + '-' + (++extraMax) + '.webp';
        used[im.file] = true;
      }
      if (im.blob) {
        queueFile('images/portfolio/' + im.file, im.blob);
        if (im.wm) st.content.watermarked['portfolio/' + im.file] = { at: new Date().toISOString(), upload: true }; else delete st.content.watermarked['portfolio/' + im.file];
      }
    });
    // entfernte Bilder löschen
    var keep = {}; f.imgs.forEach(function (im) { keep[im.file] = true; });
    f.origFiles.forEach(function (fn) { if (!keep[fn]) { queueDelete('images/portfolio/' + fn); delete st.content.watermarked['portfolio/' + fn]; delete st.content.noWatermarkFiles['portfolio/' + fn]; } });

    // Sicherheitsnetz: dieselbe Datei nie zweimal im selben Werk
    var seenF = {}; f.imgs = f.imgs.filter(function (im) { if (seenF[im.file]) return false; seenF[im.file] = true; return true; });
    work.file = f.imgs[0].file;
    work.images = f.imgs.slice(1).map(function (im) { return im.file; });
    work.title = f.fTitle.getAll();
    work.desc = f.fDesc.getAll();
    work.links = links;
    work.inquiry = f.inq.checked;
    if (f.origin) work.origin = f.origin; else delete work.origin;
    delete work.forSale;   // alt, ersetzt durch products
    if (f.products && f.products.length) work.products = f.products; else delete work.products;
    if (f.noWatermark) work.noWatermark = true; else delete work.noWatermark;
    if (isNew) {
      if (f.posSel.value === 'start') st.content.works.unshift(work); else st.content.works.push(work);
    }
    setDirty(true); render();
    toast('Übernommen. Mit „Veröffentlichen“ geht es online.', 'ok');
  }

  function deleteWork(idx) {
    var w = st.content.works[idx];
    queueDelete('images/portfolio/' + w.file);
    (w.images || []).forEach(function (fn) { queueDelete('images/portfolio/' + fn); });
    st.content.works.splice(idx, 1);
    st.content.services.forEach(function (sv) {
      if (sv.examples) sv.examples = sv.examples.filter(function (id) { return id !== w.id; });
    });
    setDirty(true); render();
  }

  /* ------------------------------ Editor: Leistung ------------------------------ */
  function openServiceEditor(idx) {
    st.editorRef = { k: 'svc', a: idx };
    var isNew = idx < 0;
    var s = isNew ? { title: emptyL(), text: emptyL(), price: emptyL(), meta: emptyL(), inquiry: true, style: '', cat: '', examples: [] } : st.content.services[idx];
    var chosen = (s.examples || []).slice();
    openEditor(function (d) {
      d.appendChild(el('h2', { text: isNew ? 'Neue Leistung' : 'Leistung bearbeiten' }));

      // Gruppe
      var catSel = el('select', { id: 's-cat' }, [el('option', { value: '', text: '(ohne Gruppe)' })]);
      st.content.serviceCategories.forEach(function (c) { catSel.appendChild(el('option', { value: c.id, text: c.label.de || c.id })); });
      catSel.appendChild(el('option', { value: '__new', text: '+ Neue Gruppe …' }));
      catSel.value = s.cat || (isNew && st.svcFilter !== 'all' ? st.svcFilter : '');
      if (catSel.value !== (s.cat || '') && !isNew) catSel.value = '';
      var newCat = langField('Name der neuen Gruppe', emptyL());
      newCat.root.hidden = true;
      catSel.addEventListener('change', function () { newCat.root.hidden = catSel.value !== '__new'; });
      d.appendChild(el('label', { for: 's-cat', text: 'Gruppe (z. B. Branding, Illustration)' }));
      d.appendChild(catSel); d.appendChild(newCat.root);

      var fTitle = langField('Titel der Leistung', s.title, { hint: 'Auch Unterpunkte sind möglich, z. B. Gruppe „Branding“ → „Visitenkarten“, „Flyer“, „Erstellung der Markenidentität“.' });
      var fText = langField('Was ist die Leistung genau?', s.text, { multiline: true });
      var fPrice = langField('Preis', s.price, { hint: 'z. B. „ab 50 €“ oder „Auf Anfrage“. Leer = kein Preis.' });
      var fMeta = langField('Zusatzzeile (optional)', s.meta, { hint: 'z. B. Lieferzeit. Leer = Standardtext der Seite („Lieferzeit & Korrekturrunden nach Absprache“).' });
      var fHint = langField('Beispieltext im Anfrage-Formular (optional)', s.formHint, { multiline: true,
        hint: 'Erscheint grau im Nachrichtenfeld, wenn jemand bei dieser Leistung auf „Anfrage schicken“ klickt. Stell die Fragen, die du für ein Angebot brauchst. Leer = allgemeiner Text (Tab „Seite“ → Kontakt).' });
      d.appendChild(fTitle.root); d.appendChild(fText.root); d.appendChild(fPrice.root); d.appendChild(fMeta.root); d.appendChild(fHint.root);
      d.appendChild(translateBar([fTitle, fText, fPrice, fMeta, fHint, newCat]));

      // Beispielwerke aus dem Portfolio
      var exBox = el('div', { class: 'a-pick' });
      var exCount = el('p', { class: 'a-hint' });
      var exQ = el('input', { type: 'search', placeholder: 'Werke suchen …', 'aria-label': 'Beispielwerke suchen' });
      function drawPick() {
        exBox.textContent = '';
        var q = norm(exQ.value).trim();
        st.content.works.forEach(function (w) {
          if (q && norm(workTitleAny(w) + ' ' + w.id + ' ' + catName(w.cat)).indexOf(q) === -1) return;
          var on = chosen.indexOf(w.id) !== -1;
          exBox.appendChild(el('button', { type: 'button', class: 'a-pickitem', 'aria-pressed': String(on), title: (lget(w.title, 'de') || w.id) + ' (' + catName(w.cat) + ')', onclick: function () {
            var i = chosen.indexOf(w.id);
            if (i !== -1) chosen.splice(i, 1);
            else if (chosen.length >= MAX_EXAMPLES) { toast('Höchstens ' + MAX_EXAMPLES + ' Beispiele pro Leistung.', 'err'); return; }
            else chosen.push(w.id);
            drawPick();
          } }, [el('img', { src: thumbUrl('images/portfolio/' + w.file), alt: '', loading: 'lazy' }), el('span', { text: lget(w.title, 'de') || w.id })]));
        });
        exCount.textContent = chosen.length + ' von ' + MAX_EXAMPLES + ' Beispielen gewählt. Besucher tippen auf ein Beispiel und sehen das Werk gross.';
      }
      exQ.addEventListener('input', drawPick);
      drawPick();
      d.appendChild(el('div', { class: 'a-section' }, [
        el('h3', { text: 'Beispiele aus dem Portfolio' }), exCount, exQ, exBox
      ]));

      var inq = el('input', { type: 'checkbox', id: 's-inq' }); inq.checked = s.inquiry !== false;
      var hl = el('input', { type: 'checkbox', id: 's-hl' }); hl.checked = s.style === 'idea';
      var fmt = el('input', { type: 'checkbox', id: 's-fmt' }); fmt.checked = !!s.formats;
      d.appendChild(el('div', { class: 'a-section' }, [
        el('label', { class: 'check', for: 's-inq' }, [inq, 'Knopf „Anfrage schicken“ zeigen']),
        el('label', { class: 'check', for: 's-fmt' }, [fmt, 'Im Formular Format wählen lassen (A4 / A3 / Anderes)']),
        el('label', { class: 'check', for: 's-hl' }, [hl, 'Karte hervorheben (gestrichelter Rand, ohne Zusatzzeile)'])
      ]));
      var actions = el('div', { class: 'a-actions' });
      if (!isNew) actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Leistung löschen', onclick: function () {
        if (!confirm('Diese Leistung wirklich löschen?')) return;
        st.content.services.splice(idx, 1); setDirty(true); render(); closeEditor();
      } }));
      actions.appendChild(el('span', { style: 'flex:1' }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Abbrechen', onclick: closeEditor }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Übernehmen', onclick: function () {
        try {
          var t = fTitle.getAll();
          if (!t.de) throw new Error('Bitte einen deutschen Titel eintragen.');
          var cat = catSel.value;
          if (cat === '__new') {
            var lab = newCat.getAll();
            if (!lab.de) throw new Error('Bitte einen Namen für die neue Gruppe eintragen.');
            cat = slugify(lab.de);
            if (!cat) throw new Error('Der Gruppenname braucht Buchstaben oder Zahlen.');
            if (st.content.serviceCategories.some(function (c) { return c.id === cat; })) throw new Error('Diese Gruppe gibt es schon.');
            st.content.serviceCategories.push({ id: cat, label: { de: lab.de, fr: lab.fr || lab.de, en: lab.en || lab.de } });
          }
          var obj = Object.assign({}, isNew ? {} : s, { title: t, text: fText.getAll(), price: fPrice.getAll(), meta: fMeta.getAll(), inquiry: inq.checked, style: hl.checked ? 'idea' : '', cat: cat, examples: chosen.slice(), formHint: fHint.getAll(), formats: fmt.checked });
          if (isNew) st.content.services.push(obj); else st.content.services[idx] = obj;
          setDirty(true); render(); closeEditor();
          toast('Übernommen. Mit „Veröffentlichen“ geht es online.', 'ok');
        } catch (e) { toast(e.message, 'err'); }
      } }));
      d.appendChild(actions);
    });
  }

  /* ------------------------------ Entwürfe ------------------------------
     1) Automatisch auf diesem Gerät: Texte in localStorage, neue Bilder in IndexedDB.
     2) Knopf "Entwurf speichern": auf GitHub im Branch "admin-entwurf" (drafts/draft.json + drafts/images/...).
        Die Live-Seite (Standard-Branch) bleibt dabei unverändert.
     Der Token wird nie im Entwurf gespeichert. */
  var DRAFT_KEY = 'dlw-admin-draft:' + GH.owner + '/' + GH.repo;
  var DRAFT_BRANCH = 'admin-entwurf';
  var draftTimer = null, idbSaved = {};

  function hhmm(iso) { var d = new Date(iso); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function niceDate(iso) {
    var d = new Date(iso), today = new Date(), y = new Date(); y.setDate(today.getDate() - 1);
    var same = function (a, b) { return a.toDateString() === b.toDateString(); };
    var day = same(d, today) ? 'heute' : same(d, y) ? 'gestern' : 'am ' + pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear();
    return day + ' um ' + hhmm(iso);
  }
  function draftStatus(text) { var e = $('draft-status'); if (e) e.textContent = text || ''; }

  // Felder im offenen Editor (ohne Datei-Auswahl), in fester Reihenfolge
  function editorControls() {
    var d = $('editor');
    return Array.prototype.filter.call(d.querySelectorAll('input, textarea, select'), function (c) { return c.type !== 'file'; });
  }
  function editorValues() {
    return editorControls().map(function (c) { return (c.type === 'checkbox' || c.type === 'radio') ? c.checked : c.value; });
  }
  function editorSnapshot() {
    if (!$('editor').open || !st.editorRef) return null;
    var vals = editorValues(), imgs = editorImages();
    if (JSON.stringify(vals) === JSON.stringify(st.editorInit) && JSON.stringify(imgs) === st.edImgInit) return null;   // nichts geändert
    return { ref: st.editorRef, vals: vals, imgs: imgs };
  }
  function draftPayload() {
    var ed = editorSnapshot();
    if (!st.dirty && !ed) return null;
    return { v: 1, savedAt: new Date().toISOString(), baseSha: st.contentSha, dirty: st.dirty,
             content: st.content, newFiles: Object.keys(st.newFiles), delFiles: Object.keys(st.delFiles),
             tab: st.tab, editor: ed };
  }

  // IndexedDB für Bilder (Blobs)
  function idbOpen() {
    return new Promise(function (res, rej) {
      var r = indexedDB.open('dlw-admin-drafts', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
  }
  async function idbDo(mode, fn) {
    var db = await idbOpen();
    return new Promise(function (res, rej) {
      var tx = db.transaction('files', mode), req = fn(tx.objectStore('files'));
      tx.oncomplete = function () { db.close(); res(req && req.result); };
      tx.onerror = function () { db.close(); rej(tx.error); };
    });
  }

  function scheduleDraftSave() {
    if (!st.content || st.draftHold) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(saveLocalDraft, 700);
  }
  async function saveLocalDraft() {
    if (!st.content || st.draftHold) return;
    var p = draftPayload();
    if (!p) { clearLocalDraft(); return; }
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(p)); }
    catch (e) { draftStatus('Entwurf zu gross für dieses Gerät – bitte „Entwurf speichern“ (GitHub) nutzen'); return; }
    try {
      var want = Object.assign({}, st.newFiles, p.editor ? editorBlobs() : {});
      var paths = Object.keys(want);
      for (var i = 0; i < paths.length; i++) {
        var path = paths[i], blob = want[path];
        if (idbSaved[path] !== blob) { await idbDo('readwrite', function (os) { return os.put(blob, path); }); idbSaved[path] = blob; }
      }
      var old = Object.keys(idbSaved).filter(function (k) { return !want[k]; });
      for (var j = 0; j < old.length; j++) { var k = old[j]; await idbDo('readwrite', function (os) { return os.delete(k); }); delete idbSaved[k]; }
    } catch (e) { draftStatus('Entwurf gespeichert, aber neue Bilder nicht (Browser erlaubt es nicht)'); return; }
    draftStatus('Entwurf gespeichert um ' + hhmm(p.savedAt));
  }
  function clearLocalDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch (e) {}
    idbSaved = {};
    idbDo('readwrite', function (os) { return os.clear(); }).catch(function () {});
    draftStatus('');
  }

  // GitHub-Entwurf
  function encPath(p) { return p.split('/').map(encodeURIComponent).join('/'); }
  function b64ToBlob(b64, path) {
    var bin = atob(b64.replace(/\s/g, '')), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    var ext = (path.split('.').pop() || '').toLowerCase();
    var type = ext === 'png' ? 'image/png' : (ext === 'jpg' || ext === 'jpeg') ? 'image/jpeg' : 'image/webp';
    return new Blob([bytes], { type: type });
  }
  async function saveRemoteDraft() {
    var btn = $('draft-save');
    var p = draftPayload();
    if (!p) { toast('Es gibt nichts zu speichern.', 'err'); return; }
    btn.disabled = true; btn.textContent = 'Speichere …';
    try {
      var ref = await gh(repoPath('/git/ref/heads/' + encodeURIComponent(st.branch)));
      var headSha = ref.object.sha;
      var commit = await gh(repoPath('/git/commits/' + headSha));
      var tree = [];
      for (var i = 0; i < p.newFiles.length; i++) {
        var b = await gh(repoPath('/git/blobs'), { method: 'POST', body: { content: await blobToB64(st.newFiles[p.newFiles[i]]), encoding: 'base64' } });
        tree.push({ path: 'drafts/' + p.newFiles[i], mode: '100644', type: 'blob', sha: b.sha });
      }
      var eb = p.editor ? editorBlobs() : {};
      var ek = Object.keys(eb);
      for (var j = 0; j < ek.length; j++) {
        var b2 = await gh(repoPath('/git/blobs'), { method: 'POST', body: { content: await blobToB64(eb[ek[j]]), encoding: 'base64' } });
        tree.push({ path: 'drafts/' + ek[j], mode: '100644', type: 'blob', sha: b2.sha });
      }
      var jb = await gh(repoPath('/git/blobs'), { method: 'POST', body: { content: textToB64(JSON.stringify(p)), encoding: 'base64' } });
      tree.push({ path: 'drafts/draft.json', mode: '100644', type: 'blob', sha: jb.sha });
      var newTree = await gh(repoPath('/git/trees'), { method: 'POST', body: { base_tree: commit.tree.sha, tree: tree } });
      var nc = await gh(repoPath('/git/commits'), { method: 'POST', body: {
        message: 'Admin: Entwurf gespeichert (nicht online)', tree: newTree.sha, parents: [headSha] } });
      try {
        await gh(repoPath('/git/refs/heads/' + DRAFT_BRANCH), { method: 'PATCH', body: { sha: nc.sha, force: true } });
      } catch (e) {
        if (e.status !== 422 && e.status !== 404) throw e;
        await gh(repoPath('/git/refs'), { method: 'POST', body: { ref: 'refs/heads/' + DRAFT_BRANCH, sha: nc.sha } });
      }
      st.remoteDraft = true;
      await saveLocalDraft();
      draftStatus('Entwurf auf GitHub gespeichert um ' + hhmm(p.savedAt));
      toast('Entwurf auf GitHub gespeichert. Die Webseite ist unverändert. Du kannst auf jedem Gerät weitermachen.', 'ok');
    } catch (e) {
      toast('Entwurf speichern fehlgeschlagen: ' + e.message, 'err');
    } finally { btn.disabled = false; btn.textContent = 'Entwurf speichern'; }
  }
  async function fetchRemoteDraft() {
    try {
      var f = await gh(repoPath('/contents/drafts/draft.json?ref=' + DRAFT_BRANCH));
      var d = JSON.parse(b64ToText(f.content)); d.source = 'github';
      return d;
    } catch (e) { if (e.status === 404) return null; throw e; }
  }
  async function fetchRemoteBlob(path) {
    var f = await gh(repoPath('/contents/' + encPath('drafts/' + path) + '?ref=' + DRAFT_BRANCH));
    var b64 = f.content;
    if (!b64) b64 = (await gh(repoPath('/git/blobs/' + f.sha))).content;   // grosse Dateien (> 1 MB)
    return b64ToBlob(b64, path);
  }
  async function deleteRemoteDraft() {
    try { await gh(repoPath('/git/refs/heads/' + DRAFT_BRANCH), { method: 'DELETE' }); }
    catch (e) { if (e.status !== 404 && e.status !== 422) { toast('GitHub-Entwurf konnte nicht gelöscht werden: ' + e.message, 'err'); return; } }
    st.remoteDraft = false;
  }
  async function askDeleteRemote(text) {
    if (st.remoteDraft && confirm(text)) await deleteRemoteDraft();
  }

  // Nach dem Login: gibt es einen Entwurf?
  async function checkDrafts() {
    st.draftHold = true;
    var local = null, remote = null;
    try { local = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); if (local) local.source = 'local'; } catch (e) { local = null; }
    try { remote = await fetchRemoteDraft(); } catch (e) { toast('Konnte nicht prüfen, ob es einen Entwurf auf GitHub gibt: ' + e.message, 'err'); }
    st.remoteDraft = !!remote;
    var list = [local, remote].filter(function (x) { return x && x.content && x.savedAt; })
      .sort(function (a, b) { return b.savedAt.localeCompare(a.savedAt); });
    if (!list.length) { st.draftHold = false; return; }
    showDraftPrompt(list[0], list[1] || null);
  }
  function editorLabel(ref) {
    return { work: 'Werk', svc: 'Leistung', testi: 'Kundenstimme', sec: 'Seitentext', cat: 'Kategorien' }[ref.k] || 'Formular';
  }
  function showDraftPrompt(dr, other) {
    st.editorRef = null;
    st.blockCancel = true;
    openEditor(function (d) {
      d.appendChild(el('h2', { text: 'Du hast einen Entwurf' }));
      d.appendChild(el('p', { text: 'Nicht veröffentlichte Änderungen von ' + niceDate(dr.savedAt) + ', gespeichert ' +
        (dr.source === 'local' ? 'auf diesem Gerät.' : 'auf GitHub (geht auf jedem Gerät).') }));
      var bits = [];
      if (dr.newFiles && dr.newFiles.length) bits.push(dr.newFiles.length + ' neue(s) Bild(er)');
      if (dr.delFiles && dr.delFiles.length) bits.push(dr.delFiles.length + ' gelöschte(s) Bild(er)');
      if (dr.editor) {
        var nImg = 0; (dr.editor.imgs || []).forEach(function (l) { l.forEach(function (x) { if (x.key) nImg++; }); });
        bits.push('ein angefangenes Formular (' + editorLabel(dr.editor.ref) + (nImg ? ', mit ' + nImg + ' neuem Bild' + (nImg > 1 ? 'ern' : '') : '') + '), das wieder geöffnet wird');
      }
      if (bits.length) d.appendChild(el('p', { class: 'a-hint', text: 'Dabei: ' + bits.join(', ') + '.' }));
      if (other) d.appendChild(el('p', { class: 'a-hint', text: 'Es gibt noch einen älteren Entwurf (' +
        (other.source === 'local' ? 'auf diesem Gerät' : 'auf GitHub') + ', ' + niceDate(other.savedAt) + '). Geladen wird der neuere.' }));
      if (dr.baseSha && dr.baseSha !== st.contentSha) d.appendChild(el('p', { class: 'a-warn', text:
        'Achtung: Die Webseite wurde geändert, nachdem dieser Entwurf gespeichert wurde. Wenn du weitermachst und veröffentlichst, ersetzt der Entwurf diese neueren Änderungen.' }));
      var actions = el('div', { class: 'a-actions' });
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-outline btn-small', text: 'Verwerfen', onclick: async function () {
        if (!confirm('Entwurf wirklich verwerfen? Die Änderungen darin sind dann weg.')) return;
        st.blockCancel = false; closeEditor();
        clearLocalDraft();
        await askDeleteRemote('Auch den Entwurf auf GitHub löschen?');
        st.draftHold = false;
      } }));
      actions.appendChild(el('span', { style: 'flex:1' }));
      actions.appendChild(el('button', { type: 'button', class: 'btn btn-primary btn-small', text: 'Weitermachen', onclick: function (e) {
        e.target.disabled = true; e.target.textContent = 'Lade …';
        restoreDraft(dr).catch(function (err) { toast('Entwurf laden fehlgeschlagen: ' + err.message, 'err'); e.target.disabled = false; e.target.textContent = 'Weitermachen'; });
      } }));
      d.appendChild(actions);
    });
  }
  async function restoreDraft(dr) {
    var files = {}, urls = {}, missing = 0;
    for (var i = 0; i < (dr.newFiles || []).length; i++) {
      var path = dr.newFiles[i], blob = null;
      try {
        if (dr.source === 'local') blob = await idbDo('readonly', function (os) { return os.get(path); });
        else blob = await fetchRemoteBlob(path);
      } catch (e) { blob = null; }
      if (blob) { files[path] = blob; urls[path] = URL.createObjectURL(blob); } else missing++;
    }
    var edBlobs = {};
    if (dr.editor && dr.editor.imgs) {
      var keys = [];
      dr.editor.imgs.forEach(function (l) { l.forEach(function (x) { if (x.key) keys.push('editor/' + x.key); }); });
      for (var k = 0; k < keys.length; k++) {
        var eb = null;
        try {
          if (dr.source === 'local') eb = await idbDo('readonly', function (os) { return os.get(keys[k]); });
          else eb = await fetchRemoteBlob(keys[k]);
        } catch (e) { eb = null; }
        if (eb) { eb._dk = keys[k].slice(7); edBlobs[keys[k]] = eb; } else missing++;
      }
    }
    st.content = dr.content;
    st.newFiles = files; st.urls = urls;
    st.delFiles = {}; (dr.delFiles || []).forEach(function (p) { st.delFiles[p] = true; });
    if (dr.source === 'local') idbSaved = Object.assign({}, files, edBlobs);
    st.tab = dr.tab || st.tab;
    st.blockCancel = false; closeEditor();
    st.draftHold = false;
    render();
    setDirty(!!dr.dirty);
    if (dr.editor) reopenEditor(dr.editor, edBlobs);
    saveLocalDraft();
    toast(missing ? 'Entwurf geladen, aber ' + missing + ' Bild(er) fehlen. Bitte prüfen.' : 'Entwurf geladen. Du machst dort weiter, wo du aufgehört hast.', missing ? 'err' : 'ok');
  }
  function findSection(id) {
    return [PORTFOLIO_HEAD, TESTI_HEAD, SUPPORT_SEC].concat(SECTIONS).filter(function (x) { return x.id === id; })[0];
  }
  function reopenEditor(snap, edBlobs) {
    var r = snap.ref;
    try {
      if (r.k === 'work') openWorkEditor(r.a);
      else if (r.k === 'svc') openServiceEditor(r.a);
      else if (r.k === 'testi') openTestimonialEditor(r.a);
      else if (r.k === 'cat') openCatManager(r.a);
      else if (r.k === 'sec') { var sec = findSection(r.a); if (!sec) return; openSectionEditor(sec); }
      else return;
    } catch (e) { return; }
    var cs = editorControls();
    if (cs.length !== snap.vals.length) { toast('Das angefangene Formular ließ sich nicht ganz wiederherstellen. Bitte prüfen.', 'err'); return; }
    cs.forEach(function (c, i) {
      if (c.type === 'checkbox' || c.type === 'radio') c.checked = !!snap.vals[i]; else c.value = snap.vals[i];
      c.dispatchEvent(new Event('input', { bubbles: true }));
      c.dispatchEvent(new Event('change', { bubbles: true }));
    });
    // Bilder im Formular zurückholen
    (snap.imgs || []).forEach(function (saved, i) {
      var l = st.edImgs[i];
      if (!l) return;
      var next = [];
      saved.forEach(function (x) {
        if (x.key) {
          var b = (edBlobs || {})['editor/' + x.key];
          if (b) next.push({ file: x.file, blob: b, url: URL.createObjectURL(b), wm: !!x.wm });
        } else if (x.url) next.push({ file: x.file, blob: null, url: x.url });
      });
      l.items.length = 0; Array.prototype.push.apply(l.items, next);
      l.redraw();
    });
  }

  /* ------------------------------ Veröffentlichen (ein Commit) ------------------------------ */
  async function publish() {
    var btn = $('publish-btn'); btn.disabled = true; btn.textContent = 'Veröffentliche …';
    try {
      // Wurde content.js inzwischen anderswo geändert?
      // Immer am genauen Stand (Commit) prüfen: die Abfrage "am Branch" kann kurz nach einem
      // Veröffentlichen noch die alte Version aus einem Zwischenspeicher liefern.
      var ref = await gh(repoPath('/git/ref/heads/' + encodeURIComponent(st.branch)));
      var headSha = ref.object.sha;
      var cur = await gh(repoPath('/contents/data/content.js?ref=' + headSha));
      if (cur.sha !== st.contentSha) throw new Error('Die Inhalte wurden zwischenzeitlich anderswo geändert (z. B. an einem anderen Gerät). Deine Änderungen sind als Entwurf gesichert: Seite neu laden, „Weitermachen“ wählen und nochmal veröffentlichen.');

      var commit = await gh(repoPath('/git/commits/' + headSha));
      var tree = [];

      var paths = Object.keys(st.newFiles);
      for (var i = 0; i < paths.length; i++) {
        var b = await gh(repoPath('/git/blobs'), { method: 'POST', body: { content: await blobToB64(st.newFiles[paths[i]]), encoding: 'base64' } });
        tree.push({ path: paths[i], mode: '100644', type: 'blob', sha: b.sha });
      }
      var cb = await gh(repoPath('/git/blobs'), { method: 'POST', body: { content: textToB64(serializeContent(st.content)), encoding: 'base64' } });
      tree.push({ path: 'data/content.js', mode: '100644', type: 'blob', sha: cb.sha });
      Object.keys(st.delFiles).forEach(function (p) { tree.push({ path: p, mode: '100644', type: 'blob', sha: null }); });

      var newTree = await gh(repoPath('/git/trees'), { method: 'POST', body: { base_tree: commit.tree.sha, tree: tree } });
      var nc = await gh(repoPath('/git/commits'), { method: 'POST', body: {
        message: 'Admin: Inhalte aktualisiert', tree: newTree.sha, parents: [headSha] } });
      await gh(repoPath('/git/refs/heads/' + encodeURIComponent(st.branch)), { method: 'PATCH', body: { sha: nc.sha } });

      // Zustand zurücksetzen: die neue Version von content.js ist genau der Blob, den wir gerade geschrieben haben
      st.contentSha = cb.sha;
      st.orig = clone(st.content); registerExisting(st.content);
      st.newFiles = {}; st.delFiles = {};
      setDirty(false); render();
      clearLocalDraft();
      toast('Veröffentlicht! In 1 bis 2 Minuten ist es online (dann Ctrl+F5 auf der Seite).', 'ok');
      await askDeleteRemote('Veröffentlicht! Den Entwurf auf GitHub jetzt löschen? (empfohlen, er wird nicht mehr gebraucht)');
    } catch (e) {
      toast('Veröffentlichen fehlgeschlagen: ' + e.message, 'err');
    } finally { btn.disabled = false; btn.textContent = 'Veröffentlichen'; }
  }

  async function discard() {
    if (!confirm('Alle ungespeicherten Änderungen verwerfen?')) return;
    st.content = clone(st.orig); st.newFiles = {}; st.delFiles = {}; st.urls = {};
    setDirty(false); render();
    clearLocalDraft();
    await askDeleteRemote('Auch den Entwurf auf GitHub löschen?');
  }

  /* ------------------------------ Start ------------------------------ */
  document.querySelectorAll('.a-tabs button').forEach(function (b) {
    b.addEventListener('click', function () { st.tab = b.dataset.tab; render(); scheduleDraftSave(); setMenu(false); });
  });
  // Handy: Burger-Menü für Tabs und Konto-Links
  function setMenu(open) {
    $('a-bar').classList.toggle('menu-open', open);
    $('a-burger').setAttribute('aria-expanded', String(open));
    $('a-burger').setAttribute('aria-label', open ? 'Menü schliessen' : 'Menü öffnen');
  }
  $('a-burger').addEventListener('click', function () { setMenu(!$('a-bar').classList.contains('menu-open')); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('a-bar').classList.contains('menu-open')) setMenu(false); });
  // Entwurf: Tippen im Editor, Schliessen des Editors, Verlassen der Seite
  $('editor').addEventListener('input', scheduleDraftSave);
  $('editor').addEventListener('change', scheduleDraftSave);
  $('editor').addEventListener('cancel', function (e) { if (st.blockCancel) e.preventDefault(); });
  $('editor').addEventListener('close', function () {
    // Das close-Ereignis kommt verzögert: ist schon wieder ein Formular offen, nichts zurücksetzen
    if ($('editor').open) return;
    st.editorRef = null; st.editorInit = null; st.edImgs = []; scheduleDraftSave();
  });
  window.addEventListener('pagehide', function () { clearTimeout(draftTimer); saveLocalDraft(); });
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') { clearTimeout(draftTimer); saveLocalDraft(); } });
  $('draft-save').addEventListener('click', saveRemoteDraft);
  $('login-form').addEventListener('submit', async function (e) {
    e.preventDefault();
    var msg = $('login-msg'); msg.textContent = 'Melde an …';
    try { await login($('token').value, $('remember').checked); msg.textContent = ''; }
    catch (err) {
      msg.textContent = err.status === 401 ? 'Token ungültig oder abgelaufen.'
        : err.status === 404 ? 'Repository oder data/content.js nicht gefunden. Stimmt der Token-Zugriff auf „' + GH.repo + '“? Ist data/content.js hochgeladen?'
        : err.message;
    }
  });
  $('logout').addEventListener('click', logout);
  $('publish-btn').addEventListener('click', publish);
  $('discard').addEventListener('click', discard);
  var saved = '';
  try { saved = localStorage.getItem('dlw-admin-token') || sessionStorage.getItem('dlw-admin-token') || ''; } catch (e) {}
  if (saved) {
    $('login-msg').textContent = 'Melde an …';
    login(saved, !!localStorage.getItem('dlw-admin-token')).then(function () { $('login-msg').textContent = ''; })
      .catch(function (err) { $('login-msg').textContent = 'Gespeicherte Anmeldung hat nicht geklappt: ' + err.message; });
  }
})();
