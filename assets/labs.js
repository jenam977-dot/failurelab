/* FailureLab simulation engine.
   Deterministic, offline, no network. Every lab is a simplified, documented
   model of the corresponding CLI tool — labelled a simulation in the UI.
   Formulas are intentionally transparent so anyone can audit them here. */
(function (root) {
  "use strict";
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = (v, d) => { const f = Math.pow(10, d || 0); return Math.round(v * f) / f; };
  const fmt = (v) => v >= 10000 ? Math.round(v).toLocaleString("en-US") : String(round(v, v < 10 ? 2 : 0));
  function verdict(score) { return score >= 80 ? "PASS" : score >= 50 ? "REVIEW" : "BLOCK"; }
  function grade(score) { return score >= 90 ? "A" : score >= 80 ? "B" : score >= 65 ? "C" : score >= 50 ? "D" : "F"; }
  function finish(score, metrics, findings, series) {
    score = clamp(Math.round(score), 0, 100);
    return { score, grade: grade(score), verdict: verdict(score), metrics, findings, series };
  }

  const LABS = [
    {
      id: "retry", title: "Retry Storm", icon: "↻",
      tagline: "Your retries can DDoS your own database — and the outage can outlive the bug.",
      tool: { name: "Retry Storm Lab", repo: "https://github.com/jenam977-dot/retry-storm-lab", pypi: "https://pypi.org/project/retry-storm-lab/", install: "pip install retry-storm-lab" },
      fields: [
        { k: "baseRps", label: "Base traffic (req/s)", min: 10, max: 5000, step: 10 },
        { k: "failPct", label: "Dependency failure rate (%)", min: 0, max: 90, step: 1 },
        { k: "retries", label: "Max retries per request", min: 0, max: 8, step: 1 },
        { k: "jitter", label: "Backoff jitter", options: [[0, "None — retries land together"], [1, "Full jitter"]] },
        { k: "breaker", label: "Circuit breaker", options: [[0, "Off"], [1, "On — sheds load when open"]] },
        { k: "capacity", label: "Dependency capacity (req/s)", min: 50, max: 10000, step: 50 }
      ],
      presets: {
        bad: { baseRps: 800, failPct: 60, retries: 5, jitter: 0, breaker: 0, capacity: 1000 },
        good: { baseRps: 800, failPct: 60, retries: 2, jitter: 1, breaker: 1, capacity: 1000 }
      },
      /* Amplification A = 1 + f + f^2 + ... + f^n (each attempt fails with prob f).
         No jitter: retries synchronise, peak = base*A. Full jitter spreads them
         over the backoff window, modelled as peak factor 0.45 on retry traffic.
         Breaker sheds 85% of retry traffic while open. */
      simulate(p) {
        const f = p.failPct / 100;
        let amp = 0; for (let i = 0; i <= p.retries; i++) amp += Math.pow(f, i);
        let retryTraffic = p.baseRps * (amp - 1);
        if (p.breaker) retryTraffic *= 0.15;
        const peak = p.baseRps + retryTraffic * (p.jitter ? 0.45 : 1);
        const overload = peak / p.capacity;
        const wasted = clamp((amp - 1) / amp * 100, 0, 100);
        const success = (1 - Math.pow(f, p.retries + 1)) * 100;
        const score = 100 - clamp((overload - 0.7) * 90, 0, 85) - (p.jitter ? 0 : 10) - (p.retries > 3 ? 10 : 0);
        const findings = [];
        if (overload > 1) findings.push("Peak load " + fmt(peak) + " req/s exceeds capacity " + fmt(p.capacity) + " — the dependency queues, times out, and retries multiply again (metastable failure).");
        if (!p.jitter && p.retries > 0) findings.push("No jitter: every client retries on the same schedule, so retry waves arrive as one synchronized herd.");
        if (p.retries > 3) findings.push(p.retries + " retries means one user request can become " + fmt(amp) + "× the load exactly when the dependency is weakest.");
        if (!p.breaker && overload > 0.85) findings.push("No circuit breaker: nothing sheds load, so recovery waits for traffic to drop on its own.");
        if (!findings.length) findings.push("Retry load stays inside capacity with headroom; the dependency can recover while clients retry.");
        const series = [];
        for (let i = 0; i <= p.retries; i++) series.push({ label: "Attempt " + (i + 1), value: round(p.baseRps * Math.pow(f, i)) });
        return finish(score, [
          ["Load amplification", fmt(amp) + "×"], ["Peak load", fmt(peak) + " req/s"],
          ["Overload vs capacity", fmt(overload) + "×"], ["Wasted work", fmt(wasted) + "%"],
          ["Eventual success", fmt(success) + "%"]
        ], findings, series);
      },
      fixes: [
        ["Add full jitter", p => ({ ...p, jitter: 1 })],
        ["Cap retries at 2", p => ({ ...p, retries: Math.min(p.retries, 2) })],
        ["Add circuit breaker", p => ({ ...p, breaker: 1 })],
        ["All fixes", p => ({ ...p, jitter: 1, retries: Math.min(p.retries, 2), breaker: 1 })]
      ]
    },
    {
      id: "cron", title: "Cron Chaos", icon: "◷",
      tagline: "Your billing job works 364 days a year. Simulate the other day.",
      tool: { name: "Cron Chaos Lab", repo: "https://github.com/jenam977-dot/cron-chaos-lab", pypi: "https://pypi.org/project/cron-chaos-lab/", install: "pip install cron-chaos-lab" },
      fields: [
        { k: "schedule", label: "Schedule", options: [[0, "Daily 01:30 (DST danger zone)"], [1, "Daily 03:30"], [2, "Hourly at :00"], [3, "Every minute"], [4, "Monthly on the 31st"], [5, "Weekdays 09:00"]] },
        { k: "dst", label: "Timezone observes DST", options: [[1, "Yes (e.g. America/New_York)"], [0, "No (e.g. Asia/Kolkata, UTC)"]] },
        { k: "jobMin", label: "Job duration (minutes)", min: 1, max: 180, step: 1 },
        { k: "instances", label: "Scheduler instances (no lock)", min: 1, max: 10, step: 1 },
        { k: "idempotent", label: "Job is idempotent", options: [[0, "No — double run = double effect"], [1, "Yes — safe to re-run"]] }
      ],
      presets: {
        bad: { schedule: 0, dst: 1, jobMin: 90, instances: 3, idempotent: 0 },
        good: { schedule: 1, dst: 1, jobMin: 20, instances: 1, idempotent: 1 }
      },
      /* Deterministic calendar facts: a 01:30 daily job in a DST zone is skipped
         on spring-forward day and runs twice on fall-back day. Monthly-31st
         fires only 7 months/year. Interval per schedule drives overlap risk. */
      simulate(p) {
        const table = [
          { fires: 365, intervalMin: 1440, label: "daily 01:30" },
          { fires: 365, intervalMin: 1440, label: "daily 03:30" },
          { fires: 8760, intervalMin: 60, label: "hourly" },
          { fires: 525600, intervalMin: 1, label: "every minute" },
          { fires: 7, intervalMin: 43200, label: "monthly 31st" },
          { fires: 261, intervalMin: 1440, label: "weekdays" }
        ][p.schedule];
        const skipped = (p.schedule === 0 && p.dst) ? 1 : 0;
        const doubled = (p.schedule === 0 && p.dst) ? 1 : (p.schedule === 2 && p.dst ? 1 : 0);
        const missingMonths = p.schedule === 4 ? 5 : 0;
        const overlap = p.jobMin > table.intervalMin;
        const dupRuns = table.fires * (p.instances - 1);
        let score = 100 - skipped * 25 - doubled * (p.idempotent ? 5 : 25) - missingMonths * 9
          - (overlap ? 30 : 0) - clamp((p.instances - 1) * (p.idempotent ? 3 : 12), 0, 40);
        const findings = [];
        if (skipped) findings.push("Spring-forward: 01:30 does not exist one day a year — the job silently never runs that day.");
        if (doubled) findings.push("Fall-back: the repeated hour fires the job twice" + (p.idempotent ? ", harmless because it is idempotent." : " — and it is not idempotent, so the effect happens twice."));
        if (missingMonths) findings.push("Monthly on the 31st fires only 7 times a year; Feb, Apr, Jun, Sep and Nov are skipped entirely.");
        if (overlap) findings.push("Job takes " + p.jobMin + " min but fires every " + table.intervalMin + " min — runs overlap and pile up.");
        if (p.instances > 1) findings.push(p.instances + " scheduler instances with no lock = " + fmt(dupRuns) + " duplicate runs a year.");
        if (!findings.length) findings.push("No DST trap, no overlap, single scheduler: this schedule fires exactly when you think it does.");
        return finish(score, [
          ["Fires / year", fmt(table.fires)], ["Skipped runs / year", String(skipped + missingMonths)],
          ["Doubled runs / year", String(doubled)], ["Duplicate runs (instances)", fmt(dupRuns)],
          ["Overlap risk", overlap ? "YES" : "No"]
        ], findings, [
          { label: "Expected", value: table.fires }, { label: "Skipped", value: skipped + missingMonths },
          { label: "Doubled", value: doubled }, { label: "Duplicates", value: dupRuns }
        ]);
      },
      fixes: [
        ["Move to 03:30", p => ({ ...p, schedule: p.schedule === 0 ? 1 : p.schedule })],
        ["Single scheduler + lock", p => ({ ...p, instances: 1 })],
        ["Make idempotent", p => ({ ...p, idempotent: 1 })],
        ["All fixes", p => ({ ...p, schedule: p.schedule === 0 ? 1 : p.schedule, instances: 1, idempotent: 1 })]
      ]
    },
    {
      id: "cache", title: "Cache Stampede", icon: "▦",
      tagline: "One hot key expires. Every request misses at once. Will the origin survive?",
      tool: { name: "Cache Stampede Lab", repo: "https://github.com/jenam977-dot/cache-stampede-lab", pypi: "https://pypi.org/project/cache-stampede-lab/", install: "pip install cache-stampede-lab" },
      fields: [
        { k: "rps", label: "Traffic on hot key (req/s)", min: 10, max: 20000, step: 10 },
        { k: "recomputeMs", label: "Recompute time (ms)", min: 10, max: 5000, step: 10 },
        { k: "capacity", label: "Origin capacity (req/s)", min: 50, max: 20000, step: 50 },
        { k: "coalesce", label: "Request coalescing / single-flight", options: [[0, "None"], [1, "Per-process only"], [2, "Shared across instances"]] },
        { k: "swr", label: "Stale-while-revalidate", options: [[0, "Off — users wait"], [1, "On — serve stale, refresh behind"]] },
        { k: "instances", label: "App instances", min: 1, max: 50, step: 1 }
      ],
      presets: {
        bad: { rps: 3000, recomputeMs: 400, capacity: 500, coalesce: 0, swr: 0, instances: 10 },
        good: { rps: 3000, recomputeMs: 400, capacity: 500, coalesce: 2, swr: 1, instances: 10 }
      },
      /* Herd = rps × recompute window. Coalescing collapses duplicates to 1 load
         (shared) or 1 per instance (per-process). SWR removes user wait but the
         refresh still happens once. Peak origin rps = herd / window. */
      simulate(p) {
        const windowS = p.recomputeMs / 1000;
        const rawHerd = p.rps * windowS;
        let loads = p.coalesce === 2 ? 1 : p.coalesce === 1 ? p.instances : rawHerd;
        if (p.swr && p.coalesce === 0) loads = Math.max(p.instances, rawHerd * 0.05);
        const peak = loads / windowS;
        const overload = peak / p.capacity;
        const userWait = p.swr ? 0 : p.recomputeMs;
        const score = 100 - clamp((overload - 0.5) * 55, 0, 90) - (p.swr ? 0 : 8)
          - (p.coalesce === 0 ? 12 : p.coalesce === 1 ? 5 : 0);
        const findings = [];
        if (overload > 1) findings.push(fmt(loads) + " duplicate origin loads in " + p.recomputeMs + " ms = peak " + fmt(peak) + " req/s vs capacity " + fmt(p.capacity) + " (" + fmt(overload) + "×). Origin slows, recompute stretches, herd grows.");
        if (p.coalesce === 1) findings.push("Per-process coalescing still multiplies by " + p.instances + " instances — the herd is smaller, not gone.");
        if (!p.swr) findings.push("Without stale-while-revalidate, every user in the window waits the full " + p.recomputeMs + " ms recompute.");
        if (!findings.length) findings.push("One refresh serves everyone; users never wait and the origin sees a single load.");
        return finish(score, [
          ["Duplicate loads / expiry", fmt(loads)], ["Peak origin load", fmt(peak) + " req/s"],
          ["Overload vs capacity", fmt(overload) + "×"], ["User wait", fmt(userWait) + " ms"],
          ["Raw herd (no fixes)", fmt(rawHerd)]
        ], findings, [
          { label: "Raw herd", value: round(rawHerd) }, { label: "Your loads", value: round(loads) },
          { label: "Capacity/window", value: round(p.capacity * windowS) }
        ]);
      },
      fixes: [
        ["Shared coalescing", p => ({ ...p, coalesce: 2 })],
        ["Stale-while-revalidate", p => ({ ...p, swr: 1 })],
        ["Both fixes", p => ({ ...p, coalesce: 2, swr: 1 })]
      ]
    },
    {
      id: "charge", title: "Double-Charge", icon: "⧉",
      tagline: "A timeout cannot tell you if the payment landed. Retry and charge twice?",
      tool: { name: "Double-Charge Lab", repo: "https://github.com/jenam977-dot/double-charge-lab", pypi: "https://pypi.org/project/double-charge-lab/", install: "pip install double-charge-lab" },
      fields: [
        { k: "opsDay", label: "Payment operations / day", min: 100, max: 1000000, step: 100 },
        { k: "timeoutPct", label: "Timeout-after-commit rate (%)", min: 0, max: 20, step: 0.1 },
        { k: "retries", label: "Client retries", min: 0, max: 5, step: 1 },
        { k: "keyMode", label: "Idempotency key", options: [[0, "None"], [1, "New key per attempt (broken)"], [2, "Stable key per operation"]] },
        { k: "ttlH", label: "Key TTL (hours)", min: 1, max: 168, step: 1 },
        { k: "avgAmount", label: "Average amount ($)", min: 1, max: 1000, step: 1 }
      ],
      presets: {
        bad: { opsDay: 50000, timeoutPct: 2, retries: 3, keyMode: 1, ttlH: 1, avgAmount: 50 },
        good: { opsDay: 50000, timeoutPct: 2, retries: 3, keyMode: 2, ttlH: 72, avgAmount: 50 }
      },
      /* Duplicate prob per op ≈ P(timeout after commit) × P(at least one retry)
         when keys do not dedupe. Stable key dedupes unless a late retry arrives
         after TTL (modelled: retry window 24h, leak fraction max(0, 24-ttl)/24). */
      simulate(p) {
        const t = p.timeoutPct / 100;
        const retryProb = p.retries > 0 ? 1 - Math.pow(0.2, p.retries) : 0;
        let dupProb = t * retryProb;
        if (p.keyMode === 2) dupProb *= clamp((24 - p.ttlH) / 24, 0, 1) * 0.05;
        const dupPer10k = dupProb * 10000;
        const dupDay = dupProb * p.opsDay;
        const exposureDay = dupDay * p.avgAmount;
        const score = 100 - clamp(dupPer10k * 1.6, 0, 95) - (p.keyMode === 1 ? 15 : 0);
        const findings = [];
        if (p.keyMode === 0 && dupDay > 0.01) findings.push("No idempotency key: every timeout-after-commit that is retried charges again — about " + fmt(dupDay) + " duplicate charges/day.");
        if (p.keyMode === 1) findings.push("A fresh key per attempt looks like idempotency in code review and dedupes nothing — the classic silent failure.");
        if (p.keyMode === 2 && p.ttlH < 24) findings.push("Stable key, but TTL " + p.ttlH + "h is shorter than a 24h retry window: late retries slip past the dedupe record.");
        if (!findings.length) findings.push("Stable key with TTL beyond the retry window: retries replay the first result instead of charging again.");
        return finish(score, [
          ["Duplicates / 10k ops", fmt(dupPer10k)], ["Duplicates / day", fmt(dupDay)],
          ["Refund exposure / day", "$" + fmt(exposureDay)], ["Refund exposure / year", "$" + fmt(exposureDay * 365)],
          ["Timeout-after-commit", fmt(p.timeoutPct) + "%"]
        ], findings, [
          { label: "No key", value: round(t * retryProb * 10000, 1) },
          { label: "Your design", value: round(dupPer10k, 1) },
          { label: "Stable key 72h", value: 0 }
        ]);
      },
      fixes: [
        ["Stable key per operation", p => ({ ...p, keyMode: 2 })],
        ["TTL to 72h", p => ({ ...p, ttlH: Math.max(p.ttlH, 72) })],
        ["Both fixes", p => ({ ...p, keyMode: 2, ttlH: Math.max(p.ttlH, 72) })]
      ]
    },
    {
      id: "restore", title: "Restore Point", icon: "⛨",
      tagline: "Backup jobs are green. Can you actually restore?",
      tool: { name: "Restore Point Lab", repo: "https://github.com/jenam977-dot/restore-point-lab", pypi: "https://pypi.org/project/restore-point-lab/", install: "pip install restore-point-lab" },
      fields: [
        { k: "intervalH", label: "Backup interval (hours)", min: 1, max: 168, step: 1 },
        { k: "verifyDays", label: "Days since last restore drill", min: 0, max: 730, step: 1 },
        { k: "copies", label: "Backup copies", min: 1, max: 5, step: 1 },
        { k: "offsite", label: "Offsite / immutable copy", options: [[0, "No — same place as production"], [1, "Yes"]] },
        { k: "sizeGB", label: "Data to restore (GB)", min: 1, max: 10000, step: 1 },
        { k: "bandwidth", label: "Restore bandwidth (MB/s)", min: 1, max: 1000, step: 1 }
      ],
      presets: {
        bad: { intervalH: 24, verifyDays: 400, copies: 1, offsite: 0, sizeGB: 500, bandwidth: 50 },
        good: { intervalH: 4, verifyDays: 14, copies: 3, offsite: 1, sizeGB: 500, bandwidth: 200 }
      },
      /* RPO = interval (worst-case data loss). RTO = size/bandwidth.
         Unverified backups decay: trust factor halves every 180 days without a drill. */
      simulate(p) {
        const rpoH = p.intervalH;
        const rtoH = (p.sizeGB * 1024) / p.bandwidth / 3600;
        const trust = Math.pow(0.5, p.verifyDays / 180);
        const restorable = clamp(trust * (p.copies >= 3 ? 1 : p.copies === 2 ? 0.85 : 0.6) * (p.offsite ? 1 : 0.7) * 100, 0, 100);
        const score = restorable - clamp(rpoH / 4, 0, 20) - clamp(rtoH, 0, 20);
        const findings = [];
        if (p.verifyDays > 90) findings.push("No restore drill in " + p.verifyDays + " days: an untested backup is a hypothesis, not a recovery plan.");
        if (!p.offsite) findings.push("All copies sit with production — ransomware, fire or a bad deploy takes the backups too.");
        if (p.copies < 3) findings.push(p.copies + " cop" + (p.copies === 1 ? "y" : "ies") + " breaks the 3-2-1 rule; one corrupt copy ends the story.");
        if (rtoH > 4) findings.push("Restore takes " + fmt(rtoH) + " hours at " + p.bandwidth + " MB/s — check that against the downtime you can actually afford.");
        if (!findings.length) findings.push("Recent drill, offsite copy, short RPO and RTO: this backup has earned trust.");
        return finish(score, [
          ["Worst-case data loss (RPO)", fmt(rpoH) + " h"], ["Restore time (RTO)", fmt(rtoH) + " h"],
          ["Restorable confidence", fmt(restorable) + "%"], ["Days since drill", String(p.verifyDays)],
          ["Copies", String(p.copies)]
        ], findings, [
          { label: "RPO h", value: round(rpoH, 1) }, { label: "RTO h", value: round(rtoH, 1) },
          { label: "Confidence %", value: round(restorable) }
        ]);
      },
      fixes: [
        ["Drill this week", p => ({ ...p, verifyDays: 7 })],
        ["3 copies + offsite", p => ({ ...p, copies: 3, offsite: 1 })],
        ["All fixes", p => ({ ...p, verifyDays: 7, copies: 3, offsite: 1, intervalH: Math.min(p.intervalH, 4) })]
      ]
    },
    {
      id: "migration", title: "Migration Gate", icon: "⚿",
      tagline: "Will this migration lock production, break old code, or trap you without rollback?",
      tool: { name: "Migration Gate", repo: "https://github.com/jenam977-dot/migration-gate", pypi: "https://pypi.org/project/migration-gate/", install: "pip install migration-gate" },
      fields: [
        { k: "rowsM", label: "Table size (million rows)", min: 0, max: 1000, step: 1 },
        { k: "change", label: "Change type", options: [[0, "Drop / rename column"], [1, "Add NOT NULL column, no default"], [2, "Create index (plain)"], [3, "Add nullable column + backfill later"], [4, "Create index CONCURRENTLY"]] },
        { k: "oldCode", label: "Old code still running during deploy", options: [[1, "Yes — rolling deploy"], [0, "No — full stop deploy"]] },
        { k: "rollback", label: "Rollback plan", options: [[0, "None"], [1, "Down migration written"], [2, "Expand/contract split"]] },
        { k: "lockTimeout", label: "Lock timeout set", options: [[0, "No"], [1, "Yes"]] }
      ],
      presets: {
        bad: { rowsM: 200, change: 0, oldCode: 1, rollback: 0, lockTimeout: 0 },
        good: { rowsM: 200, change: 4, oldCode: 1, rollback: 2, lockTimeout: 1 }
      },
      /* Lock time model: plain index/rewrite scans ~50k rows/s under lock;
         concurrent/nullable changes take a brief metadata lock only. */
      simulate(p) {
        const rows = p.rowsM * 1e6;
        const lockSec = [rows / 200000, rows / 200000, rows / 50000, 0.1, 0.1][p.change];
        const breaksOld = p.oldCode && (p.change === 0 || p.change === 1);
        let score = 100 - clamp(Math.log10(lockSec + 1) * 22, 0, 60) - (breaksOld ? 30 : 0)
          - (p.rollback === 0 ? 20 : p.rollback === 1 ? 5 : 0) - (p.lockTimeout ? 0 : 10);
        const findings = [];
        if (lockSec > 60) findings.push("Estimated table lock " + fmt(lockSec / 60) + " minutes on " + fmt(p.rowsM) + "M rows — writes queue behind it and the site stalls.");
        if (breaksOld) findings.push("Old code still runs during the rolling deploy and will error on the dropped/renamed shape — expand first, contract later.");
        if (p.rollback === 0) findings.push("No rollback: if this goes wrong mid-deploy, the only way out is forward, under pressure.");
        if (!p.lockTimeout) findings.push("No lock timeout: the migration can wait forever behind a long transaction, blocking everything behind it.");
        if (!findings.length) findings.push("Brief lock, old-code safe, reversible: this migration can ship during the day.");
        return finish(score, [
          ["Estimated lock", lockSec < 60 ? fmt(lockSec) + " s" : fmt(lockSec / 60) + " min"],
          ["Breaks old code", breaksOld ? "YES" : "No"], ["Table rows", fmt(rows)],
          ["Rollback", ["None", "Down migration", "Expand/contract"][p.rollback]]
        ], findings, [
          { label: "Your lock (s)", value: round(lockSec) },
          { label: "Concurrent (s)", value: 0.1 },
          { label: "Safe budget (s)", value: 5 }
        ]);
      },
      fixes: [
        ["Concurrent / nullable change", p => ({ ...p, change: p.change === 2 ? 4 : 3 })],
        ["Expand/contract + lock timeout", p => ({ ...p, rollback: 2, lockTimeout: 1 })],
        ["All fixes", p => ({ ...p, change: p.change === 2 ? 4 : 3, rollback: 2, lockTimeout: 1 })]
      ]
    },
    {
      id: "mcp", title: "MCP Guardian", icon: "⛉",
      tagline: "Your AI agent's tools are a supply chain. Scan them before they run.",
      tool: { name: "MCP Guardian", repo: "https://github.com/jenam977-dot/mcp-guardian", pypi: "https://pypi.org/project/mcp-guardian-cli/", install: "pip install mcp-guardian-cli" },
      fields: [
        { k: "servers", label: "MCP servers connected", min: 1, max: 30, step: 1 },
        { k: "shell", label: "Any server can run shell commands", options: [[1, "Yes"], [0, "No"]] },
        { k: "pinned", label: "Server versions pinned", options: [[0, "No — latest every launch"], [1, "Yes — pinned + reviewed"]] },
        { k: "secrets", label: "Secrets in config file", options: [[1, "Yes — plaintext keys"], [0, "No — env / vault"]] },
        { k: "network", label: "Servers can reach the internet", options: [[1, "Yes, unrestricted"], [0, "Allow-listed only"]] },
        { k: "files", label: "File access scope", options: [[2, "Whole home directory"], [1, "Project folder"], [0, "Read-only sandbox"]] }
      ],
      presets: {
        bad: { servers: 12, shell: 1, pinned: 0, secrets: 1, network: 1, files: 2 },
        good: { servers: 4, shell: 0, pinned: 1, secrets: 0, network: 0, files: 1 }
      },
      /* Lethal-trifecta model: private data + untrusted content + exfiltration
         channel. Each capability multiplies blast radius; pinning removes the
         rug-pull term (server changes behaviour after you approved it). */
      simulate(p) {
        const trifecta = (p.files > 0 ? 1 : 0) + (p.network ? 1 : 0) + (p.shell ? 1 : 0);
        let score = 100 - p.shell * 25 - (p.pinned ? 0 : 20) - p.secrets * 20
          - p.network * 12 - p.files * 10 - clamp((p.servers - 5) * 2, 0, 16)
          - (trifecta === 3 ? 15 : 0);
        const findings = [];
        if (trifecta === 3) findings.push("Lethal trifecta present: private files + shell + open network. One poisoned tool description can read and exfiltrate.");
        if (!p.pinned) findings.push("Unpinned servers: the code you approved today can change tomorrow without a diff — the rug-pull pattern.");
        if (p.secrets) findings.push("Plaintext secrets in MCP config get copied into dotfile repos, backups and screenshots.");
        if (p.files === 2) findings.push("Whole-home file access gives every server your SSH keys, documents and browser data.");
        if (!findings.length) findings.push("Pinned, scoped, no plaintext secrets: the agent's blast radius matches its job.");
        return finish(score, [
          ["Servers", String(p.servers)], ["Lethal trifecta", trifecta === 3 ? "PRESENT" : trifecta + "/3"],
          ["Rug-pull risk", p.pinned ? "Pinned" : "OPEN"], ["Secret exposure", p.secrets ? "Plaintext" : "Vault/env"],
          ["Blast radius", score >= 80 ? "Scoped" : score >= 50 ? "Wide" : "Critical"]
        ], findings, [
          { label: "Shell", value: p.shell * 25 }, { label: "Unpinned", value: p.pinned ? 0 : 20 },
          { label: "Secrets", value: p.secrets * 20 }, { label: "Network", value: p.network * 12 },
          { label: "Files", value: p.files * 10 }
        ]);
      },
      fixes: [
        ["Pin versions", p => ({ ...p, pinned: 1 })],
        ["Secrets to vault", p => ({ ...p, secrets: 0 })],
        ["Scope files + network", p => ({ ...p, files: 1, network: 0 })],
        ["All fixes", p => ({ ...p, pinned: 1, secrets: 0, files: 1, network: 0, shell: 0 })]
      ]
    },
    {
      id: "api", title: "API Contract", icon: "⇄",
      tagline: "Catch breaking API changes before your clients do.",
      tool: { name: "API Contract Guardian", repo: "https://github.com/jenam977-dot/api-contract-guardian", pypi: "https://pypi.org/project/api-contract-guardian/", install: "pip install api-contract-guardian" },
      fields: [
        { k: "removed", label: "Response fields removed", min: 0, max: 20, step: 1 },
        { k: "typeChange", label: "Field types changed", min: 0, max: 20, step: 1 },
        { k: "requiredAdded", label: "New required request fields", min: 0, max: 20, step: 1 },
        { k: "enumRemoved", label: "Enum values removed", min: 0, max: 20, step: 1 },
        { k: "added", label: "Optional fields added (safe)", min: 0, max: 50, step: 1 },
        { k: "bump", label: "Version bump planned", options: [[0, "Patch"], [1, "Minor"], [2, "Major"]] }
      ],
      presets: {
        bad: { removed: 3, typeChange: 2, requiredAdded: 1, enumRemoved: 2, added: 5, bump: 0 },
        good: { removed: 0, typeChange: 0, requiredAdded: 0, enumRemoved: 0, added: 5, bump: 1 }
      },
      /* Direction-aware rules: removing response fields, changing types, adding
         required request fields and removing enum values all break existing
         clients and demand a major bump. Optional additions are minor. */
      simulate(p) {
        const breaking = p.removed + p.typeChange + p.requiredAdded + p.enumRemoved;
        const needed = breaking > 0 ? 2 : p.added > 0 ? 1 : 0;
        const underBumped = p.bump < needed;
        let score = 100 - clamp(breaking * 9, 0, 70) - (underBumped ? 25 : 0);
        const findings = [];
        if (p.removed) findings.push(p.removed + " response field(s) removed: clients reading them break at runtime, not compile time.");
        if (p.requiredAdded) findings.push(p.requiredAdded + " new required request field(s): every existing client now sends invalid requests.");
        if (p.enumRemoved) findings.push(p.enumRemoved + " enum value(s) removed: clients with exhaustive switches fall through.");
        if (underBumped) findings.push("This change needs a " + ["patch", "minor", "major"][needed] + " bump; shipping it as " + ["patch", "minor", "major"][p.bump] + " breaks semver trust.");
        if (!findings.length) findings.push("Additive-only change with a matching version bump: clients upgrade when they choose.");
        return finish(score, [
          ["Breaking changes", String(breaking)], ["Safe additions", String(p.added)],
          ["Required bump", ["patch", "minor", "major"][needed]],
          ["Planned bump", ["patch", "minor", "major"][p.bump]],
          ["Client impact", breaking ? "Breaks existing clients" : "Backward compatible"]
        ], findings, [
          { label: "Removed", value: p.removed }, { label: "Type changes", value: p.typeChange },
          { label: "Required added", value: p.requiredAdded }, { label: "Enum removed", value: p.enumRemoved },
          { label: "Safe added", value: p.added }
        ]);
      },
      fixes: [
        ["Bump major honestly", p => ({ ...p, bump: 2 })],
        ["Deprecate instead of remove", p => ({ ...p, removed: 0, enumRemoved: 0 })],
        ["All fixes", p => ({ ...p, removed: 0, enumRemoved: 0, typeChange: 0, requiredAdded: 0, bump: 1 })]
      ]
    }
  ];

  const DIRECTORY = [
    { name: "Free API Doctor", desc: "Which of your free AI API keys actually work right now?", repo: "https://github.com/jenam977-dot/free-api-doctor", pypi: "https://pypi.org/project/free-api-doctor/", install: "pip install free-api-doctor" },
    { name: "LLM Gateway Doctor", desc: "Is your gateway down, or just the model?", repo: "https://github.com/jenam977-dot/llm-gateway-doctor", pypi: "https://pypi.org/project/llm-gateway-doctor/", install: "pip install llm-gateway-doctor" },
    { name: "PR Radar", desc: "Every open PR you own, one command.", repo: "https://github.com/jenam977-dot/pr-radar", pypi: "https://pypi.org/project/github-pr-radar/", install: "pip install github-pr-radar" },
    { name: "Tiny Arcade", desc: "115 browser games, MIT, leaderboard.", repo: "https://github.com/jenam977-dot/tiny-arcade", pypi: null, install: "https://arcade.manasonroads.cv/" }
  ];

  function labById(id) { return LABS.find(l => l.id === id) || LABS[0]; }
  function defaults(lab) { return { ...lab.presets.bad }; }
  /* Hash state: #lab=retry&baseRps=800&... — only known numeric fields survive. */
  function encodeState(labId, params) {
    const lab = labById(labId);
    const parts = ["lab=" + lab.id];
    for (const f of lab.fields) if (params[f.k] !== undefined) parts.push(f.k + "=" + encodeURIComponent(params[f.k]));
    return "#" + parts.join("&");
  }
  function decodeState(hash) {
    const out = {};
    const raw = String(hash || "").replace(/^#/, "");
    for (const pair of raw.split("&")) {
      const i = pair.indexOf("="); if (i < 1) continue;
      out[decodeURIComponent(pair.slice(0, i))] = decodeURIComponent(pair.slice(i + 1));
    }
    const lab = labById(out.lab);
    const params = defaults(lab);
    for (const f of lab.fields) {
      if (out[f.k] === undefined) continue;
      const v = Number(out[f.k]);
      if (!Number.isFinite(v)) continue;
      if (f.options) { if (f.options.some(o => o[0] === v)) params[f.k] = v; }
      else params[f.k] = clamp(v, f.min, f.max);
    }
    return { labId: lab.id, params };
  }
  function markdownReport(lab, params, result, shareUrl) {
    const lines = [
      "## FailureLab — " + lab.title + " (simulation)",
      "",
      "**Score " + result.score + "/100 (" + result.grade + ") — " + result.verdict + "**",
      "",
      "| Metric | Value |", "|---|---|",
      ...result.metrics.map(m => "| " + m[0] + " | " + m[1] + " |"),
      "",
      "### Findings",
      ...result.findings.map(f => "- " + f),
      "",
      "Run the real tool: `" + lab.tool.install + "` — " + lab.tool.repo,
      shareUrl ? "Reproduce this simulation: " + shareUrl : "",
      "",
      "_Deterministic simulation, not a measurement of your production system._"
    ];
    return lines.filter(l => l !== "").join("\n");
  }

  const api = { LABS, DIRECTORY, labById, defaults, encodeState, decodeState, markdownReport, verdict, grade };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.FailureLab = api;
})(typeof window !== "undefined" ? window : globalThis);
