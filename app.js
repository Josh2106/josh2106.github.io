// ─────────────────────────────────────────────────────────
// Portfolio interactions — vanilla JS, no libraries.
// ─────────────────────────────────────────────────────────

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)").matches;

document.getElementById("year").textContent = new Date().getFullYear();

// ─────────────────────────────────────────────────────────
// Small red trailing cursor dot (fine pointers only)
// ─────────────────────────────────────────────────────────
const cursorDot = $("#cursor-dot");
if (cursorDot && finePointer && !reduceMotion) {
  let mouseX = -100, mouseY = -100, cx = -100, cy = -100;
  window.addEventListener("mousemove", (e) => {
    mouseX = e.clientX;
    mouseY = e.clientY;
    cursorDot.classList.add("visible");
  });
  document.addEventListener("mouseleave", () => cursorDot.classList.remove("visible"));

  (function animateCursor() {
    cx += (mouseX - cx) * 0.22;
    cy += (mouseY - cy) * 0.22;
    cursorDot.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
    requestAnimationFrame(animateCursor);
  })();

  document.addEventListener("mouseover", (e) => {
    if (e.target.closest("a, button, [data-cursor='hover']")) cursorDot.classList.add("hover");
  });
  document.addEventListener("mouseout", (e) => {
    if (e.target.closest("a, button, [data-cursor='hover']")) cursorDot.classList.remove("hover");
  });
} else if (cursorDot) {
  cursorDot.remove();
}

// ─────────────────────────────────────────────────────────
// Scroll progress bar
// ─────────────────────────────────────────────────────────
const progressBar = $("#progress-bar");
window.addEventListener("scroll", () => {
  const h = document.documentElement;
  const max = h.scrollHeight - h.clientHeight;
  const pct = max > 0 ? (h.scrollTop / max) * 100 : 0;
  progressBar.style.width = `${pct}%`;
}, { passive: true });

// ─────────────────────────────────────────────────────────
// IntersectionObserver — reveal on scroll (subtle fade + 12px)
// ─────────────────────────────────────────────────────────
const io = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      entry.target.classList.add("in-view");
      io.unobserve(entry.target);
    }
  });
}, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });

$$(".reveal").forEach(el => io.observe(el));

// ─────────────────────────────────────────────────────────
// Number counters
// ─────────────────────────────────────────────────────────
function animateCount(el) {
  const target = parseInt(el.dataset.count, 10);
  const suffix = el.dataset.suffix || "";
  if (reduceMotion) {
    el.textContent = target.toLocaleString() + suffix;
    return;
  }
  const duration = 1600;
  const startTime = performance.now();

  function step(now) {
    const t = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic
    el.textContent = Math.floor(eased * target).toLocaleString() + suffix;
    if (t < 1) requestAnimationFrame(step);
    else el.textContent = target.toLocaleString() + suffix;
  }
  requestAnimationFrame(step);
}

const counterIO = new IntersectionObserver((entries) => {
  entries.forEach(entry => {
    if (entry.isIntersecting) {
      animateCount(entry.target);
      counterIO.unobserve(entry.target);
    }
  });
}, { threshold: 0.5 });

// In agents mode the counters start when agents.js "builds" the stats block.
window.animateCount = animateCount;
if (!document.documentElement.classList.contains("agents-anim")) {
  $$("[data-count]").forEach(el => counterIO.observe(el));
}

// ─────────────────────────────────────────────────────────
// Hero typewriter line ("Currently ...")
// ─────────────────────────────────────────────────────────
const typerTarget = $("#typer-target");
const typePhrases = [
  " Currently building end-to-end ML and computer vision systems.",
  " Currently working with LLM tooling, RAG, and context engineering.",
  " Currently open to AI/ML internships.",
  " Currently turning ideas into working pipelines.",
];
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function typeLoop() {
  let i = 0;
  while (true) {
    const phrase = typePhrases[i % typePhrases.length];
    for (let n = 0; n <= phrase.length; n++) {
      typerTarget.textContent = phrase.slice(0, n);
      await sleep(38);
    }
    await sleep(2400);
    for (let n = phrase.length; n >= 0; n--) {
      typerTarget.textContent = phrase.slice(0, n);
      await sleep(22);
    }
    await sleep(400);
    i++;
  }
}
if (typerTarget) {
  if (reduceMotion) typerTarget.textContent = typePhrases[0];
  else typeLoop();
}

// ─────────────────────────────────────────────────────────
// Magnetic buttons (subtle pull toward cursor)
// ─────────────────────────────────────────────────────────
function bindMagnetic(btn) {
  if (!finePointer || reduceMotion) return;
  btn.addEventListener("mousemove", (e) => {
    const rect = btn.getBoundingClientRect();
    const x = e.clientX - rect.left - rect.width / 2;
    const y = e.clientY - rect.top - rect.height / 2;
    btn.style.transform = `translate(${x * 0.12}px, ${y * 0.12}px)`;
  });
  btn.addEventListener("mouseleave", () => { btn.style.transform = ""; });
}
$$(".magnetic").forEach(bindMagnetic);

