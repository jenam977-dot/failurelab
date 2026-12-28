/* FailureLab tests — node tests/test.mjs (no dependencies). */
import assert from "node:assert";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const FL = require("../assets/labs.js");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const labsSrc = readFileSync(new URL("../assets/labs.js", import.meta.url), "utf8");

let n = 0;
const t = (name, fn) => { fn(); n++; console.log("ok -", name); };

t("8 labs present", () => assert.equal(FL.LABS.length, 8));
t("lab ids unique", () => assert.equal(new Set(FL.LABS.map(l => l.id)).size, 8));

for (const lab of FL.LABS) {
  t(lab.id + ": bad preset scores below good preset", () => {
    const bad = lab.simulate(lab.presets.bad), good = lab.simulate(lab.presets.good);
    assert.ok(bad.score < good.score, `${bad.score} !< ${good.score}`);
    assert.equal(good.verdict, "PASS", "good preset must PASS, got " + good.score);
    assert.notEqual(bad.verdict, "PASS", "bad preset must not PASS, got " + bad.score);
  });
  t(lab.id + ": result shape sane", () => {
    const r = lab.simulate(lab.presets.bad);
    assert.ok(r.score >= 0 && r.score <= 100);
    assert.ok(["PASS", "REVIEW", "BLOCK"].includes(r.verdict));
    assert.ok(r.metrics.length >= 4 && r.findings.length >= 1 && r.series.length >= 2);
    for (const s of r.series) assert.ok(Number.isFinite(s.value) && s.value >= 0);
  });
  t(lab.id + ": deterministic", () =>
    assert.deepEqual(lab.simulate(lab.presets.bad), lab.simulate(lab.presets.bad)));
  t(lab.id + ": every fix improves or holds score", () => {
    const base = lab.simulate(lab.presets.bad).score;
    for (const [label, apply] of lab.fixes)
      assert.ok(lab.simulate(apply(lab.presets.bad)).score >= base, label);
  });
  t(lab.id + ": real repo/pypi/install links", () => {
    assert.match(lab.tool.repo, /^https:\/\/github\.com\/jenam977-dot\//);
    assert.match(lab.tool.pypi, /^https:\/\/pypi\.org\/project\//);
    assert.match(lab.tool.install, /^pip install /);
  });
  t(lab.id + ": hash state round-trips", () => {
    const hash = FL.encodeState(lab.id, lab.presets.good);
    const back = FL.decodeState(hash);
    assert.equal(back.labId, lab.id);
    assert.deepEqual(back.params, lab.presets.good);
  });
}

t("hash decode rejects junk and clamps ranges", () => {
  const s = FL.decodeState("#lab=retry&baseRps=999999&failPct=abc&jitter=7&evil=<script>");
  assert.equal(s.labId, "retry");
  assert.equal(s.params.baseRps, 5000);
  assert.equal(s.params.jitter, FL.labById("retry").presets.bad.jitter);
  assert.ok(!("evil" in s.params));
});
t("unknown lab falls back safely", () => assert.equal(FL.decodeState("#lab=nope").labId, "retry"));

t("known simulation anchors", () => {
  const cache = FL.labById("cache").simulate(FL.labById("cache").presets.bad);
  assert.equal(cache.metrics[0][1], "1200", "herd 3000rps*0.4s=1200");
  const cron = FL.labById("cron").simulate(FL.labById("cron").presets.bad);
  assert.equal(cron.metrics[1][1], "1"); // one skipped DST run
  assert.equal(cron.metrics[2][1], "1"); // one doubled DST run
  const charge = FL.labById("charge").simulate(FL.labById("charge").presets.good);
  assert.equal(charge.score, 100);
  const api = FL.labById("api").simulate(FL.labById("api").presets.bad);
  assert.equal(api.metrics[0][1], "8"); // 3+2+1+2 breaking
});

t("markdown report complete", () => {
  const lab = FL.labById("retry");
  const md = FL.markdownReport(lab, lab.presets.bad, lab.simulate(lab.presets.bad), "https://example.test/#lab=retry");
  assert.match(md, /simulation/); assert.match(md, /pip install retry-storm-lab/);
  assert.match(md, /Findings/); assert.match(md, /example\.test/);
});

t("directory links real", () => {
  assert.ok(FL.DIRECTORY.length >= 3);
  for (const d of FL.DIRECTORY) assert.match(d.repo, /^https:\/\/github\.com\/jenam977-dot\//);
});

t("no fake metrics or placeholders in page/source", () => {
  const banned = [/lorem/i, /TODO/, /placeholder/i, /\d[\d,]*\+?\s*(users|stars|downloads|customers)/i, /trusted by/i];
  for (const re of banned) { assert.doesNotMatch(html, re); assert.doesNotMatch(labsSrc, re); }
});
t("page has maker disclosure, hero promise, a11y hooks", () => {
  assert.match(html, /maker disclosure/i);
  assert.match(html, /Break production/);
  assert.match(html, /Skip to the lab bench/);
  assert.match(html, /aria-live/);
  assert.doesNotMatch(html, /https:\/\/fonts\./); // no external font dependency
});
t("no external scripts/styles (offline, no tracking)", () => {
  assert.doesNotMatch(html, /<script src="http/);
  assert.doesNotMatch(html, /<link[^>]+href="http/);
});

console.log(`\n${n} tests passed`);
