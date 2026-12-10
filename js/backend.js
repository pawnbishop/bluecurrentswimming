/* BlueCurrent live mode: connects the page to Supabase. Does nothing unless config.js is filled in.
   Security note: everything here is convenience. Real protection is Row Level Security in the database. */
(function () {
  if (!window.BC_LIVE || !window.supabase) return;
  var C = window.BC_CONFIG;
  try { C.SUPABASE_URL = new URL(String(C.SUPABASE_URL).trim()).origin; } catch (e) { console.error('Invalid SUPABASE_URL in config.js'); return; }   // strips trailing slash or extra path
  C.SUPABASE_ANON_KEY = String(C.SUPABASE_ANON_KEY).trim();
  // Capture what the email link brought back BEFORE supabase-js cleans the address bar.
  var RAWH = location.hash.replace(/^#/, '');
  var AUTHP = new URLSearchParams(RAWH.indexOf('=') > -1 ? RAWH : location.search.replace(/^\?/, ''));
  var authErr = AUTHP.get('error_code') || AUTHP.get('error'), authType = AUTHP.get('type'), hadToken = !!AUTHP.get('access_token');
  var sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  var $ = function (id) { return document.getElementById(id); };
  var isSuper = false, isAdmin = false, ready = false, last = '', busy = false, timer = null, tsToken = '';

  // ---------- mapping between page state and database rows ----------
  function fromProg(r) { return { s: r.slug, cat: r.category, n: r.name, l: r.level, t: r.format, d: r.description, price: r.price_kes, months: r.months, pub: r.published }; }
  function toProg(p, i) { return { slug: p.s, category: p.cat, name: p.n, level: p.l, format: p.t || '', description: p.d || '', price_kes: p.price || 0, months: p.months || 0, published: p.pub !== false, sort_order: i + 1 }; }
  function fromCoach(r) { return { id: r.id, name: r.name, role: r.role, bio: r.bio, levels: r.levels || [], photo: r.photo_url || '' }; }
  function snap() {
    return JSON.stringify({ P: P, wa: S.wa, open: S.open, bundle: S.bundle, f: S.f, c: S.c, posts: S.posts, ev: S.events, gl: S.gallery, info: S.info, hero: S.hero });
  }
  function toast(text, bad) {
    var t = $('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.setAttribute('role', 'status'); t.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);bottom:calc(18px + env(safe-area-inset-bottom,0px));z-index:60;max-width:92vw;padding:12px 18px;border-radius:10px;color:#fff;font-size:15px;box-shadow:0 4px 18px rgba(0,0,0,.35)'; document.body.appendChild(t); }
    t.style.background = bad ? '#a33a2a' : '#0a7a4b'; t.textContent = text; t.hidden = false;
    clearTimeout(t._h); t._h = setTimeout(function () { t.hidden = true; }, bad ? 9000 : 3500);
  }
  function status(t, bad, quiet) {
    var el = $('sync');
    if (!el) { var v = $('v-editor'); var w = v && v.querySelector('.wrap'); if (w) { el = document.createElement('div'); el.id = 'sync'; el.className = 'warn'; w.insertBefore(el, w.children[2] || null); } }
    if (el) { el.style.color = bad ? '#e5484d' : ''; el.textContent = t; }
    if (!quiet) toast(t, bad);
  }
  function editorMsgs(text, bad) {
    document.querySelectorAll('#v-editor .formMsg').forEach(function (m) {
      if (/^(Saved|Saving|Photo added|Coach added|Post added|✓|✗)/.test(m.textContent)) { m.style.color = bad ? '#e5484d' : ''; m.textContent = text; }
    });
  }

  // ---------- load public data ----------
  async function load() {
    var r = await Promise.all([
      sb.from('programmes').select('*').order('sort_order'),
      sb.from('coaches').select('*').order('sort_order'),
      sb.from('site_settings').select('value').eq('key', 'site').maybeSingle(),
      sb.from('events').select('*').order('starts_at'),
      sb.from('gallery_items').select('*').order('sort_order')
    ]);
    if (!r[3].error) S.events = r[3].data.map(function (x) { return { id: x.id, title: x.title, desc: x.description, venue: x.venue, start: x.starts_at, price: x.price_kes, pub: x.published }; });
    if (!r[4].error) S.gallery = r[4].data.map(function (x) { return { id: x.id, url: x.url, caption: x.caption, alt: x.alt_text, cat: x.category, pub: x.published }; });
    if (!r[0].error) { P.length = 0; r[0].data.forEach(function (x) { P.push(fromProg(x)); }); }
    if (!r[1].error) { S.c = r[1].data.map(fromCoach); }
    var v = r[2].data && r[2].data.value;
    if (v) { if (v.hero) S.hero = { title: v.hero.title || S.hero.title, text: v.hero.text || '', video: v.hero.video || '', image: v.hero.image || (v.hero.none ? '' : S.hero.image), alt: v.hero.alt || (v.hero.none ? '' : S.hero.alt), none: !!v.hero.none }; if (v.info) S.info = { email: v.info.email || '', address: v.info.address || '', hours: v.info.hours || '' }; S.wa = v.wa || S.wa; S.open = !!v.open; S.bundle = v.bundle || 0; if (v.founder) { S.f.name = v.founder.name; S.f.role = v.founder.role; S.f.bio = v.founder.bio; S.f.photo = v.founder.photo || S.f.photo; } }
  }
  async function loadPosts(member) {
    S.posts = [];
    if (member) {
      var r = await sb.from('resource_posts').select('*').order('created_at', { ascending: false });
      if (!r.error) S.posts = r.data.map(function (x) { return { id: x.id, plat: x.platform, title: x.title, by: x.posted_by, url: x.url }; });
    }
  }

  // ---------- friendly banner (email confirmed / link expired / resend) ----------
  function banner(text, good, resend, secs) {
    var old = $('cbanner'); if (old) old.remove();
    var d = document.createElement('div'); d.id = 'cbanner'; d.setAttribute('role', 'status');
    d.style.cssText = 'position:fixed;left:0;right:0;top:calc(60px + env(safe-area-inset-top,0px));z-index:45;padding:14px 18px;font-size:15px;color:#fff;text-align:center;background:' + (good ? '#0a7a4b' : '#a33a2a');
    var t = document.createElement('div'); t.textContent = text; d.appendChild(t);
    if (resend) {
      var em = document.createElement('input'); em.type = 'email'; em.placeholder = 'Your email'; em.autocomplete = 'email'; em.style.cssText = 'margin:10px 6px 0;padding:8px;border-radius:6px;border:0;max-width:240px';
      var bt = document.createElement('button'); bt.textContent = 'Send a new link'; bt.className = 'btn'; bt.style.cssText = 'padding:8px 14px;margin-top:10px';
      bt.onclick = async function () {
        var v = em.value.trim(); if (!v) return;
        await sb.auth.resend({ type: 'signup', email: v, options: { emailRedirectTo: location.origin + location.pathname } });
        t.textContent = 'If that email has an unconfirmed account, a new link has been sent. Check your inbox and spam folder.';
        em.remove(); bt.remove();
      };
      d.append(em, bt);
    }
    var x = document.createElement('button'); x.textContent = '×'; x.setAttribute('aria-label', 'Dismiss'); x.style.cssText = 'position:absolute;right:10px;top:6px;background:none;border:0;color:#fff;font-size:22px;cursor:pointer';
    x.onclick = function () { d.remove(); }; d.appendChild(x);
    document.body.appendChild(d);
    if (secs) setTimeout(function () { if (d.parentNode) d.remove(); }, secs * 1000);
  }
  function handleAuthRedirect() {
    if (authErr) {
      var expired = authErr === 'otp_expired' || authErr === 'access_denied';
      banner(expired ? 'This confirmation link has expired or was already used. If you already confirmed, just log in. Otherwise request a new link:' : 'We could not confirm your email. Request a new link:', false, true);
    } else if (hadToken && authType === 'signup') {
      banner(window.MEM ? '✓ Email confirmed. Your account is active and you are logged in.' : '✓ Email confirmed. Your account is active. Please log in.', true, false);
    } else if (hadToken) { return; }
    else return;
    history.replaceState(null, '', location.pathname);   // remove tokens from the address bar
  }

  function adminLink() {
    var t = document.querySelector('header .tools'), a = $('adminLink'); if (!t) return;
    if (isAdmin && !a) { a = document.createElement('a'); a.id = 'adminLink'; a.className = 'btn ghost'; a.href = '#admin-editor'; a.textContent = 'Admin'; a.style.cssText = 'padding:7px 14px;font-size:14px'; t.insertBefore(a, t.firstChild); }
    if (!isAdmin && a) a.remove();
  }
  async function loadStaff() {
    var el = $('stlist'); if (!el) return; el.innerHTML = '';
    var r = await sb.rpc('list_staff');
    if (r.error) { el.textContent = 'Could not load staff: ' + r.error.message; return; }
    (r.data || []).forEach(function (x) {
      var d = document.createElement('div'); d.className = 'card';
      var h = document.createElement('h3'); h.textContent = x.email; var p = document.createElement('p'); p.textContent = x.role === 'super_admin' ? 'Super admin' : 'Admin';
      var bt = document.createElement('button'); bt.className = 'rm'; bt.textContent = 'Remove access';
      bt.onclick = async function () {
        if (!bt.dataset.c) { bt.dataset.c = 1; bt.textContent = 'Tap again to confirm'; return; }
        var rr = await sb.rpc('remove_role', { p_email: x.email, p_role: x.role });
        if (rr.error) toast('✗ ' + rr.error.message, true); else { toast('✓ Access removed'); loadStaff(); }
      };
      d.append(h, p, bt); el.appendChild(d);
    });
    if (!(r.data || []).length) el.textContent = 'No staff yet.';
  }
  var stAdd = $('st-add');
  if (stAdd) stAdd.onclick = async function () {
    var em = $('st-email').value.trim().toLowerCase(), role = $('st-role').value, m = $('st-msg');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { m.style.color = '#e5484d'; m.textContent = 'Enter a valid email address.'; return; }
    m.style.color = ''; m.textContent = 'Saving…';
    var r = await sb.rpc('assign_role', { p_email: em, p_role: role });
    if (r.error) { m.style.color = '#e5484d'; m.textContent = '✗ ' + r.error.message; toast('✗ ' + r.error.message, true); return; }
    m.textContent = '✓ Access granted. They can log in via Staff in the footer.'; toast('✓ Access granted'); $('st-email').value = ''; loadStaff();
  };

  // ---------- auth state ----------
  async function refreshUser() {
    var ses = (await sb.auth.getSession()).data.session, member = false;
    isAdmin = false; isSuper = false;
    if (ses) {
      member = true;
      var roles = await sb.from('user_roles').select('role').eq('user_id', ses.user.id);
      isAdmin = !roles.error && roles.data.some(function (x) { return x.role === 'admin' || x.role === 'super_admin'; });
      isSuper = !roles.error && roles.data.some(function (x) { return x.role === 'super_admin'; });
    }
    window.MEM = member;
    await load(); await loadPosts(member);
    last = snap();
    var lg = document.querySelector('header a[href="#login"], header a[data-out]');
    if (lg) { if (member) { lg.textContent = 'Log out'; lg.setAttribute('data-out', '1'); lg.setAttribute('href', '#'); } else { lg.textContent = 'Log in'; lg.removeAttribute('data-out'); lg.setAttribute('href', '#login'); } }
    var demo = document.querySelector('a[href="#admin-editor"]'); if (demo) demo.hidden = !isAdmin;
    var w = document.querySelector('#v-editor .warn'); if (w) w.textContent = 'Live mode: changes you make here are saved to the database automatically.';
    ready = true;
    adminLink();
    if ($('staffbox')) { $('staffbox').hidden = !isSuper; if (isSuper) loadStaff(); }
    if (ses && isAdmin) status('Signed in as ' + ses.user.email + ' (admin). Changes save automatically.', false, true);
    guard();
    window.renderSite();
  }
  document.addEventListener('click', function (e) {
    var a = e.target.closest && e.target.closest('a[data-out]');
    if (a) { e.preventDefault(); sb.auth.signOut().then(function () { location.hash = ''; return refreshUser(); }).then(function () { banner('✓ You have been logged out.', true, false, 5); }); }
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
  var origRender = window.renderSite, again = false;
  window.renderSite = function () {
    try { origRender.apply(this, arguments); } catch (e) { console.error('renderSite error', e); }   // a display error must never block saving
    if (!ready) return;
    if (isAdmin) { clearTimeout(timer); timer = setTimeout(push, 600); }
    else if ($('v-editor') && !$('v-editor').hidden && snap() !== last) { toast('You are not signed in as an admin, so changes are NOT saved.', true); last = snap(); }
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
    if (!isAdmin || !ready) return;
    if (busy) { again = true; return; }
    if (snap() === last) return;
    busy = true; var ok = false;
    status('Saving…', false, true); editorMsgs('Saving…');
    try {
      await upload(S.f, 'photo', 'founder');
      await upload(S.hero, 'image', 'hero');
      for (var i = 0; i < S.c.length; i++) { S.c[i].id = S.c[i].id || crypto.randomUUID(); await upload(S.c[i], 'photo', 'coach'); }
      S.posts.forEach(function (p) { p.id = p.id || crypto.randomUUID(); });
      S.events.forEach(function (x) { x.id = x.id || crypto.randomUUID(); });
      for (var gi = 0; gi < S.gallery.length; gi++) { S.gallery[gi].id = S.gallery[gi].id || crypto.randomUUID(); await upload(S.gallery[gi], 'url', 'gallery'); }
      var e1 = await sb.from('programmes').upsert(P.map(toProg), { onConflict: 'slug' }); if (e1.error) throw e1.error;
      var cur = await sb.from('programmes').select('slug'); var keep = P.map(function (p) { return p.s; });
      var gone = (cur.data || []).map(function (x) { return x.slug; }).filter(function (s) { return keep.indexOf(s) < 0; });
      if (gone.length) { var d1 = await sb.from('programmes').delete().in('slug', gone); if (d1.error) throw new Error('Cannot delete a programme that has bookings. Unpublish it instead.'); }
      var e2 = await sb.from('site_settings').upsert({ key: 'site', value: { wa: S.wa, open: S.open, bundle: S.bundle || 0, info: S.info, hero: S.hero, founder: { name: S.f.name, role: S.f.role, bio: S.f.bio, photo: S.f.photo } }, updated_at: new Date().toISOString() }); if (e2.error) throw e2.error;
      await syncList('coaches', S.c, function (c, i) { return { id: c.id, name: c.name, role: c.role, bio: c.bio, levels: c.levels, photo_url: c.photo || null, sort_order: i + 1 }; });
      await syncList('events', S.events, function (x) { return { id: x.id, title: x.title, description: x.desc || '', venue: x.venue || '', starts_at: x.start, price_kes: x.price || 0, published: x.pub !== false }; });
      await syncList('gallery_items', S.gallery, function (x, i) { return { id: x.id, url: x.url, caption: x.caption || '', alt_text: x.alt, category: x.cat, published: x.pub !== false, sort_order: i + 1 }; });
      await syncList('resource_posts', S.posts, function (p) { return { id: p.id, platform: p.plat, title: p.title, posted_by: p.by || '', url: p.url }; });
      var v1 = await sb.from('site_settings').select('value').eq('key', 'site').maybeSingle();
      if (v1.error || !v1.data || v1.data.value.open !== S.open || (v1.data.value.bundle || 0) !== (S.bundle || 0)) throw new Error('The database did not keep the change. Check that this account has the admin role.');
      var v2 = await sb.from('programmes').select('slug');
      if (v2.error || v2.data.length !== P.length) throw new Error('Programmes were not saved correctly.');
      last = snap(); ok = true;
      status('✓ Saved to the database', false); editorMsgs('✓ Saved to the database');
    } catch (err) {
      var m = ((err && err.message) || String(err)) + (err && err.code ? ' (' + err.code + ')' : '');
      console.error('save failed', err);
      status('✗ Not saved: ' + m, true); editorMsgs('✗ Not saved: ' + m, true);
    }
    busy = false;
    if (ok && (again || snap() !== last)) { again = false; setTimeout(push, 300); }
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
    f.addEventListener('submit', async function () {
      var inp = f.querySelectorAll('input');
      msg(f, 'Signing in…');
      var r = await sb.auth.signInWithPassword({ email: inp[0].value.trim(), password: inp[1].value });
      if (r.error) {
        var unconf = /confirm/i.test(r.error.message || '');
        msg(f, unconf ? 'Please confirm your email first.' : 'Login failed. Check your email and password.', true);
        if (unconf) banner('Your email is not confirmed yet. Open the link we emailed you, or request a new one:', false, true);
        return;
      }
      try { await refreshUser(); } catch (e) { console.error('refreshUser failed', e); }
      if (staff && !isAdmin) { await sb.auth.signOut(); try { await refreshUser(); } catch (e) { /* ignore */ } msg(f, 'This account is not authorised for staff access.', true); return; }
      inp[1].value = ''; msg(f, '');
      var meta = (r.data && r.data.user && r.data.user.user_metadata) || {};
      var nm = String(meta.full_name || '').split(' ')[0];
      banner('✓ Login successful' + (nm ? '. Welcome, ' + nm + '!' : '!'), true, false, 6);
      location.hash = staff ? 'admin-editor' : '';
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
      if (res.ok) { banner('✓ Registration successful! ' + j.message, true, false, 15); f.reset(); T0 = Date.now(); location.hash = ''; }
      if (window.turnstile && tsToken) { window.turnstile.reset(); tsToken = ''; }
    } catch (e) { console.error('register network error', e); msg(f, 'Network error: the signup service could not be reached (function not deployed, or ALLOWED_ORIGIN does not match this site address).', true); }
  });

  refreshUser().then(handleAuthRedirect).catch(function () { ready = true; handleAuthRedirect(); });
})();
