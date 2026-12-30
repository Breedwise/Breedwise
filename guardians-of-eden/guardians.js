/* ===== Guardians of Eden ===== */
(function(){
  "use strict";

  // year
  var yr = document.getElementById('yr'); if (yr) yr.textContent = new Date().getFullYear();

  // nav solid on scroll
  var nav = document.getElementById('nav');
  function onScroll(){ if (window.scrollY > 40) nav.classList.add('solid'); else nav.classList.remove('solid'); }
  window.addEventListener('scroll', onScroll, {passive:true}); onScroll();

  // mobile nav
  var burger = document.getElementById('burger'), mnav = document.getElementById('mnav');
  if (burger) burger.addEventListener('click', function(){ mnav.classList.toggle('open'); });
  if (mnav) mnav.querySelectorAll('a').forEach(function(a){ a.addEventListener('click', function(){ mnav.classList.remove('open'); }); });

  // reveal on scroll
  var io = new IntersectionObserver(function(entries){
    entries.forEach(function(e){ if (e.isIntersecting){ e.target.classList.add('in'); io.unobserve(e.target); } });
  }, {threshold:.12, rootMargin:'0px 0px -8% 0px'});
  document.querySelectorAll('.rv').forEach(function(el){ io.observe(el); });

  // dream selector
  var picks = {color:null, temperament:null};
  document.querySelectorAll('.opt-set').forEach(function(set){
    var group = set.getAttribute('data-group');
    set.querySelectorAll('.opt').forEach(function(opt){
      opt.addEventListener('click', function(){
        set.querySelectorAll('.opt').forEach(function(o){ o.classList.remove('on'); });
        opt.classList.add('on');
        picks[group] = opt.getAttribute('data-val');
        renderDream();
      });
    });
  });
  var out = document.getElementById('dreamOut');
  var dreamBtn = document.getElementById('dreamBtn');
  function renderDream(){
    if (!out) return;
    var c = picks.color || '—', t = picks.temperament || '—';
    out.innerHTML = 'Your ideal guardian: a <b>'+c+'</b> Cane Corso with a <b>'+t+'</b> temperament.';
    // carry the match to the Apply page (or prefill the form if it's on this page)
    var q = [];
    if (picks.color) q.push('color=' + encodeURIComponent(picks.color));
    if (picks.temperament) q.push('temperament=' + encodeURIComponent(picks.temperament));
    if (dreamBtn) dreamBtn.href = 'apply.html' + (q.length ? '?' + q.join('&') : '');
    var fc = document.getElementById('f-color'), ft = document.getElementById('f-temp');
    if (picks.color && fc) fc.value = picks.color;
    if (picks.temperament && ft) ft.value = picks.temperament;
  }

  // ===== Apply page: prefill from URL params (?color=&temperament=&puppy=) =====
  (function(){
    var qs = new URLSearchParams(window.location.search);
    var color = qs.get('color'), temp = qs.get('temperament'), puppy = qs.get('puppy');
    var fc = document.getElementById('f-color'), ft = document.getElementById('f-temp'),
        fp = document.getElementById('f-puppy'), banner = document.getElementById('inquiring'), fmsg = document.getElementById('f-msg');
    if (color && fc) fc.value = color;
    if (temp && ft) ft.value = temp;
    if (puppy){
      if (fp) fp.value = puppy;
      if (banner){ banner.style.display = 'block'; banner.innerHTML = 'You\u2019re inquiring about <b>' + puppy.replace(/[<>]/g,'') + '</b> \u2014 from the Viking Litter.'; }
      if (fmsg && !fmsg.value) fmsg.value = 'I\u2019m interested in ' + puppy.replace(/[<>]/g,'') + '. ';
    }
  })();

  // ===== inquiry form =====
  // Kennel OS public endpoint. Replace __KOS_KEY__ once the Guardians of Eden kennel is provisioned.
  var KOS = 'https://jrfdufemonjhafqyacge.supabase.co/functions/v1/kennel-os-api?key=kos_pk_194d34d0501d41b2a58ed0e3d20376e4';
  var OWNER_EMAIL = 'phbalance0904@gmail.com'; // Guardians of Eden inbox (mailto fallback only)
  var form = document.getElementById('inqForm');
  var msg = document.getElementById('formMsg');
  var btn = document.getElementById('f-submit');

  function show(type, text){ msg.className = 'msg ' + type; msg.textContent = text; }
  function val(id){ var el = document.getElementById(id); return el ? el.value.trim() : ''; }

  if (form) form.addEventListener('submit', function(e){
    e.preventDefault();

    var first = val('f-first'), last = val('f-last'), email = val('f-email'),
        phone = val('f-phone'), color = val('f-color'), temp = val('f-temp'), message = val('f-msg');

    if (!first){ show('err','Please enter your first name.'); document.getElementById('f-first').focus(); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)){ show('err','Please enter a valid email address.'); document.getElementById('f-email').focus(); return; }
    if ((phone.match(/\d/g)||[]).length < 10){ show('err','Please enter a valid phone number.'); document.getElementById('f-phone').focus(); return; }

    var name = (first + ' ' + last).trim();
    var puppy = val('f-puppy');
    var notes = [];
    if (puppy) notes.push('Puppy: ' + puppy);
    if (color) notes.push('Color: ' + color);
    if (temp) notes.push('Temperament: ' + temp);
    var noteStr = notes.join(' · ');
    var fullMsg = (message || '') + (noteStr ? (message ? '\n\n' : '') + noteStr : '');

    btn.disabled = true; var label = btn.innerHTML; btn.innerHTML = 'Sending…';
    msg.className = 'msg';

    var payload = {
      name: name, email: email, phone: phone,
      message: fullMsg || 'Guardian consultation request',
      source: 'guardians-of-eden-website',
      notes: noteStr
    };

    fetch(KOS, {
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':'public'},
      body: JSON.stringify(payload)
    }).then(function(r){ return r.ok ? r.json().catch(function(){return {};}) : Promise.reject(r.status); })
      .then(function(){ done(); })
      .catch(function(){
        // fallback: mailto so the lead is never lost
        var body = 'Name: '+name+'%0D%0AEmail: '+email+'%0D%0APhone: '+phone+
                   (color?'%0D%0AColor: '+color:'')+(temp?'%0D%0ATemperament: '+temp:'')+
                   (message?'%0D%0A%0D%0A'+encodeURIComponent(message):'');
        window.location.href = 'mailto:'+OWNER_EMAIL+'?subject='+encodeURIComponent('Guardian Consultation — '+name)+'&body='+body;
        done();
      });

    function done(){
      form.reset();
      renderDream();
      show('ok','Thank you — your request is in. We\u2019ll be in touch shortly to talk about your guardian. Semper Fi.');
      btn.disabled = false; btn.innerHTML = label;
      msg.scrollIntoView({behavior:'smooth', block:'center'});
    }
  });
})();
