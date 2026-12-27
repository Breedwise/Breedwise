/* ============================================================
   Kennel OS Premium Theme — shared runtime
   Per-site config is the ONLY thing that changes between kennels.
   ============================================================ */
window.KOS = Object.assign({
  api: 'https://jrfdufemonjhafqyacge.supabase.co/functions/v1/kennel-os-api',
  key: 'kos_pk_cbdcd3e978ee40688ab0799f663fc5e9',   // Jungle Bully Family
  // static brand fallbacks (used only if the API is unreachable)
  fallback: { name: 'Jungle Bully Family', short_name: 'JBK',
    tagline: 'Built for your family. Bred to represent ours.',
    accent: '#B08A4A', accent_2: '#C9A96A',
    instagram: 'junglebullykennels', phone: '', email: '' }
}, window.KOS || {});

/* ---- tiny helpers ---- */
const KOSH = {
  qs: (s, r = document) => r.querySelector(s),
  qsa: (s, r = document) => Array.from(r.querySelectorAll(s)),
  esc: (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
  get param(){ return new URLSearchParams(location.search); },
  async api(resource, params = {}) {
    const u = new URL(KOS.api);
    u.searchParams.set('key', KOS.key);
    u.searchParams.set('resource', resource);
    for (const [k, v] of Object.entries(params)) if (v != null) u.searchParams.set(k, v);
    const r = await fetch(u.toString(), { headers: { apikey: 'public' } });
    if (!r.ok) throw new Error(resource + ' ' + r.status);
    return r.json();
  },
  async post(body) {
    const u = new URL(KOS.api); u.searchParams.set('key', KOS.key);
    const r = await fetch(u.toString(), { method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: 'public' }, body: JSON.stringify(body) });
    return r.ok ? r.json() : Promise.reject(r);
  },
  fdate(d, opts) {
    if (!d) return '';
    try { return new Date(d + (String(d).length <= 10 ? 'T00:00:00' : '')).toLocaleDateString('en-US', opts || { year: 'numeric', month: 'long', day: 'numeric' }); }
    catch { return d; }
  }
};

/* ---- branding: theme the whole site from the kennel record ---- */
let BRAND = KOS.fallback;
async function kosBrand() {
  try { const r = await KOSH.api('kennel'); if (r && r.kennel) BRAND = Object.assign({}, KOS.fallback, r.kennel); }
  catch (e) { /* keep fallback */ }
  const root = document.documentElement.style;
  if (BRAND.accent) root.setProperty('--accent', BRAND.accent);
  if (BRAND.accent_2) root.setProperty('--accent-2', BRAND.accent_2);
  const name = BRAND.name || KOS.fallback.name;
  // wordmark + logo
  KOSH.qsa('[data-brand-name]').forEach(e => e.textContent = name);
  KOSH.qsa('[data-brand-tagline]').forEach(e => { if (BRAND.tagline) e.textContent = BRAND.tagline; });
  KOSH.qsa('[data-brand-logo]').forEach(e => {
    if (BRAND.logo_url) { e.innerHTML = '<img src="' + KOSH.esc(BRAND.logo_url) + '" alt="' + KOSH.esc(name) + '">'; }
    else { e.textContent = (BRAND.short_name || name); }
  });
  KOSH.qsa('[data-brand-location]').forEach(e => { if (BRAND.location) e.textContent = BRAND.location; });
  // socials in footer
  const ig = (BRAND.socials && BRAND.socials.instagram) || KOS.fallback.instagram;
  KOSH.qsa('[data-brand-ig]').forEach(e => { if (ig) { e.href = 'https://instagram.com/' + ig.replace('@', ''); } else { e.style.display = 'none'; } });
  document.title = document.title.replace(/\{brand\}/g, name);
  return BRAND;
}

/* ---- nav behaviour ---- */
function kosNav() {
  const h = KOSH.qs('header.nav'); if (!h) return;
  const onScroll = () => h.classList.toggle('scrolled', window.scrollY > 40);
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
  const burger = KOSH.qs('.burger'), links = KOSH.qs('.nav-links');
  if (burger && links) burger.addEventListener('click', () => links.classList.toggle('open'));
  KOSH.qsa('.nav-links a').forEach(a => a.addEventListener('click', () => links && links.classList.remove('open')));
}

/* ---- reveal on scroll ---- */
function kosReveal() {
  const els = KOSH.qsa('.reveal');
  if (!('IntersectionObserver' in window)) { els.forEach(e => e.classList.add('in')); return; }
  const io = new IntersectionObserver((ents) => ents.forEach(en => { if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); } }), { threshold: 0.12 });
  els.forEach(e => io.observe(e));
}

/* ---- dog cards (shared by home + dogs page) ---- */
function dogCard(d) {
  const slug = d.public_slug || d.id;
  const photo = d.photo_url
    ? '<div class="ph"><img loading="lazy" src="' + KOSH.esc(d.photo_url) + '" alt="' + KOSH.esc(d.call_name || d.name) + '"></div>'
    : '<div class="ph ph-empty">' + KOSH.esc((d.call_name || d.name || '?').slice(0, 1)) + '</div>';
  const role = d.role || (d.sex === 'Male' ? 'Sire' : d.sex === 'Female' ? 'Dam' : '');
  const sub = [d.color, d.sex].filter(Boolean).join(' · ');
  return '<article class="card"><a class="cover" href="dog.html?id=' + encodeURIComponent(slug) + '"></a>' + photo +
    '<div class="meta">' + (role ? '<div class="role">' + KOSH.esc(role) + '</div>' : '') +
    '<div class="nm">' + KOSH.esc(d.call_name || d.name) + '</div>' +
    (sub ? '<div class="sub">' + KOSH.esc(sub) + '</div>' : '') + '</div></article>';
}

/* ---- inquiry / application form ---- */
function kosForm(formEl, source) {
  if (!formEl) return;
  formEl.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const data = Object.fromEntries(new FormData(formEl).entries());
    const btn = formEl.querySelector('[type=submit]'); if (btn) { btn.disabled = true; btn.textContent = 'Sending…'; }
    const msg = [data.message, data.household && ('Household: ' + data.household),
      data.dogs && ('Current/past dogs: ' + data.dogs), data.timeline && ('Timeline: ' + data.timeline),
      data.sex_pref && ('Prefers: ' + data.sex_pref), data.match && ('Match notes: ' + data.match)]
      .filter(Boolean).join('\n');
    try {
      await KOSH.post({ name: data.name, email: data.email, phone: data.phone,
        city: data.city, message: msg, source: source || 'JBK Website', notes: msg });
      const ok = formEl.getAttribute('data-ok') || document.getElementById('form-ok');
      if (typeof ok === 'string') { /* selector */ }
      formEl.innerHTML = '<div class="ok-msg"><h3>Application received.</h3><p class="mt-s">Thank you — we read every application personally and reply within one to two days. Watch your inbox (and your spam folder, just in case).</p></div>';
      formEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } catch (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'Submit Application'; }
      alert('Something went wrong sending your application. Please email us directly and we\'ll make it right.');
    }
  });
}

document.addEventListener('DOMContentLoaded', () => { kosBrand(); kosNav(); kosReveal(); });
