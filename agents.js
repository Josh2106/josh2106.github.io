// ─────────────────────────────────────────────────────────
// "AI agents building the site live" — Figma-multiplayer style.
//
// Boot screen → 12 agent cursors enter from the edges and go straight to
// their hero blocks. For every block an agent DRAWS the selection frame by
// tracing its rectangle (TL → TR → BR → BL → TL), then the box fills, the
// frame dissolves and the agent parks at the nearest viewport edge.
// Lower sections are built the same way as they scroll into view.
//
// Cursors never wander: an agent is either working on a block or parked.
// Vanilla JS, no libraries. All content is in the DOM from the start;
// unbuilt blocks are only visually hidden (opacity) under html.agents-anim.
// ─────────────────────────────────────────────────────────
(() => {
  const root = document.documentElement;
  window.__agentsReady = true;
  if (!root.classList.contains("agents")) return; // narrow screens: plain site

  const ANIM = root.classList.contains("agents-anim"); // false under reduced motion
  const qs = (s, r = document) => r.querySelector(s);
  const qsa = (s, r = document) => [...r.querySelectorAll(s)];
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);

  // ── Clock that stops while paused ───────────────────────
  let paused = false;
  let pausedAt = 0, pausedTotal = 0;
  const clock = () => (paused ? pausedAt : performance.now()) - pausedTotal;
  /** setTimeout-style wait that does not advance while paused */
  async function pwait(ms) {
    const end = clock() + ms;
    while (clock() < end) await wait(Math.min(40, Math.max(8, end - clock())));
  }

  // ── Agents ──────────────────────────────────────────────
  const AGENTS = [
    ["Hero",       "#facc15", "#1a1400"], // yellow
    ["Typesetter", "#3b82f6", "#fff"],    // blue
    ["Palette",    "#22c55e", "#04140a"], // green
    ["Cutout",     "#ec4899", "#fff"],    // pink
    ["Layout",     "#a855f7", "#fff"],    // purple
    ["Copywriter", "#f97316", "#1d0b00"], // orange
    ["QA",         "#14b8a6", "#00140f"], // teal
    ["Motion",     "#ef4444", "#fff"],    // red
    ["Data",       "#a3e635", "#0f1400"], // lime
    ["A11y",       "#38bdf8", "#00121a"], // sky
    ["Infra",      "#f5f5f5", "#000"],    // white
    ["Ship",       "#7c3aed", "#fff"],    // violet
  ];
  const ARROW = '<svg class="agent-arrow" viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 1.2l4.9 13.2 1.9-5.4 5.5-1.9z"/></svg>';

  const layer = document.createElement("div");
  layer.className = "agent-layer";
  layer.setAttribute("aria-hidden", "true");
  document.body.appendChild(layer);

  /*
   * Agent target modes (resolved to viewport coords every frame):
   *   { mode: "el",  els, fx, fy } – follow a point on live elements
   *   { mode: "doc", x, y }        – a fixed document point (scrolls with the page)
   *   { mode: "view", x, y }       – a fixed viewport point (parking spot)
   *   { mode: "pen" }              – position is set directly by a frame trace
   */
  const agents = AGENTS.map(([name, c, ink], i) => {
    const el = document.createElement("div");
    el.className = "agent";
    el.style.setProperty("--c", c);
    el.style.setProperty("--ink", ink);
    el.innerHTML = `${ARROW}<span class="agent-pill"><i></i>${name}</span>`;
    layer.appendChild(el);
    return {
      name, el, i,
      x: -80, y: -80, vx: 0, vy: 0,
      tx: -80, ty: -80,
      target: { mode: "view", x: -80, y: -80 },
      busy: false,
      queue: [],
      slot: null,
      lastX: innerWidth / 2, lastY: innerHeight / 2,
      phase: Math.random() * Math.PI * 2,
      k: rand(0.085, 0.1),   // spring stiffness
      damp: rand(0.74, 0.78) // < 1 → slight overshoot
    };
  });
  const byName = (n) => agents.find((a) => a.name === n);

  function unionRect(els) {
    let l = Infinity, t = Infinity, r = -Infinity, b = -Infinity;
    for (const e of els) {
      const rc = e.getBoundingClientRect();
      if (!rc.width && !rc.height) continue;
      l = Math.min(l, rc.left); t = Math.min(t, rc.top);
      r = Math.max(r, rc.right); b = Math.max(b, rc.bottom);
    }
    if (l === Infinity) return null;
    return { left: l, top: t, right: r, bottom: b, width: r - l, height: b - t };
  }

  // ── Parking: a tidy 3-column stack in the bottom-right corner ──
  // (the hero's text column and CTA live bottom-left, so that corner stays clear;
  //  the stack sits above the centred status bar)
  function parkAgent(a) {
    const vw = document.documentElement.clientWidth, vh = innerHeight;
    const narrow = vw < 768;
    // phones: a tighter 4-column grid above the (shorter) status bar
    const SLOT_W = narrow ? 82 : 100, ROW_H = narrow ? 28 : 32, COLS = narrow ? 4 : 3;
    const taken = new Set(agents.filter((o) => o !== a && o.slot).map((o) => o.slot.idx));
    let idx = 0;
    while (taken.has(idx)) idx++;
    a.slot = { idx };
    const col = idx % COLS, row = Math.floor(idx / COLS);
    // sit low in the corner unless the stack would collide with the centred status bar
    const clearOfBar = !narrow && vw - 104 - (COLS - 1) * SLOT_W > vw / 2 + 230;
    const base = clearOfBar ? vh - 58 : vh - (narrow ? 76 : 100);
    const right = narrow ? 12 : 104;
    a.target = { mode: "view", x: Math.max(8, vw - right - 70 - col * SLOT_W), y: base - row * ROW_H };
    a.el.classList.add("parked");
  }

  // ── Selection frames (reusable pool, drawn edge by edge) ─
  const framePool = [];
  function getFrame() {
    let f = framePool.find((x) => !x._busy);
    if (!f) {
      f = document.createElement("div");
      f.className = "sel-frame";
      f.setAttribute("aria-hidden", "true");
      f.innerHTML =
        '<span class="sel-label"></span>' +
        '<i class="e et"></i><i class="e er"></i><i class="e eb"></i><i class="e el"></i>' +
        '<i class="h tl"></i><i class="h tr"></i><i class="h br"></i><i class="h bl"></i>';
      document.body.appendChild(f);
      f._edges = qsa(".e", f);
      f._handles = qsa(".h", f);
      framePool.push(f);
    }
    f._busy = true;
    f.className = "sel-frame";
    f._edges.forEach((e) => (e.style.transform = "scale(0)"));
    return f;
  }
  function releaseFrame(f) {
    f.classList.add("out");
    setTimeout(() => { f._busy = false; f.className = "sel-frame"; }, 320);
  }

  // Active traces (advanced by the rAF loop)
  const traces = new Set();

  /** Frame rectangle (document coords) around els, padded and clamped to the page width */
  function frameRectFor(els) {
    const rc = unionRect(els);
    if (!rc) return null;
    const pad = 6, maxR = document.documentElement.clientWidth - 3;
    const left = Math.max(3, rc.left - pad);
    const right = Math.min(maxR, rc.right + pad);
    const top = rc.top - pad;
    return { x: left + scrollX, y: Math.max(3, top + scrollY), w: right - left, h: rc.height + pad * 2 };
  }

  /** Draw the frame: the agent traces TL → TR → BR → BL → TL, the outline follows the pen. */
  function traceFrame(agent, f, R) {
    return new Promise((resolve) => {
      const W = R.w, H = R.h;
      // time per edge ∝ edge length (with a floor), whole loop 600–900ms
      const total = clamp(600 + (W + H) * 0.12, 600, 900);
      const lens = [W, H, W, H];
      const floor = (W + H) * 2 * 0.12;
      const weights = lens.map((l) => Math.max(l, floor));
      const sum = weights.reduce((s, v) => s + v, 0);
      const durs = weights.map((w) => (w / sum) * total);
      f.style.left = `${R.x}px`;
      f.style.top = `${R.y}px`;
      f.style.width = `${W}px`;
      f.style.height = `${H}px`;
      f.classList.add("drawing");
      f._handles[0].classList.add("pop"); // TL appears where the pen lands
      agent.target = { mode: "pen" };
      traces.add({ agent, f, R, durs, start: clock(), resolve, lastSeg: -1 });
    });
  }

  /** Advance every active trace — called from the rAF loop (writes only). */
  function stepTraces(now) {
    for (const tr of traces) {
      const { agent, f, R, durs } = tr;
      let t = now - tr.start, seg = 0;
      while (seg < 4 && t > durs[seg]) { t -= durs[seg]; seg++; }
      const p = seg < 4 ? easeInOut(clamp(t / durs[seg], 0, 1)) : 1;
      const E = f._edges;
      // Edge scales: completed edges = 1, current edge = p, upcoming = 0
      const s = [0, 1, 2, 3].map((i) => (i < seg ? 1 : i === seg ? p : 0));
      E[0].style.transform = `scaleX(${s[0]})`; // top   (grows → right)
      E[1].style.transform = `scaleY(${s[1]})`; // right (grows ↓)
      E[2].style.transform = `scaleX(${s[2]})`; // bottom(grows ← left)
      E[3].style.transform = `scaleY(${s[3]})`; // left  (grows ↑)
      // Pen position in document coords
      let px, py;
      if (seg === 0) { px = R.x + R.w * p; py = R.y; }
      else if (seg === 1) { px = R.x + R.w; py = R.y + R.h * p; }
      else if (seg === 2) { px = R.x + R.w * (1 - p); py = R.y + R.h; }
      else if (seg === 3) { px = R.x; py = R.y + R.h * (1 - p); }
      else { px = R.x; py = R.y; }
      agent.x = px - scrollX; agent.y = py - scrollY; agent.vx = agent.vy = 0;
      // corner handles pop as each corner is reached; label after the first edge
      if (seg !== tr.lastSeg) {
        for (let c = 1; c <= Math.min(seg, 3); c++) f._handles[c].classList.add("pop");
        if (seg >= 1) f.classList.add("labelled");
        tr.lastSeg = seg;
      }
      if (seg >= 4) {
        f._handles.forEach((h) => h.classList.add("pop"));
        f.classList.add("closed");
        traces.delete(tr);
        tr.resolve();
      }
    }
  }

  // ── Motion loop (rAF): batch reads, then writes ─────────
  let running = false;
  let lastT = performance.now();

  function frame(nowReal) {
    const dt = Math.min(3, (nowReal - lastT) / 16.667);
    lastT = nowReal;
    if (!paused) {
      const now = clock();
      // READ phase — every layout read for this frame happens here
      for (const a of agents) {
        const T = a.target;
        if (T.mode === "el") {
          const rc = unionRect(T.els);
          if (rc) {
            a.tx = rc.left + rc.width * T.fx + (T.ox || 0);
            a.ty = rc.top + rc.height * T.fy + (T.oy || 0);
          }
        } else if (T.mode === "doc") {
          a.tx = T.x - scrollX; a.ty = T.y - scrollY;
        } else if (T.mode === "view") {
          a.tx = T.x; a.ty = T.y;
        }
      }
      // WRITE phase
      stepTraces(now);
      const t = now / 1000;
      for (const a of agents) {
        if (a.target.mode !== "pen") {
          const ax = (a.tx - a.x) * a.k, ay = (a.ty - a.y) * a.k;
          a.vx = (a.vx + ax * dt) * Math.pow(a.damp, dt);
          a.vy = (a.vy + ay * dt) * Math.pow(a.damp, dt);
          a.x += a.vx * dt;
          a.y += a.vy * dt;
        }
        // tiny breathing jitter (±1.5px) so nobody looks frozen
        const jx = Math.sin(t * 1.6 + a.phase) * 1.5;
        const jy = Math.cos(t * 1.25 + a.phase * 1.3) * 1.5;
        a.el.style.transform = `translate3d(${(a.x + jx).toFixed(1)}px, ${(a.y + jy).toFixed(1)}px, 0)`;
      }
    }
    requestAnimationFrame(frame);
  }

  function startLoop() {
    if (running) return;
    running = true;
    lastT = performance.now();
    requestAnimationFrame(frame);
  }

  function placeAgent(a, x, y) {
    a.x = a.tx = x; a.y = a.ty = y; a.vx = a.vy = 0;
    a.target = { mode: "view", x, y };
    a.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  /** Put every agent just outside a random viewport edge, ready to enter. */
  function stageOffscreen() {
    const vw = document.documentElement.clientWidth, vh = innerHeight;
    agents.forEach((a, i) => {
      const edge = i % 4;
      const sx = edge === 1 ? vw + 70 : edge === 3 ? -70 : rand(0.1, 0.9) * vw;
      const sy = edge === 0 ? -70 : edge === 2 ? vh + 70 : rand(0.15, 0.85) * vh;
      placeAgent(a, sx, sy);
      a.lastX = sx; a.lastY = clamp(sy, 0, vh);
      a.el.classList.add("on");
    });
  }

  // ── Progress / status bar ───────────────────────────────
  const pctEl = qs("#agent-pct");
  const bar = qs("#agent-bar");
  function updatePct() {
    const all = qsa("[data-build]");
    if (!all.length || !pctEl) return;
    const built = all.filter((e) => e.classList.contains("built")).length;
    pctEl.textContent = `${Math.round((built / all.length) * 100)}%`;
  }

  // ── Fill ────────────────────────────────────────────────
  const CHAR_MS = 28;
  function contentDuration(el) {
    if (el.dataset.build === "type") return Math.max(380, el.textContent.trim().length * CHAR_MS);
    if (el.dataset.build === "soft") return 900;
    return 520;
  }
  function reveal(el) {
    if (el.dataset.build === "type") {
      const n = Math.max(1, el.textContent.trim().length);
      el.style.setProperty("--chars", n);
      el.style.setProperty("--type-ms", `${Math.max(380, n * CHAR_MS)}ms`);
    }
    el.classList.add("built");
    if (el.classList.contains("hero-stats") && window.animateCount) {
      qsa("[data-count]", el).forEach((c) => window.animateCount(c));
    }
  }

  // ── One block: approach → trace frame → fill → dissolve ─
  const claimed = new WeakSet(); // blocks already assigned to an agent

  async function runTask(agent, job) {
    const els = job.els.filter((e) => e && !e.classList.contains("built"));
    if (!els.length) return;
    const label = `${agent.name} · ${job.label || els[0].dataset.buildLabel || "Block"}`;
    agent.el.classList.remove("parked");
    agent.el.classList.add("working");
    agent.slot = null;

    // 1. Glide to the block's top-left corner (follows the element if the page scrolls)
    agent.target = { mode: "el", els, fx: 0, fy: 0, ox: -6, oy: -6 };
    const t0 = clock();
    let settled = 0;
    while (clock() - t0 < 1400) {
      await pwait(30);
      const dist = Math.hypot(agent.tx - agent.x, agent.ty - agent.y);
      settled = dist < 10 ? settled + 1 : 0;
      if (settled >= 2) break;
    }

    // 2. Draw the frame
    const R = frameRectFor(els);
    const f = getFrame();
    f.firstChild.textContent = label;
    if (R) await traceFrame(agent, f, R);

    // 3. Park just outside the frame's top-right corner, then fill
    if (R) agent.target = { mode: "doc", x: R.x + R.w + 10, y: R.y - 6 };
    await pwait(100);
    els.forEach(reveal);
    updatePct();
    const dur = Math.max(...els.map(contentDuration));
    await pwait(dur + 300);

    // 4. Dissolve
    releaseFrame(f);
    agent.el.classList.remove("working");
    if (R) { agent.lastX = R.x + R.w - scrollX; agent.lastY = R.y - scrollY; }
  }

  async function agentWorker(agent) {
    if (agent.busy) return;
    agent.busy = true;
    while (agent.queue.length) {
      const job = agent.queue.shift();
      if (job.delay) await pwait(job.delay);
      await runTask(agent, job);
      job.done && job.done();
    }
    agent.busy = false;
    parkAgent(agent);
  }

  function assign(agent, job) {
    return new Promise((resolve) => {
      job.done = resolve;
      agent.queue.push(job);
      agentWorker(agent);
    });
  }

  /** Nearest idle (parked) agent; otherwise the one with the shortest queue. */
  function pickAgent(rc, exclude) {
    const cx = rc ? rc.left : innerWidth / 2, cy = rc ? rc.top : innerHeight / 2;
    let best = null, bestD = Infinity;
    for (const a of agents) {
      if (a.busy || exclude.has(a)) continue;
      const d = (a.x - cx) ** 2 + (a.y - cy) ** 2;
      if (d < bestD) { bestD = d; best = a; }
    }
    if (best) return best;
    return agents.filter((a) => !exclude.has(a)).sort((a, b) => a.queue.length - b.queue.length)[0] || agents[0];
  }

  // ── Hero build: distinct agents, staggered, several frames in parallel ─
  const hero = qs("#top");
  const nameLines = qsa(".hero-name > [data-build]");
  const HERO_STEPS = [
    { els: () => [qs(".nav")],                         agent: "Infra" },
    { els: () => [qs(".hero-eyebrow")],                agent: "Copywriter" },
    { els: () => [nameLines[0]],                       agent: "Typesetter", label: "Hero · Name" },
    { els: () => [nameLines[1]],                       agent: "Hero",       label: "Hero · Name" },
    { els: () => [qs(".hero-role")],                   agent: "Palette" },
    { els: () => [qs(".hero-bio"), qs(".hero-typer")], agent: "QA" },
    { els: () => [qs(".hero-cta")],                    agent: "Ship" },
    { els: () => [qs(".hero-caption")],                agent: "A11y" },
    { els: () => [qs(".hero-portrait")],               agent: "Cutout" },
    { els: () => [qs(".hero-stats")],                  agent: "Data" },
    { els: () => [qs(".hero-backdrop")],               agent: "Layout" },
  ];
  const HERO_STAGGER = 230;
  const heroTargets = () => qsa("[data-build]", hero).concat([qs(".nav")]);

  function runHeroBuild() {
    const jobs = HERO_STEPS.map((step, i) =>
      assign(byName(step.agent), { els: step.els(), label: step.label, delay: i * HERO_STAGGER })
    );
    // the one agent without a hero block just walks in and parks
    agents.filter((a) => !HERO_STEPS.some((s) => s.agent === a.name) && !a.busy).forEach(parkAgent);
    return Promise.all(jobs);
  }

  function resetHero() {
    heroTargets().forEach((el) => {
      el.classList.remove("built");
      el.style.removeProperty("--chars");
      el.style.removeProperty("--type-ms");
    });
    qsa("[data-count]", hero).forEach((c) => { c.textContent = "0"; });
    updatePct();
  }

  // ── Build-on-scroll for lower sections ──────────────────
  let scrollQueue = [];
  let flushTimer = null;
  const scrollIO = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      const enough = e.intersectionRatio >= 0.2 || e.intersectionRect.height >= innerHeight * 0.4;
      if (!enough) continue;
      scrollIO.unobserve(e.target);
      if (!e.target.classList.contains("built") && !claimed.has(e.target)) scrollQueue.push(e.target);
    }
    if (scrollQueue.length && !flushTimer) flushTimer = setTimeout(flushScrollQueue, 40);
  }, { threshold: [0, 0.2, 0.4] });

  function flushScrollQueue() {
    flushTimer = null;
    const q = scrollQueue.splice(0);
    const rects = q.map((el) => el.getBoundingClientRect()); // one batched read
    const used = new Set();
    q.map((el, i) => ({ el, r: rects[i] }))
      .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
      .forEach(({ el, r }, i) => {
        claimed.add(el);
        const agent = pickAgent(r, used);
        used.add(agent);
        assign(agent, { els: [el], delay: i * 150 });
      });
  }

  function observeScrollBlocks() {
    qsa("[data-build]").forEach((el) => {
      if (hero.contains(el) || el.classList.contains("nav") || el.classList.contains("built")) return;
      if (el._agentObserved) return;
      el._agentObserved = true;
      scrollIO.observe(el);
    });
    updatePct();
  }

  // ── Boot screen ─────────────────────────────────────────
  async function boot() {
    const screen = qs("#boot-screen");
    if (!root.classList.contains("boot") || !screen) return;
    const dots = qsa(".boot-ring i", screen);
    const count = qs("#boot-count", screen);
    for (let i = 0; i < 12; i++) {
      await wait(105);
      dots[i] && dots[i].classList.add("on");
      if (count) count.textContent = String(i + 1);
    }
    await wait(220);
    screen.classList.add("leaving");
    await wait(420);
    root.classList.remove("boot");
    try { sessionStorage.setItem("agents-booted", "1"); } catch (e) {}
  }

  // ── Status bar controls ─────────────────────────────────
  const pauseBtn = qs("#agent-pause");
  const replayBtn = qs("#agent-replay");
  if (pauseBtn) {
    pauseBtn.addEventListener("click", () => {
      if (!paused) { pausedAt = performance.now(); paused = true; }
      else { pausedTotal += performance.now() - pausedAt; paused = false; }
      pauseBtn.setAttribute("aria-pressed", String(paused));
      pauseBtn.setAttribute("aria-label", paused ? "Resume agent cursors" : "Pause agent cursors");
      bar && bar.classList.toggle("paused", paused);
      layer.classList.toggle("paused", paused);
    });
  }
  if (replayBtn) {
    replayBtn.addEventListener("click", async () => {
      replayBtn.disabled = true;
      if (scrollY > 10) {
        scrollTo({ top: 0, behavior: "smooth" });
        const t0 = performance.now();
        while (scrollY > 10 && performance.now() - t0 < 1500) await wait(60);
        scrollTo({ top: 0, behavior: "instant" });
      }
      resetHero();
      await wait(200);
      await runHeroBuild();
      replayBtn.disabled = false;
    });
  }

  // ── Start ───────────────────────────────────────────────
  if (!ANIM) {
    // Reduced motion: finished site, cursors parked next to real elements, no motion.
    qsa("[data-build]").forEach((el) => el.classList.add("built"));
    qsa("[data-count]").forEach((c) => window.animateCount && window.animateCount(c));
    const spots = [".brand", ".nav-links a", ".hero-name", ".hero-role", ".hero-bio", ".hero-cta .btn",
      ".hero-caption", ".hero-portrait", ".hero-stats .stat", ".hero-backdrop", ".hero-eyebrow", ".scroll-hint"];
    const rects = spots.map((s) => { const e = qs(s); return e && e.getBoundingClientRect(); });
    agents.forEach((a, i) => {
      const r = rects[i];
      const x = r ? r.left + r.width * 0.7 : 80 + i * 60;
      const y = r ? r.top + r.height * 0.6 : 120;
      a.el.style.position = "absolute";
      placeAgent(a, x + scrollX, y + scrollY);
      a.el.classList.add("on");
    });
    layer.classList.add("static");
    if (replayBtn) replayBtn.hidden = true;
    if (pauseBtn) pauseBtn.hidden = true;
    updatePct();
    document.addEventListener("projects:rendered", () => {
      qsa("[data-build]").forEach((el) => el.classList.add("built"));
      updatePct();
    });
    return;
  }

  (async () => {
    observeScrollBlocks();
    document.addEventListener("projects:rendered", observeScrollBlocks);
    stageOffscreen();
    await boot();
    // measure frames with the final web fonts, not the fallback
    try { await Promise.race([document.fonts.ready, wait(1200)]); } catch (e) {}
    startLoop();
    await runHeroBuild();
  })();

  // Safety net: the hero is never hidden longer than ~10s, even if timers were throttled.
  setTimeout(() => {
    heroTargets().filter((el) => !el.classList.contains("built")).forEach(reveal);
    updatePct();
  }, 10000);
})();
