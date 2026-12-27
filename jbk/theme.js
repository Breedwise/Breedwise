/* ============================================================
   JBK Modern Heritage theme — shared runtime
   Per-site config: API key + imagery assets (below).
   ============================================================ */
const SQ = 'https://images.squarespace-cdn.com/content/v1/617b801aa4b596168d7d9fc8/';
const img = (p, w) => SQ + p + '?format=' + (w || 1800) + 'w';

window.KOS = Object.assign({
  api: 'https://jrfdufemonjhafqyacge.supabase.co/functions/v1/kennel-os-api',
  key: 'kos_pk_cbdcd3e978ee40688ab0799f663fc5e9',   // Jungle Bully Family
  fallback: { name: 'Jungle Bully Family', short_name: 'JBK',
    tagline: 'Built for your family. Bred to represent ours.',
    instagram: 'junglebullyfamily' },
  // Real JBK imagery pulled from junglebullies.com — swap per kennel / self-host for production.
  assets: {
    hero:       img('1703007727640-WY2QR0GU31HDZD84XLYU/image-asset.jpeg', 2500),
    lifestyle:  img('1702846719297-NP78LJTKRC2ZQLVAXSS5/image-asset.jpeg', 2200),
    founders:   img('d8ef319a-8430-445c-9175-27c5e903354a/SIX_EC9ED5BF-6B22-4A6A-B14E-4C0E73C3BD08.JPG', 1800),
    puppy:      img('95b8f967-90fe-457c-8ddf-14784543b52b/SIX_8C469B84-55E0-4A47-835A-8D067F247A9D.JPG', 1600),
    play:       img('1702915523676-H66AZCYPTHUZ4J0JNV4L/image-asset.jpeg', 1600),
    portrait1:  img('6dfccd65-912d-4206-858c-5689dc5dff89/DSC08428+4.jpg', 1600),
    portrait2:  img('71c87fc5-272a-4d3e-8334-7d9691219d35/IMG_2286.jpg', 1600),
    portrait3:  img('0a47fae6-17e5-4f58-9bda-831975b28245/IMG_7921.png', 1600),
    lookup:     img('1703719587729-VPMM9CCI3A93OJTFPHQM/image-asset.jpeg', 1600),
    jungle:     img('1689960844813-0PBOM0N7UD4JJZCTESL6/image-asset.jpeg', 2200),
    standard:   img('1702482505207-DGCZ91ZW1WUM3HCKB8ND/image-asset.jpeg', 1800)
  }
}, window.KOS || {});
const A = (n) => (window.KOS.assets && window.KOS.assets[n]) || '';

const KOSH = {
  qs:(s,r=document)=>r.querySelector(s), qsa:(s,r=document)=>Array.from(r.querySelectorAll(s)),
  get param(){ return new URLSearchParams(location.search); },
  esc:(s)=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),
  async api(resource, params={}) {
    const u=new URL(KOS.api); u.searchParams.set('key',KOS.key); u.searchParams.set('resource',resource);
    for(const[k,v]of Object.entries(params)) if(v!=null) u.searchParams.set(k,v);
    const r=await fetch(u.toString(),{headers:{apikey:'public'}}); if(!r.ok) throw new Error(resource+' '+r.status); return r.json();
  },
  async post(body){ const u=new URL(KOS.api); u.searchParams.set('key',KOS.key);
    const r=await fetch(u.toString(),{method:'POST',headers:{'Content-Type':'application/json',apikey:'public'},body:JSON.stringify(body)});
    return r.ok?r.json():Promise.reject(r); },
  fdate(d,opts){ if(!d) return ''; try{ return new Date(d+(String(d).length<=10?'T00:00:00':'')).toLocaleDateString('en-US',opts||{year:'numeric',month:'long',day:'numeric'}); }catch{return d} }
};