// ─────────────────────────────────────────────────────────
// Projects — numbered editorial blocks rendered from projects.json
// ─────────────────────────────────────────────────────────
const grid = $("#projects-grid");

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

const pad2 = (n) => String(n).padStart(2, "0");

// Project data kept in-memory after fetch so the modal can read it.
// PROJECTS keeps the projects.json order; ORDER is the display order
// (featured first, then the rest) as indices into PROJECTS.
let PROJECTS = [];
let ORDER = [];

function renderProject(p, idx, pos) {
  const num = pad2(pos + 1);
  const classes = ["work-item", "reveal"];
  if (p.featured) classes.push("featured");

  const meta = [p.year, p.role].filter(Boolean).map(escapeHtml).join(" · ");
  const badge = p.featured ? `<span class="chip-flagship">Flagship</span>` : "";
  const points = (p.highlights || []).slice(0, 3).map(h => `<li>${escapeHtml(h)}</li>`).join("");
  const tags = (p.tags || []).slice(0, 6).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join("");

  // Demo media (same logic as the original card renderer): video for mp4/webm/mov, img otherwise.
  const isVideo = p.image && /\.(mp4|webm|mov)$/i.test(p.image);
  let media = "";
  if (p.image) {
    media = isVideo
      ? `<div class="work-media"><video src="${escapeHtml(p.image)}" autoplay muted loop playsinline preload="metadata" aria-label="${escapeHtml(p.title)} demo"></video></div>`
      : `<div class="work-media"><img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.title)} preview" loading="lazy" /></div>`;
  } else {
    media = `<div class="work-media work-media-empty" aria-hidden="true"><span>${escapeHtml(p.emoji || "📁")}</span></div>`;
  }

  const links = [
    `<button type="button" class="work-link work-open" data-open>View details <span aria-hidden="true">↗</span></button>`
  ];
  if (p.links?.code) links.push(`<a class="work-link" href="${escapeHtml(p.links.code)}" target="_blank" rel="noopener">Source <span aria-hidden="true">↗</span></a>`);
  if (p.links?.demo) links.push(`<a class="work-link" href="${escapeHtml(p.links.demo)}" target="_blank" rel="noopener">Live demo <span aria-hidden="true">↗</span></a>`);

  // hover affordance inside the media box
  if (media) media = media.replace(/<\/div>$/, `<span class="work-peek" aria-hidden="true">View details<b>↗</b></span></div>`);

  return `
    <article class="${classes.join(" ")}" data-project-index="${idx}" data-pos="${pos}" data-cursor="hover" data-build="fade" data-build-label="Work · ${num}">
      <div class="work-top">
        <span class="work-num">${num}</span>
        <div class="work-top-meta">
          ${badge}
          ${meta ? `<span class="work-meta">${meta}</span>` : ""}
        </div>
      </div>
      ${media}
      <h3 class="work-title">${escapeHtml(p.title)}</h3>
      <p class="work-tagline">${escapeHtml(p.tagline || "")}</p>
      ${points ? `<ul class="work-points">${points}</ul>` : ""}
      <div class="work-tags">${tags}</div>
      <div class="work-links">${links.join("")}</div>
    </article>
  `;
}

// ─────────────────────────────────────────────────────────
// Modal logic
// ─────────────────────────────────────────────────────────
const modal = $("#project-modal");
const modalContent = $("#modal-content");
let lastFocus = null;

