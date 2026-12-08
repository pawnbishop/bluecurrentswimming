/* BlueCurrent live mode: connects the page to Supabase. Does nothing unless config.js is filled in.
   Security note: everything here is convenience. Real protection is Row Level Security in the database. */
(function () {
  if (!window.BC_LIVE || !window.supabase) return;
  var C = window.BC_CONFIG;
  try { C.SUPABASE_URL = new URL(String(C.SUPABASE_URL).trim()).origin; } catch (e) { console.error('Invalid SUPABASE_URL in config.js'); return; }   // strips trailing slash or extra path
  C.SUPABASE_ANON_KEY = String(C.SUPABASE_ANON_KEY).trim();
  var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var isAdmin = false, ready = false, last = '', busy = false, timer = null, tsToken = '';

  // ---------- mapping between page state and database rows ----------
  function fromProg(r) { return { s: r.slug, cat: r.category, n: r.name, l: r.level, t: r.format, d: r.description, price: r.price_kes, months: r.months, pub: r.published }; }
  function toProg(p, i) { return { slug: p.s, category: p.cat, name: p.n, level: p.l, format: p.t || '', description: p.d || '', price_kes: p.price || 0, months: p.months || 0, published: p.pub !== false, sort_order: i + 1 }; }
  function fromCoach(r) { return { id: r.id, name: r.name, role: r.role, bio: r.bio, levels: r.levels || [], photo: r.photo_url || '' }; }
  function snap() {
    return JSON.stringify({ P: P, wa: S.wa, open: S.open, bundle: S.bundle, f: S.f, c: S.c, posts: S.posts });
  }
  function status(t, bad) {
    var el = $('sync');
    if (!el) { el = document.createElement('div'); el.id = 'sync'; el.className = 'warn'; var v = $('v-editor'); if (v) v.querySelector('.wrap').insertBefore(el, v.querySelector('.wrap').children[2]); else return; }
    el.style.color = bad ? '#e5484d' : ''; el.textContent = t;
  }

  // ---------- load public data ----------
  async function load() {
    var r = await Promise.all([
      sb.from('programmes').select('*').order('sort_order'),
      sb.from('coaches').select('*').order('sort_order'),
      sb.from('site_settings').select('value').eq('key', 'site').maybeSingle()
    ]);
    if (!r[0].error) { P.length = 0; r[0].data.forEach(function (x) { P.push(fromProg(x)); }); }
    if (!r[1].error) { S.c = r[1].data.map(fromCoach); }
    var v = r[2].data && r[2].data.value;
    if (v) { S.wa = v.wa || S.wa; S.open = !!v.open; S.bundle = v.bundle || 0; if (v.founder) { S.f.name = v.founder.name; S.f.role = v.founder.role; S.f.bio = v.founder.bio; S.f.photo = v.founder.photo || S.f.photo; } }
  }
  async function loadPosts(member) {
    S.posts = [];
    if (member) {
      var r = await sb.from('resource_posts').select('*').order('created_at', { ascending: false });
      if (!r.error) S.posts = r.data.map(function (x) { return { id: x.id, plat: x.platform, title: x.title, by: x.posted_by, url: x.url }; });
    }
  }

  // ---------- auth state ----------
  async function refreshUser() {
    var ses = (await sb.auth.getSession()).data.session, member = false;
    isAdmin = false;
    if (ses) {
      member = true;
      var roles = await sb.from('user_roles').select('role').eq('user_id', ses.user.id);
      isAdmin = !roles.error && roles.data.some(function (x) { return x.role === 'admin' || x.role === 'super_admin'; });
    }
    window.MEM = member;
    await load(); await loadPosts(member);
    last = snap();
    var lg = document.querySelector('header a[href="#login"], header a[data-out]');
    if (lg) { if (member) { lg.textContent = 'Log out'; lg.setAttribute('data-out', '1'); lg.setAttribute('href', '#'); } else { lg.textContent = 'Log in'; lg.removeAttribute('data-out'); lg.setAttribute('href', '#login'); } }
    var demo = document.querySelector('a[href="#admin-editor"]'); if (demo) demo.hidden = !isAdmin;
    var w = document.querySelector('#v-editor .warn'); if (w) w.textContent = 'Live mode: changes you make here are saved to the database automatically.';
    ready = true;
    guard();
    window.renderSite();
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-out]');
    if (a) { e.preventDefault(); sb.auth.signOut().then(function () { location.hash = ''; return refreshUser(); }); }
  });
  function guard() {
    if (location.hash === '#admin-editor') {
      if (!ready) { $('v-editor').hidden = true; return; }
      if (!isAdmin) { $('v-editor').hidden = true; location.hash = 'admin-login'; }
    }
  }
  addEventListener('hashchange', guard);
  sb.auth.onAuthStateChange(function (ev) { if (ev === 'SIGNED_OUT' && ready) refreshUser(); });

  // ---------- admin saves: wrap renderSite and push changes ----------
  var origRender = window.renderSite;
  window.renderSite = function () {
    origRender.apply(this, arguments);
    if (isAdmin && ready) { clearTimeout(timer); timer = setTimeout(push, 800); }
  };
  async function upload(o, k, name) {
    var v = o[k]; if (!v || v.indexOf('data:') !== 0) return;
    var blob = await (await fetch(v)).blob();
    var path = name + '-' + Date.now() + '.jpg';
    var up = await sb.storage.from('media').upload(path, blob, { contentType: 'image/jpeg' });
    if (up.error) throw up.error;
    o[k] = sb.storage.from('media').getPublicUrl(path).data.publicUrl;
  }
  async function push() {
    if (!isAdmin || busy || snap() === last) return;
    busy = true; status('Saving…');
    try {
      await upload(S.f, 'photo', 'founder');
      for (var i = 0; i < S.c.length; i++) { S.c[i].id = S.c[i].id || crypto.randomUUID(); await upload(S.c[i], 'photo', 'coach'); }
      S.posts.forEach(function (p) { p.id = p.id || crypto.randomUUID(); });
      var e1 = await sb.from('programmes').upsert(P.map(toProg), { onConflict: 'slug' }); if (e1.error) throw e1.error;
      var cur = await sb.from('programmes').select('slug'); var keep = P.map(function (p) { return p.s; });
      var gone = (cur.data || []).map(function (x) { return x.slug; }).filter(function (s) { return keep.indexOf(s) < 0; });
      if (gone.length) { var d1 = await sb.from('programmes').delete().in('slug', gone); if (d1.error) throw new Error('Cannot delete a programme that has bookings. Unpublish it instead.'); }
      var e2 = await sb.from('site_settings').upsert({ key: 'site', value: { wa: S.wa, open: S.open, bundle: S.bundle || 0, founder: { name: S.f.name, role: S.f.role, bio: S.f.bio, photo: S.f.photo } }, updated_at: new Date().toISOString() }); if (e2.error) throw e2.error;
      await syncList('coaches', S.c, function (c, i) { return { id: c.id, name: c.name, role: c.role, bio: c.bio, levels: c.levels, photo_url: c.photo || null, sort_order: i + 1 }; });
      await syncList('resource_posts', S.posts, function (p) { return { id: p.id, platform: p.plat, title: p.title, posted_by: p.by || '', url: p.url }; });
      last = snap(); status('Saved to the database ✓');
    } catch (err) { status('Could not save: ' + (err.message || 'unknown error') + '. Reload the page to see what is stored.', true); }
    busy = false;
  }
  async function syncList(table, arr, map) {
    if (arr.length) { var u = await sb.from(table).upsert(arr.map(map), { onConflict: 'id' }); if (u.error) throw u.error; }
    var cur = await sb.from(table).select('id'); var keep = arr.map(function (x) { return x.id; });
    var gone = (cur.data || []).map(function (x) { return x.id; }).filter(function (id) { return keep.indexOf(id) < 0; });
    if (gone.length) { var d = await sb.from(table).delete().in('id', gone); if (d.error) throw d.error; }
  }

  // ---------- login forms ----------
  function msg(f, t, bad) { var m = f.querySelector('.formMsg'); m.style.color = bad ? '#e5484d' : ''; m.textContent = t; }
  function bindLogin(sel, staff) {
    var f = document.querySelector(sel); if (!f) return;
    f.addEventListener('submit', async function (e) {
      var inp = f.querySelectorAll('input');
      var r = await sb.auth.signInWithPassword({ email: inp[0].value.trim(), password: inp[1].value });
      if (r.error) { msg(f, 'Login failed. Check your details, and make sure you confirmed your email.', true); return; }
      await refreshUser();
      if (staff && !isAdmin) { await sb.auth.signOut(); await refreshUser(); msg(f, 'This account is not authorised for staff access.', true); return; }
      msg(f, 'Logged in.'); location.hash = staff ? 'admin-editor' : 'resources';
    });
  }
  bindLogin('form[data-k="login"]', false);
  bindLogin('form[data-k="admin"]', true);

  // ---------- registration through the server-side guard ----------
  if (C.TURNSTILE_SITE_KEY) {
    var s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true;
    s.onload = function () { var d = document.createElement('div'); $('rf').insertBefore(d, $('rf').querySelector('button[type=submit]')); window.turnstile.render(d, { sitekey: C.TURNSTILE_SITE_KEY, callback: function (t) { tsToken = t; } }); };
    document.head.appendChild(s);
  }
  $('rf').addEventListener('submit', async function () {
    var f = $('rf'), g = $;
    var errs = [nameErr(g('r-n').value), emailErr(g('r-e').value), phoneErr(g('r-p').value)].filter(Boolean);
    var w = g('r-w').value;
    if (errs.length || w.length < 8 || !/[A-Za-z]/.test(w) || !/\d/.test(w) || !g('r-c').checked || g('r-h').value || Date.now() - T0 < 4000) return;   // front-end handler already explained
    msg(f, 'Creating your account…');
    try {
      var hdr = { 'Content-Type': 'application/json', apikey: C.SUPABASE_ANON_KEY };
      if (C.SUPABASE_ANON_KEY.indexOf('eyJ') === 0) hdr.Authorization = 'Bearer ' + C.SUPABASE_ANON_KEY;
      var res = await fetch(C.SUPABASE_URL + '/functions/v1/register', {
        method: 'POST', headers: hdr,
        body: JSON.stringify({ full_name: g('r-n').value, email: g('r-e').value, phone: g('r-p').value, password: w, hp: g('r-h').value, elapsed: Date.now() - T0, turnstile: tsToken })
      });
      var j = {}; try { j = await res.json(); } catch (x) { /* non-JSON reply */ }
      if (!res.ok) console.error('register failed', res.status, j);
      msg(f, res.ok ? j.message : ((j.error || j.message || 'Could not register.') + ' (code ' + res.status + ')'), !res.ok);
      if (window.turnstile && tsToken) { window.turnstile.reset(); tsToken = ''; }
    } catch (e) { console.error('register network error', e); msg(f, 'Network error: the signup service could not be reached (function not deployed, or ALLOWED_ORIGIN does not match this site address).', true); }
  });

  refreshUser().catch(function () { ready = true; });
})();
