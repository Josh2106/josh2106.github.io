// ─────────────────────────────────────────────────────────
// "AI agents building the site live" — Figma-multiplayer style.
// Boot screen → 12 agent cursors fly in → hero is assembled element
// by element under selection frames → lower sections build on scroll.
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
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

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

  const agents = AGENTS.map(([name, c, ink], i) => {
    const el = document.createElement("div");
    el.className = "agent";
    el.style.setProperty("--c", c);
    el.style.setProperty("--ink", ink);
    el.innerHTML = `${ARROW}<span class="agent-pill"><i></i>${name}</span>`;
    layer.appendChild(el);
    return {
      name, el, i,
      x: -60, y: -60, vx: 0, vy: 0,      // position / velocity (viewport px)
      tx: -60, ty: -60,                  // free target
      attach: null,                      // { els, fx, fy } follow an element
      busy: false,
      nextIdle: 0,
      phase: Math.random() * Math.PI * 2,
      jitterSpeed: rand(1.2, 2.2),
      k: rand(0.05, 0.075),              // spring stiffness (~lerp 0.06–0.1 feel)
      damp: rand(0.72, 0.78),            // < 1 → slight overshoot
    };
  });

  // Elements idle agents like to hover near
  const IDLE_SELECTORS = [
    ".nav-links a", ".brand", ".hero-name", ".hero-role", ".hero-portrait",
    ".hero-cta .btn", ".hero-stats .stat", ".section-head .display",
    ".work-item", ".work-title", ".tag", ".contact-row", ".timeline-role",
    ".about-card", ".cert-card", ".skill-group h3",
  ];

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

  function randomIdleTarget(a) {
    const vw = innerWidth, vh = innerHeight;
    if (Math.random() < 0.72) {
      // Try a few times to find a real element currently on screen
      for (let n = 0; n < 4; n++) {
        const cands = qsa(pick(IDLE_SELECTORS));
        if (!cands.length) continue;
        const rc = pick(cands).getBoundingClientRect();
        if (rc.bottom < 40 || rc.top > vh - 60 || rc.right < 0 || rc.left > vw) continue;
        a.tx = rc.left + rc.width * rand(0.15, 0.85);
        a.ty = Math.max(70, Math.min(vh - 90, rc.top + rc.height * rand(0.2, 0.8)));
        return;
      }
    }
    a.tx = rand(vw * 0.06, vw * 0.9);
    a.ty = rand(80, vh - 100);
  }

  // ── Motion loop (rAF): batch reads, then writes ─────────
  let paused = false;
  let running = false;
  let lastT = performance.now();

  function frame(now) {
    const dt = Math.min(2.5, (now - lastT) / 16.667); // frames elapsed, clamped
    lastT = now;

    if (!paused) {
      // READ phase — all layout reads happen here, before any style writes
      for (const a of agents) {
        if (a.attach) {
          const rc = unionRect(a.attach.els);
          if (rc) {
            const fx = typeof a.attach.fx === "function" ? a.attach.fx(now) : a.attach.fx;
            a.tx = rc.left + rc.width * fx;
            a.ty = rc.top + rc.height * a.attach.fy;
          }
        } else if (!a.busy && now > a.nextIdle) {
          randomIdleTarget(a);
          a.nextIdle = now + rand(2000, 5000);
        }
      }
      // PHYSICS + WRITE phase
      for (const a of agents) {
        const ax = (a.tx - a.x) * a.k, ay = (a.ty - a.y) * a.k;
        a.vx = (a.vx + ax * dt) * Math.pow(a.damp, dt);
        a.vy = (a.vy + ay * dt) * Math.pow(a.damp, dt);
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        const t = now / 1000;
        const jx = Math.sin(t * a.jitterSpeed + a.phase) * 2;
        const jy = Math.cos(t * a.jitterSpeed * 0.8 + a.phase * 1.3) * 2;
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
    a.el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  function flyIn() {
    const vw = innerWidth, vh = innerHeight;
    agents.forEach((a, i) => {
      const edge = i % 4;
      const sx = edge === 1 ? vw + 60 : edge === 3 ? -60 : rand(0, vw);
      const sy = edge === 0 ? -60 : edge === 2 ? vh + 60 : rand(0, vh);
      placeAgent(a, sx, sy);
      // scattered landing spots on a loose grid so they don't clump
      const col = i % 4, row = Math.floor(i / 4);
      a.tx = vw * (0.12 + col * 0.24) + rand(-60, 60);
      a.ty = vh * (0.22 + row * 0.26) + rand(-50, 50);
      a.nextIdle = performance.now() + rand(1800, 3800);
      a.el.classList.add("on");
    });
  }

  // ── Selection frames (reusable pool) ────────────────────
  const framePool = [];
  function getFrame() {
    let f = framePool.find((x) => !x._busy);
    if (!f) {
      f = document.createElement("div");
      f.className = "sel-frame";
      f.setAttribute("aria-hidden", "true");
      f.innerHTML = '<span class="sel-label"></span><i class="h tl"></i><i class="h tr"></i><i class="h bl"></i><i class="h br"></i>';
      document.body.appendChild(f);
      framePool.push(f);
    }
    f._busy = true;
    return f;
  }
  function showFrame(els, label) {
    const rc = unionRect(els);
    const f = getFrame();
    if (!rc) return f;
    const pad = 6;
    // Document coordinates, so frames stay glued to content while scrolling.
    // Clamp horizontally so a full-width element's frame never pokes past the edge.
    const maxR = document.documentElement.clientWidth - 3;
    const left = Math.max(3, rc.left - pad);
    const right = Math.min(maxR, rc.right + pad);
    f.style.left = `${left + scrollX}px`;
    f.style.top = `${Math.max(3, rc.top + scrollY - pad)}px`;
    f.style.width = `${right - left}px`;
    f.style.height = `${rc.height + pad * 2}px`;
    f.firstChild.textContent = label;
    f.classList.remove("out");
    // force style flush once, then animate in
    void f.offsetWidth;
    f.classList.add("in");
    return f;
  }
  function hideFrame(f) {
    f.classList.remove("in");
    f.classList.add("out");
    setTimeout(() => { f._busy = false; f.classList.remove("out"); }, 320);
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

  // ── Build one element ───────────────────────────────────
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

  function nearestFreeAgent(rc) {
    const cx = rc ? rc.left + rc.width / 2 : innerWidth / 2;
    const cy = rc ? rc.top + rc.height / 2 : innerHeight / 2;
    let best = null, bestD = Infinity;
    for (const a of agents) {
      if (a.busy) continue;
      const d = (a.x - cx) ** 2 + (a.y - cy) ** 2;
      if (d < bestD) { bestD = d; best = a; }
    }
    return best || pick(agents);
  }

  /**
   * An agent glides to `els`, a selection frame snaps around them,
   * the content appears, the frame dissolves, the agent drifts off.
   */
  async function buildTask(els, opts = {}) {
    els = els.filter((e) => e && !e.classList.contains("built"));
    if (!els.length) return;
    const rc0 = unionRect(els);
    const agent = opts.agent || nearestFreeAgent(rc0);
    const label = `${agent.name} · ${opts.label || els[0].dataset.buildLabel || "Block"}`;
    const isType = els[0].dataset.build === "type";
    const dur = Math.max(...els.map(contentDuration));

    agent.busy = true;
    agent.attach = { els, fx: rand(0.55, 0.9), fy: rand(0.35, 0.85) };
    agent.el.classList.add("working");
    await wait(opts.travel ?? 420);

    const f = showFrame(els, label);
    await wait(110);

    if (isType) {
      // ride along with the "typing" caret
      const t0 = performance.now();
      agent.attach = { els, fx: (now) => Math.min(1, (now - t0) / dur) * 0.98 + 0.02, fy: 0.85 };
    }
    els.forEach(reveal);
    updatePct();
    await wait(dur + 300);

    hideFrame(f);
    agent.attach = null;
    agent.busy = false;
    agent.el.classList.remove("working");
    agent.tx = agent.x + rand(-160, 160);
    agent.ty = Math.max(70, Math.min(innerHeight - 90, agent.y + rand(-90, 120)));
    agent.nextIdle = performance.now() + rand(900, 2600);
  }

  // ── Hero build sequence (~6s) ───────────────────────────
  const hero = qs("#top");
  const nameLines = qsa(".hero-name > [data-build]");
  const HERO_STEPS = [
    { els: () => [qs(".nav")],                             agent: "Infra",      gap: 380 },
    { els: () => [qs(".hero-eyebrow")],                    agent: "Copywriter", gap: 360 },
    { els: () => [nameLines[0]],                           agent: "Typesetter", gap: 420, label: "Hero · Name" },
    { els: () => [nameLines[1]],                           agent: "Hero",       gap: 460, label: "Hero · Name" },
    { els: () => [qs(".hero-role")],                       agent: "Palette",    gap: 520 },
    { els: () => [qs(".hero-bio"), qs(".hero-typer")],     agent: "Copywriter", gap: 520 },
    { els: () => [qs(".hero-cta")],                        agent: "Ship",       gap: 440 },
    { els: () => [qs(".hero-caption")],                    agent: "A11y",       gap: 380 },
    { els: () => [qs(".hero-portrait")],                   agent: "Cutout",     gap: 520 },
    { els: () => [qs(".hero-stats")],                      agent: "Data",       gap: 520 },
    { els: () => [qs(".hero-backdrop")],                   agent: "Layout",     gap: 0, fy: 0.5 },
  ];
  const heroTargets = () => qsa("[data-build]", hero).concat([qs(".nav")]);

  let heroRun = 0;
  async function runHeroBuild() {
    const run = ++heroRun;
    const tasks = [];
    for (const step of HERO_STEPS) {
      if (run !== heroRun) return;
      const agent = agents.find((a) => a.name === step.agent);
      // If that agent is still busy from a previous step, borrow the nearest free one.
      const who = agent && !agent.busy ? agent : undefined;
      tasks.push(buildTask(step.els(), { agent: who, label: step.label }));
      await wait(step.gap);
    }
    await Promise.all(tasks);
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
      const tallEnough = e.intersectionRatio >= 0.2 || e.intersectionRect.height >= innerHeight * 0.4;
      if (!tallEnough) continue;
      scrollIO.unobserve(e.target);
      if (!e.target.classList.contains("built")) scrollQueue.push(e.target);
    }
    if (scrollQueue.length && !flushTimer) flushTimer = setTimeout(flushScrollQueue, 30);
  }, { threshold: [0, 0.2, 0.4] });

  function flushScrollQueue() {
    flushTimer = null;
    // order by on-screen position so they build top-to-bottom, left-to-right
    const q = scrollQueue.splice(0);
    const rects = q.map((el) => el.getBoundingClientRect());
    q.map((el, i) => ({ el, r: rects[i] }))
      .sort((a, b) => a.r.top - b.r.top || a.r.left - b.r.left)
      .forEach(({ el }, i) => setTimeout(() => buildTask([el], { travel: 380 }), i * 150));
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
      paused = !paused;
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
      await wait(250);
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
    await boot();
    flyIn();
    startLoop();
    await wait(450);
    await runHeroBuild();
  })();

  // Safety net: nothing stays hidden longer than ~9s after load, even if a timer was throttled.
  setTimeout(() => {
    heroTargets().filter((el) => !el.classList.contains("built")).forEach(reveal);
    updatePct();
  }, 9000);
})();
