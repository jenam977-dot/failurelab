/* FailureLab UI. All simulation math lives in labs.js (pure, tested). */
(function () {
  "use strict";
  const FL = window.FailureLab;
  const $ = (id) => document.getElementById(id);
  let state = FL.decodeState(window.location.hash);
  let lab = FL.labById(state.labId);
  let params = state.params;
  let result = null;

  const rail = $("rail");
  FL.LABS.forEach((l) => {
    const b = document.createElement("button");
    b.type = "button"; b.role = "tab"; b.dataset.lab = l.id;
    b.innerHTML = '<span class="ic" aria-hidden="true"></span><span></span>';
    b.children[0].textContent = l.icon;
    b.children[1].textContent = l.title;
    b.addEventListener("click", () => selectLab(l.id, FL.defaults(l)));
    rail.appendChild(b);
  });

  function selectLab(id, p) {
    lab = FL.labById(id); params = { ...p };
    buildControls(); render();
    document.querySelectorAll("#rail button").forEach((b) =>
      b.setAttribute("aria-selected", b.dataset.lab === lab.id ? "true" : "false"));
  }

  function buildControls() {
    const form = $("controls");
    form.innerHTML = "";
    lab.fields.forEach((f) => {
      const wrap = document.createElement("div");
      wrap.className = "field";
      const id = "f-" + f.k;
      if (f.options) {
        wrap.innerHTML = '<label for="' + id + '"></label><select id="' + id + '"></select>';
        wrap.querySelector("label").textContent = f.label;
        const sel = wrap.querySelector("select");
        f.options.forEach(([v, text]) => {
          const o = document.createElement("option");
          o.value = v; o.textContent = text; sel.appendChild(o);
        });
        sel.value = params[f.k];
        sel.addEventListener("change", () => { params[f.k] = Number(sel.value); render(); });
      } else {
        wrap.innerHTML = '<label for="' + id + '"><span></span><output></output></label>' +
          '<input type="range" id="' + id + '">';
        wrap.querySelector("label span").textContent = f.label;
        const input = wrap.querySelector("input");
        const out = wrap.querySelector("output");
        input.min = f.min; input.max = f.max; input.step = f.step; input.value = params[f.k];
        out.textContent = params[f.k];
        input.addEventListener("input", () => {
          params[f.k] = Number(input.value); out.textContent = input.value; render();
        });
      }
      form.appendChild(wrap);
    });
  }

  function drawChart(series) {
    const svg = $("chart");
    const W = 560, H = 220, pad = 34, base = H - 34;
    const max = Math.max(...series.map((s) => s.value), 1);
    const bw = (W - pad * 2) / series.length;
    let html = '<line x1="' + pad + '" y1="' + base + '" x2="' + (W - pad) + '" y2="' + base + '" stroke="#2b333f"/>';
    series.forEach((s, i) => {
      /* Log scale when range is huge so small bars stay visible. */
      const frac = max > 1000
        ? Math.log10(s.value + 1) / Math.log10(max + 1)
        : s.value / max;
      const h = Math.max(2, frac * (base - 44));
      const x = pad + i * bw + bw * 0.18, w = bw * 0.64;
      html += '<rect class="bar' + (i === 0 ? "" : " alt") + '" x="' + x + '" y="' + (base - h) +
        '" width="' + w + '" height="' + h + '"><title>' + s.label + ": " + s.value + "</title></rect>";
      html += '<text class="val" x="' + (x + w / 2) + '" y="' + (base - h - 7) + '" text-anchor="middle">' +
        Number(s.value).toLocaleString("en-US") + "</text>";
      const label = s.label.length > 14 ? s.label.slice(0, 13) + "…" : s.label;
      html += '<text x="' + (x + w / 2) + '" y="' + (base + 18) + '" text-anchor="middle">' + label + "</text>";
    });
    svg.innerHTML = html;
    svg.setAttribute("aria-label", lab.title + " chart: " +
      series.map((s) => s.label + " " + s.value).join(", "));
  }

  function render() {
    result = lab.simulate(params);
    $("lab-title").textContent = lab.title;
    $("lab-tagline").textContent = lab.tagline;
    const stamp = $("stamp");
    stamp.className = "stamp " + result.verdict.toLowerCase();
    $("stamp-verdict").textContent = result.verdict;
    $("stamp-score").textContent = result.score + "/100 · " + result.grade;
    stamp.setAttribute("aria-label", "Verdict " + result.verdict + ", score " + result.score + " of 100, grade " + result.grade);
    drawChart(result.series);
    $("metrics").innerHTML = result.metrics.map((m) =>
      "<div><dt>" + m[0] + "</dt><dd>" + m[1] + "</dd></div>").join("");
    $("findings").innerHTML = result.findings.map((f) => "<li>" + f + "</li>").join("");
    const rows = [["As configured", result]];
    lab.fixes.forEach(([label, apply]) => rows.push([label, lab.simulate(apply(params))]));
    document.querySelector("#whatif tbody").innerHTML = rows.map(([label, r]) =>
      "<tr><td>" + label + '</td><td class="score">' + r.score + "/100 (" + r.grade +
      ')</td><td class="v-' + r.verdict + '">' + r.verdict + "</td></tr>").join("");
    $("install-cmd").textContent = lab.tool.install;
    $("tool-repo").href = lab.tool.repo;
    const pypi = $("tool-pypi");
    if (lab.tool.pypi) { pypi.href = lab.tool.pypi; pypi.style.display = ""; }
    else pypi.style.display = "none";
    history.replaceState(null, "", FL.encodeState(lab.id, params));
  }

  $("preset-bad").addEventListener("click", () => { params = { ...lab.presets.bad }; buildControls(); render(); });
  $("preset-good").addEventListener("click", () => { params = { ...lab.presets.good }; buildControls(); render(); });
  $("controls").addEventListener("submit", (e) => e.preventDefault());

  function copyText(text, doneMsg) {
    const status = $("copy-status");
    function fallback() {
      const ta = document.createElement("textarea");
      ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); status.textContent = doneMsg; }
      catch (e) { status.textContent = "Copy failed — select and copy manually."; }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => { status.textContent = doneMsg; }, fallback);
    } else fallback();
    setTimeout(() => { status.textContent = ""; }, 4000);
  }
  function shareUrl() { return window.location.origin + window.location.pathname + FL.encodeState(lab.id, params); }
  $("copy-link").addEventListener("click", () => copyText(shareUrl(), "Share link copied."));
  $("copy-report").addEventListener("click", () =>
    copyText(FL.markdownReport(lab, params, result, shareUrl()), "Markdown report copied."));
  $("copy-install").addEventListener("click", () => copyText(lab.tool.install, "Install command copied."));

  function toolCard(t) {
    const pypi = t.pypi ? '<a href="' + t.pypi + '">PyPI</a>' : "";
    return '<div class="tool"><h4><a href="' + t.repo + '">' + t.name + "</a></h4><p>" + t.desc +
      "</p><code>" + t.install + '</code><div class="links"><a href="' + t.repo + '">GitHub</a>' + pypi + "</div></div>";
  }
  $("tool-grid").innerHTML = FL.LABS.map((l) => toolCard({
    name: l.tool.name, desc: l.tagline, repo: l.tool.repo, pypi: l.tool.pypi, install: l.tool.install
  })).join("");
  $("more-grid").innerHTML = FL.DIRECTORY.map(toolCard).join("");

  window.addEventListener("hashchange", () => {
    const s = FL.decodeState(window.location.hash);
    if (s.labId !== lab.id || JSON.stringify(s.params) !== JSON.stringify(params)) selectLab(s.labId, s.params);
  });

  selectLab(state.labId, state.params);
})();
