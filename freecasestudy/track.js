/* Breedwise funnel tracking — first-party, anonymous (random per-session id, no PII).
   Beacons page views, opt-in submits, apply clicks, and an engagement summary
   (visible time on page, max scroll depth, max case-study video watched) to funnel-track.
   Included on /freecasestudy/ (opt-in), /freecasestudy/watch/, /freecasestudy/booked/. */
(function () {
  var EP = "https://xhjdowbnqcsvhtcccuqx.supabase.co/functions/v1/funnel-track";

  function sid() {
    try {
      var s = sessionStorage.getItem("bw_sid");
      if (!s) { s = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); sessionStorage.setItem("bw_sid", s); }
      return s;
    } catch (e) { return "nosid"; }
  }

  var path = location.pathname;
  var page = /\/watch\//.test(path) ? "watch" : /\/booked\//.test(path) ? "booked" : "optin";
  var qs = new URLSearchParams(location.search);
  var utm = {};
  ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"].forEach(function (k) { var v = qs.get(k); if (v) utm[k] = v; });
  var S = sid();

  function send(ev, extra) {
    var body = { sid: S, ev: ev, page: page, path: path, ref: document.referrer || "", utm: utm };
    if (extra) for (var k in extra) body[k] = extra[k];
    try {
      var payload = JSON.stringify(body);
      if (navigator.sendBeacon) { navigator.sendBeacon(EP, new Blob([payload], { type: "application/json" })); }
      else { fetch(EP, { method: "POST", headers: { "Content-Type": "application/json" }, body: payload, keepalive: true }); }
    } catch (e) { /* never break the page */ }
  }

  // 1) page view
  send("view");

  // 2) visible time on page
  var start = Date.now(), acc = 0, visible = !document.hidden;
  function tick() { if (visible) acc += Date.now() - start; start = Date.now(); }

  // 3) scroll depth
  var maxScroll = 0;
  function onScroll() {
    var h = document.documentElement;
    var top = h.scrollTop || document.body.scrollTop || 0;
    var denom = (h.scrollHeight - h.clientHeight) || 1;
    var p = Math.round((top / denom) * 100);
    if (p > maxScroll) maxScroll = Math.max(0, Math.min(100, p));
  }
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // 4) case-study video watched % (watch page main video, else first video on page)
  var maxVid = 0;
  var vid = document.getElementById("vsl") || document.querySelector("video");
  if (page === "watch" && vid && vid.addEventListener) {
    vid.addEventListener("timeupdate", function () {
      if (vid.duration) { var p = Math.round((vid.currentTime / vid.duration) * 100); if (p > maxVid) maxVid = Math.max(0, Math.min(100, p)); }
    });
  }

  // 5) opt-in submit
  var form = document.getElementById("optinForm");
  if (form) form.addEventListener("submit", function () { send("optin"); }, true);

  // 6) apply click (watch page)
  document.addEventListener("click", function (e) {
    var t = e.target && e.target.closest && e.target.closest("[data-apply]");
    if (t) send("apply_click");
  }, true);

  // 7) engagement summary on leave (fires once)
  var flushed = false;
  function flush() {
    if (flushed) return; flushed = true; tick();
    send("engagement", { seconds: Math.round(acc / 1000), scroll: maxScroll, video: maxVid });
  }
  document.addEventListener("visibilitychange", function () {
    tick(); if (document.hidden) flush(); else visible = true;
  });
  addEventListener("pagehide", flush);
})();
