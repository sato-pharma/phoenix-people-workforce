(function () {
  var h = location.hash.slice(1).split(","), key = h[0] || "both", dark = h[1] === "d";
  var st = document.createElement("style"); st.textContent = "*,*::before,*::after{animation:none!important;transition:none!important}html,body{overflow:hidden!important}@font-face{font-family:PinyonS;src:url(../strip/pinyon-script.woff2)}"; document.head.append(st);
  document.querySelectorAll(".phx-sigcard *").forEach(function (e) { if (!e.children.length && /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(e.textContent.trim()) && !/representative/i.test(e.textContent)) e.style.fontFamily = "PinyonS"; });
  document.documentElement.classList.add('phx-portal'); if (dark) { document.documentElement.classList.add("dark"); document.documentElement.style.colorScheme = "dark"; }
  var row = [].slice.call(document.querySelectorAll("div.border-t-orange-500")).find(function (e) { return /joined/i.test(e.textContent); });
  var k = [].slice.call(document.querySelectorAll("main *")).find(function (e) { return !e.children.length && /^kpi month$/i.test(e.textContent.trim()); }), b = k; while (!/\bborder\b/.test(b.className)) b = b.parentElement;
  var logo = row.querySelector(":scope > img").src, t = document.createElement("template"); t.innerHTML = BUILT[key]; var el = t.content.querySelector("div");
  el.querySelectorAll("img").forEach(function (i) { i.src = dark ? "file:///F:/Phoenix Workforce/_wt-banner-ember/public/brand/sato-pharma-logo-on-navy-reverse.svg" : logo; }); el.id = "panel"; row.before(el); row.remove(); b.remove();
})();