let BRAND = KOS.fallback;
async function kosBrand(){
  try{ const r=await KOSH.api('kennel'); if(r&&r.kennel) BRAND=Object.assign({},KOS.fallback,r.kennel); }catch(e){}
  const name=BRAND.name||KOS.fallback.name;
  KOSH.qsa('[data-brand-name]').forEach(e=>e.textContent=name);
  KOSH.qsa('[data-brand-tagline]').forEach(e=>{ if(BRAND.tagline) e.textContent=BRAND.tagline; });
  KOSH.qsa('[data-brand-logo]').forEach(e=>{ if(BRAND.logo_url){ e.innerHTML='<img src="'+KOSH.esc(BRAND.logo_url)+'" alt="'+KOSH.esc(name)+'">'; } else { e.textContent=(BRAND.short_name||name); } });
  const ig=(BRAND.socials&&BRAND.socials.instagram)||KOS.fallback.instagram;
  KOSH.qsa('[data-brand-ig]').forEach(e=>{ if(ig){ e.href='https://instagram.com/'+ig.replace('@',''); } else { e.style.display='none'; } });
  document.title=document.title.replace(/\{brand\}/g,name);
  return BRAND;
}

function kosNav(){
  const h=KOSH.qs('header.nav'); if(!h) return;
  const onScroll=()=>h.classList.toggle('scrolled',window.scrollY>40); onScroll();
  window.addEventListener('scroll',onScroll,{passive:true});
  const burger=KOSH.qs('.burger'), links=KOSH.qs('.nav-links');
  if(burger&&links) burger.addEventListener('click',()=>links.classList.toggle('open'));
  KOSH.qsa('.nav-links a').forEach(a=>a.addEventListener('click',()=>links&&links.classList.remove('open')));
}
function kosReveal(){
  const els=KOSH.qsa('.reveal:not(.in)');
  if(!('IntersectionObserver'in window)){ els.forEach(e=>e.classList.add('in')); return; }
  const io=new IntersectionObserver((ents)=>ents.forEach(en=>{ if(en.isIntersecting){ en.target.classList.add('in'); io.unobserve(en.target); } }),{threshold:.12});
  els.forEach(e=>io.observe(e));
}

/* portrait card for the horizontal rail */
function portrait(d){
  const slug=d.public_slug||d.id;
  const ph=d.photo_url?'<img loading="lazy" src="'+KOSH.esc(d.photo_url)+'" alt="'+KOSH.esc(d.call_name||d.name)+'">':'<div class="ph-empty">'+KOSH.esc((d.call_name||d.name||'?').slice(0,1))+'</div>';
  const role=d.role||(d.sex==='Male'?'Sire':d.sex==='Female'?'Dam':'');
  const meta=[d.color].filter(Boolean).join(' · ');
  return '<a class="portrait" href="dog.html?id='+encodeURIComponent(slug)+'">'+ph+
    '<div class="cap">'+(role?'<div class="role">'+KOSH.esc(role)+'</div>':'')+
    '<div class="nm">'+KOSH.esc(d.call_name||d.name)+'</div>'+(meta?'<div class="meta">'+KOSH.esc(meta)+'</div>':'')+'</div></a>';
}

/* inquiry / application */
function kosForm(formEl, source){
  if(!formEl) return;
  formEl.addEventListener('submit', async(ev)=>{
    ev.preventDefault();
    const data=Object.fromEntries(new FormData(formEl).entries());
    const btn=formEl.querySelector('[type=submit]'); if(btn){ btn.disabled=true; btn.textContent='Sending…'; }
    const msg=[data.message, data.household&&('Household: '+data.household), data.lifestyle&&('Lifestyle: '+data.lifestyle),
      data.personality&&('Looking for: '+data.personality), data.experience&&('Experience: '+data.experience),
      data.timeline&&('Timeline: '+data.timeline)].filter(Boolean).join('\n');
    try{
      await KOSH.post({ name:data.name, email:data.email, phone:data.phone, city:data.city, message:msg, source:source||'JBK Website', notes:msg });
      formEl.innerHTML='<div class="ok-msg"><h3>Your application is in.</h3><p class="mt-s" style="margin-bottom:0">Thank you — we read every application personally and reply within one to two days. Watch your inbox (and your spam folder, just in case).</p></div>';
      formEl.scrollIntoView({behavior:'smooth',block:'center'});
    }catch(e){ if(btn){ btn.disabled=false; btn.textContent='Submit'; } alert('Something went wrong sending your application. Please email us directly and we\'ll make it right.'); }
  });
}

document.addEventListener('DOMContentLoaded',()=>{ kosBrand(); kosNav(); kosReveal(); });