function renderModalContent(p, pos) {
  const tags = (p.tags || []).map(t => `<span class="tag">${escapeHtml(t)}</span>`).join("");
  const highlights = (p.highlights || []).map(h => `<li>${escapeHtml(h)}</li>`).join("");
  const metrics = (p.metrics || []).map(m => `
    <div class="metric-card">
      <span class="metric-value">${escapeHtml(m.value)}</span>
      <span class="metric-label">${escapeHtml(m.label)}</span>
    </div>
  `).join("");

  const meta = [];
  if (p.featured) meta.push(`<span class="chip-flagship">Flagship</span>`);
  if (p.year) meta.push(`<span>${escapeHtml(p.year)}</span>`);
  if (p.role) meta.push(`<span>${escapeHtml(p.role)}</span>`);

  const actions = [];
  if (p.links?.demo) actions.push(`<a href="${escapeHtml(p.links.demo)}" target="_blank" rel="noopener" class="btn btn-primary">Live demo <span class="arrow" aria-hidden="true">↗</span></a>`);
  if (p.links?.code) actions.push(`<a href="${escapeHtml(p.links.code)}" target="_blank" rel="noopener" class="btn btn-ghost">Source code <span class="arrow" aria-hidden="true">↗</span></a>`);

  const isVideo = p.image && /\.(mp4|webm|mov)$/i.test(p.image);
  const media = p.image
    ? (isVideo
        ? `<div class="modal-media"><video src="${escapeHtml(p.image)}" autoplay muted loop playsinline controls preload="metadata"></video></div>`
        : `<div class="modal-media"><img src="${escapeHtml(p.image)}" alt="${escapeHtml(p.title)}" /></div>`)
    : "";

  return `
    ${media}

    <div class="modal-hero">
      <span class="modal-num">${pad2(pos + 1)}</span>
      <div class="modal-meta">${meta.join("")}</div>
      <h2 class="modal-title">${escapeHtml(p.title)}</h2>
      <p class="modal-tagline">${escapeHtml(p.tagline || "")}</p>
    </div>

    ${p.details ? `
      <div class="modal-section">
        <h4>About</h4>
        <p>${escapeHtml(p.details)}</p>
      </div>
    ` : ""}

    ${metrics ? `
      <div class="modal-section">
        <h4>Key results</h4>
        <div class="modal-metrics">${metrics}</div>
      </div>
    ` : ""}

    ${highlights ? `
      <div class="modal-section">
        <h4>Highlights</h4>
        <ul class="modal-highlights">${highlights}</ul>
      </div>
    ` : ""}

    ${p.learnings ? `
      <div class="modal-section">
        <h4>What I learned</h4>
        <p>${escapeHtml(p.learnings)}</p>
      </div>
    ` : ""}

    <div class="modal-section">
      <h4>Stack</h4>
      <div class="modal-tags">${tags}</div>
    </div>

    ${actions.length ? `<div class="modal-actions">${actions.join("")}</div>` : ""}
  `;
}

function openProjectModal(idx, pos) {
  const p = PROJECTS[idx];
  if (!p) return;
  lastFocus = document.activeElement;
  modalContent.innerHTML = renderModalContent(p, pos);
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.classList.add("no-scroll");
  $(".modal-panel", modal).scrollTop = 0;
  $(".modal-close", modal).focus({ preventScroll: true });
}

function closeProjectModal() {
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.classList.remove("no-scroll");
  $$("video", modalContent).forEach(v => v.pause());
  if (lastFocus && typeof lastFocus.focus === "function") lastFocus.focus({ preventScroll: true });
}

// Backdrop + close-button click
modal.addEventListener("click", (e) => {
  if (e.target.closest("[data-close]")) closeProjectModal();
});

// Esc to close
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && modal.classList.contains("open")) closeProjectModal();
});

async function loadProjects() {
  try {
    const resp = await fetch("projects.json");
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    PROJECTS = await resp.json();

    // Featured first, then the rest — each group keeps its JSON order.
    const all = PROJECTS.map((p, i) => i);
    ORDER = [...all.filter(i => PROJECTS[i].featured), ...all.filter(i => !PROJECTS[i].featured)];
    grid.innerHTML = ORDER.map((idx, pos) => renderProject(PROJECTS[idx], idx, pos)).join("");

    $$(".work-item", grid).forEach(item => {
      io.observe(item);
      item.addEventListener("click", (e) => {
        // Let real links (Source / Live demo) behave normally.
        if (e.target.closest("a")) return;
        openProjectModal(parseInt(item.dataset.projectIndex, 10), parseInt(item.dataset.pos, 10));
      });
    });
    // Some browsers skip autoplay for media inserted via innerHTML; nudge them.
    $$("video", grid).forEach(v => { v.muted = true; const pr = v.play(); if (pr) pr.catch(() => {}); });
    document.dispatchEvent(new CustomEvent("projects:rendered"));
  } catch (err) {
    grid.innerHTML = `<p class="muted">Could not load projects.json: ${escapeHtml(err.message)}</p>`;
  }
}

loadProjects();

// ─────────────────────────────────────────────────────────
// Scroll spy — active section in nav
// ─────────────────────────────────────────────────────────
const navLinks = $$(".nav-links a[data-section]");
// Certifications has no nav entry; it highlights Skills.
const NAV_ALIAS = { certifications: "skills" };
const sectionIds = ["top", "projects", "about", "experience", "skills", "certifications", "contact"];
const sectionEls = sectionIds.map(id => document.getElementById(id)).filter(Boolean);

function setActiveSection(id) {
  const navId = NAV_ALIAS[id] || id;
  navLinks.forEach(link => link.classList.toggle("active", link.dataset.section === navId));
}

window.addEventListener("scroll", () => {
  document.body.classList.toggle("scrolled", window.scrollY > 200);
}, { passive: true });

const sectionObserver = new IntersectionObserver((entries) => {
  let best = null;
  entries.forEach(entry => {
    if (entry.isIntersecting && (!best || entry.intersectionRatio > best.intersectionRatio)) best = entry;
  });
  if (best) setActiveSection(best.target.id);
}, {
  rootMargin: "-30% 0px -50% 0px",
  threshold: [0, 0.25, 0.5, 0.75, 1],
});

sectionEls.forEach(el => sectionObserver.observe(el));
setActiveSection("top");
