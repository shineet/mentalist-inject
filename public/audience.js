const socket = io({
  // Let Socket.IO use WebSocket when available and fall back to polling if needed.
  // This is more reliable on mobile networks and venue Wi‑Fi.
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 400,
  reconnectionDelayMax: 2000,
  timeout: 20000,
});

function getRoomName() {
  const params = new URLSearchParams(window.location.search);
  const raw = (params.get("room") || params.get("r") || "SHOW").trim();
  return (raw || "SHOW").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "SHOW";
}

const ROOM = getRoomName();
try { document.title = `Audience - ${ROOM}`; } catch {}

// ================= REVEAL/REVIEW BACKGROUND MUSIC =================
// iOS Safari requires a user gesture before audio can play.
// We unlock audio on the first user interaction anywhere on the page.
const revealMusic = new Audio("/music.mp3");
const reviewMusic = new Audio("/review.mp3");
const schoolShowMusic = new Audio(); // no default track -- Cinematic is silent unless a URL is set
const karaokeMusic = new Audio();
karaokeMusic.preload = "auto";
karaokeMusic.volume = 1.0;
try { karaokeMusic.setAttribute?.("playsinline", ""); } catch {}

// Visible button is required on iPhone/Safari/Chrome mobile because audio cannot
// start from a host-triggered websocket event until the audience taps once.
let audioEnableBtn = null;
function ensureAudioEnableButton() {
  if (audioEnableBtn) return audioEnableBtn;
  const existingEnableButton = document.getElementById("btnEnableSound");
  if (existingEnableButton) {
    audioEnableBtn = existingEnableButton;
    try { audioEnableBtn.addEventListener("click", unlockAudio, true); } catch {}
    return audioEnableBtn;
  }
  audioEnableBtn = document.createElement("button");
  audioEnableBtn.id = "audioEnableBtn";
  audioEnableBtn.textContent = "Tap to Enable Sound";
  audioEnableBtn.style.cssText = [
    "position:fixed", "left:50%", "bottom:22px", "transform:translateX(-50%)",
    "z-index:999999", "border:0", "border-radius:999px", "padding:14px 20px",
    "font:700 16px -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Arial,sans-serif",
    "background:#7c5cff", "color:white", "box-shadow:0 10px 30px rgba(0,0,0,.35)",
    "cursor:pointer"
  ].join(";");
  audioEnableBtn.addEventListener("click", unlockAudio, true);
  document.addEventListener("DOMContentLoaded", () => {
    if (!audioUnlocked && !document.body.contains(audioEnableBtn)) document.body.appendChild(audioEnableBtn);
  });
  if (document.body && !document.body.contains(audioEnableBtn)) document.body.appendChild(audioEnableBtn);
  return audioEnableBtn;
}
function hideAudioEnableButton() {
  try { audioEnableBtn?.remove(); } catch {}
  try { document.getElementById("soundHint")?.classList.add("hidden"); } catch {}
}
ensureAudioEnableButton();
revealMusic.loop = true;
reviewMusic.loop = true;
schoolShowMusic.loop = true;
revealMusic.preload = "auto";
reviewMusic.preload = "auto";
schoolShowMusic.preload = "auto";
revealMusic.volume = 0.7;
reviewMusic.volume = 0.7;
schoolShowMusic.volume = 0.5;

function setAudioSource(audio, url) {
  const next = (url || "").trim();
  if (!next) {
    // Explicit clear -- only relevant for schoolShowMusic, which has no
    // fallback default (reveal/review always pass a non-empty URL, so this
    // branch is a no-op for them). Without this, removing a previously-set
    // Cinematic music URL would leave the old track cached and playable.
    if (audio.src) {
      try { audio.pause(); audio.currentTime = 0; } catch {}
      audio.removeAttribute("src");
      try { audio.load(); } catch {}
    }
    return;
  }
  if (audio.src === new URL(next, window.location.href).href) return;
  try { audio.pause(); audio.currentTime = 0; } catch {}
  audio.src = next;
  try { audio.load(); } catch {}
}

function updateMediaSources(state) {
  setAudioSource(revealMusic, state?.revealMusicUrl || state?.musicUrl || "/music.mp3");
  setAudioSource(reviewMusic, state?.reviewMusicUrl || state?.reviewAudioUrl || "/review.mp3");
  // No fallback path here (unlike reveal/review above) -- Cinematic
  // stays silent unless Shine explicitly sets a music URL for it.
  setAudioSource(schoolShowMusic, state?.schoolShow?.musicUrl || "");
  warmClientPhoto(state);
}

// Pull the client photo into the browser cache the MOMENT the state names it,
// which is minutes before the photo step runs.
//
// Why it matters: the photo step gives the image a few seconds and then gives
// up. A first hit on a cold Supabase project can take longer than that, so the
// photo silently failed on the one run that mattered and worked every time it
// was checked afterwards -- because by then it was warm. Fetching it early
// means the step finds it already cached.
const warmedPhotos = new Set();
function warmClientPhoto(state) {
  const u = (state?.clientImageUrl || "").trim();
  if (!u || u === "/client.png" || warmedPhotos.has(u)) return;
  warmedPhotos.add(u);
  const img = new Image();
  img.src = u;
}

// Some mobile browsers behave better if these are explicitly inline.
try { revealMusic.setAttribute?.("playsinline", ""); } catch {}
try { reviewMusic.setAttribute?.("playsinline", ""); } catch {}
try { schoolShowMusic.setAttribute?.("playsinline", ""); } catch {}

let audioUnlocked = false;
let pendingMusicPhase = "idle"; // track latest phase so music can start right after unlock

function stopAllMusic() {
  try { revealMusic.pause(); revealMusic.currentTime = 0; } catch {}
  try { reviewMusic.pause(); reviewMusic.currentTime = 0; } catch {}
  try { schoolShowMusic.pause(); schoolShowMusic.currentTime = 0; } catch {}
  stopKaraoke(false);
}

// Prime without awaiting: keeps it inside the gesture call stack on iOS.
function primeMediaEl(a) {
  try { a.muted = true; } catch {}
  const p = a.play?.();
  if (p && typeof p.then === "function") {
    p.then(() => {
      try { a.pause(); a.currentTime = 0; } catch {}
      try { a.muted = false; } catch {}
    }).catch(() => {
      try { a.muted = false; } catch {}
    });
  } else {
    // Older browsers: best effort
    try { a.pause(); a.currentTime = 0; } catch {}
    try { a.muted = false; } catch {}
  }
}

function unlockAudio() {
  if (audioUnlocked) return;

  primeMediaEl(revealMusic);
  primeMediaEl(reviewMusic);
  primeMediaEl(schoolShowMusic);
  primeMediaEl(karaokeMusic);

  audioUnlocked = true;
  hideAudioEnableButton();

  window.removeEventListener("pointerdown", unlockAudio, true);
  window.removeEventListener("touchstart", unlockAudio, true);
  window.removeEventListener("keydown", unlockAudio, true);

  // If we already received a phase before unlock, start the right track now.
  try { setMusicForPhase(pendingMusicPhase); } catch {}
}

// Audio unlock happens only from the visible Enable Sound button.
// This prevents the button from disappearing after an accidental page tap.

async function setMusicForPhase(phase) {
  if (phase === "karaoke") return;
  if (!audioUnlocked) { ensureAudioEnableButton(); return; }

  if (phase === "reveal_sequence" || phase === "revealed") {
    try { reviewMusic.pause(); reviewMusic.currentTime = 0; } catch {}
    try { await revealMusic.play(); } catch (err) { ensureAudioEnableButton(); }
    return;
  }

  if (phase === "review") {
    try { revealMusic.pause(); revealMusic.currentTime = 0; } catch {}
    try { await reviewMusic.play(); } catch (err) { ensureAudioEnableButton(); }
    return;
  }

  if (phase === "school_show") {
    try { revealMusic.pause(); revealMusic.currentTime = 0; } catch {}
    try { reviewMusic.pause(); reviewMusic.currentTime = 0; } catch {}
    if (!schoolShowMusic.src) return; // no music configured -- stay silent, not an error
    try { await schoolShowMusic.play(); } catch (err) { ensureAudioEnableButton(); }
    return;
  }

  // idle or anything else
  stopAllMusic();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopAllMusic();
});
// ================================================================


socket.emit("client:role", { role: "audience", room: ROOM });

const DEFAULT_LOGO_PATH = "/logo.png";

const fxLayer = document.getElementById("fxLayer");

const views = {
  idle: document.getElementById("viewIdle"),
  logo: document.getElementById("viewLogo"),
  anim: document.getElementById("viewAnim"),
  reveal: document.getElementById("viewReveal"),
  client: document.getElementById("viewClient"),
  schoolShow: document.getElementById("viewSchoolShow"),
  review: document.getElementById("viewReview"),
  karaoke: document.getElementById("viewKaraoke"),
  interactive: document.getElementById("viewInteractive"),
};

const logoImg = document.getElementById("logoImg");
const revealImg = document.getElementById("revealImg");
const revealFrame = document.getElementById("revealFrame");
const frameFallback = document.getElementById("frameFallback");
const btnOpenReveal = document.getElementById("btnOpenReveal");

const clientCard = document.getElementById("clientCard");
const clientImg = document.getElementById("clientImg");
const clientMsg = document.getElementById("clientMsg");

const schoolShowHeadingEl = document.getElementById("schoolShowHeading");
const schoolShowBodyEl = document.getElementById("schoolShowBody");

const karaokeBg = document.getElementById("karaokeBg");
const karaokeTitleEl = document.getElementById("karaokeTitleEl");
const karaokePrev = document.getElementById("karaokePrev");
const karaokeCurrent = document.getElementById("karaokeCurrent");
const karaokeNext = document.getElementById("karaokeNext");
const karaokeReadyMsg = document.getElementById("karaokeReadyMsg");
const btnKaraokeStart = document.getElementById("btnKaraokeStart");
const karaokeStatus = document.getElementById("karaokeStatus");
let karaokeLines = [];
let karaokeTimer = null;
let lastKaraokeKey = "";
let lastKaraokeState = null;
let karaokeUserStarted = false;
let karaokeReady = false;
let lastKaraokePhase = "idle";
let lastKaraokeResyncAt = 0;

// Larger, formatted text cards. New lines typed on the host page are preserved.
function applyClientTextStyle(state = {}) {
  if (!clientCard) return;
  const cfg = state.clientSplash || {};
  const size = Math.min(10, Math.max(3, Number(cfg.textSize || cfg.fontSizeVw || 6.2)));
  clientCard.style.whiteSpace = "pre-line";
  clientCard.style.fontSize = `clamp(34px, ${size}vw, 96px)`;
  clientCard.style.lineHeight = "1.08";
  clientCard.style.width = "min(96vw, 1220px)";
  clientCard.style.maxWidth = "96vw";
  clientCard.style.minHeight = "58vh";
  clientCard.style.padding = "clamp(24px, 4.2vw, 68px)";
  clientCard.style.display = "flex";
  clientCard.style.alignItems = "center";
  clientCard.style.justifyContent = "center";
  clientCard.style.textAlign = "center";
  clientCard.style.overflowWrap = "break-word";
}


const btnReview = document.getElementById("btnReview");
const countdownEl = document.getElementById("countdown");
const reviewTitleEl = document.getElementById("reviewTitle");
const reviewMsgEl = document.getElementById("reviewMsg");
const idleHeart = document.getElementById("idleHeart");
const idleLogo = document.getElementById("idleLogo");

// Corporate mode: show the company logo on the waiting screen instead of the
// heart. Returns true when the logo is shown (so the caller can silence beats).
function applyIdleVisual(state = {}) {
  const url = (state.idleLogoUrl || "").trim();
  const showLogo = !!state.corporateMode && !!url;
  if (showLogo) {
    if (idleLogo && idleLogo.getAttribute("src") !== url) idleLogo.src = url;
    idleLogo?.classList.remove("hidden");
    idleHeart?.classList.add("hidden");
  } else {
    idleLogo?.classList.add("hidden");
    idleHeart?.classList.remove("hidden");
  }
  return showLogo;
}

// Heart sound UI
const soundHint = document.getElementById("soundHint");
const btnEnableSound = document.getElementById("btnEnableSound");

let redirectTimer = null;
let countdownInterval = null;
let running = false;
let lastPhase = null;
let lastSeq = 0;
let runToken = 0;
function isCurrentRun(token) { return token === runToken; }

// Prevent reloading reveal media when host refreshes
let currentRevealUrl = null;
let currentRevealType = null;

// ---------- Warm preload for client.png (prevents “sometimes not showing”) ----------
let _clientWarm = false;
function warmClientImage() {
  if (_clientWarm) return;
  _clientWarm = true;
  const img = new Image();
  img.src = "/client.jpg";
}
warmClientImage();

// ---------- Connection banner ----------
const netBanner = document.createElement("div");
netBanner.style.cssText = [
  "position:fixed",
  "left:12px",
  "right:12px",
  "top:10px",
  "z-index:9999",
  "padding:10px 12px",
  "border-radius:14px",
  "background:rgba(0,0,0,0.72)",
  "backdrop-filter: blur(8px)",
  "color:#fff",
  "font: 600 13px/1.2 system-ui, -apple-system, Segoe UI, Roboto, Arial",
  "display:none",
].join(";");
netBanner.textContent = "Reconnecting… keep this page open";
document.body.appendChild(netBanner);

function showNetBanner(show, text) {
  if (text) netBanner.textContent = text;
  netBanner.style.display = show ? "block" : "none";
}

// Auto-reload when a newer build is deployed, so a left-open audience phone can
// never run stale code. The server revision arrives in the /state.json poll. We
// remember the revision the page loaded with; if it changes we reload — but ONLY
// on the idle screen with nothing running, so a reveal/karaoke/review is never
// interrupted. (Deploys reset the room to idle, so phones refresh between shows.)
let loadedRevision = null;
let reloadingForUpdate = false;
function maybeReloadForNewVersion(serverRevision, phase) {
  if (!serverRevision || reloadingForUpdate) return;
  if (loadedRevision === null) { loadedRevision = serverRevision; return; }
  if (serverRevision === loadedRevision) return;
  if (phase === "idle" && !running) {
    reloadingForUpdate = true;
    try { location.reload(); } catch { reloadingForUpdate = false; }
  }
  // If not idle, do nothing now; a later poll will reload once we return to idle.
}

let pollTimer = null;
async function pollStateOnce() {
  try {
    const r = await fetch(`/state.json?room=${encodeURIComponent(ROOM)}&v=${Date.now()}`, { cache: "no-store" });
    const j = await r.json();
    if (j?.ok && j.state) await handleStateUpdate(j.state);
    if (j?.ok) maybeReloadForNewVersion(j.revision, j.state?.phase);
  } catch {}
}

function startPollingFallback() {
  if (pollTimer) return;
  // Always keep a light polling backup running. This makes the show reliable even
  // if the phone temporarily misses a WebSocket event.
  pollTimer = setInterval(pollStateOnce, 1000);
  pollStateOnce();
}
function stopPollingFallback() {
  // Intentionally keep polling available; do not stop it on reconnect.
  // The handler ignores already-seen seq numbers, so this is safe.
}

// ---------- Heartbeat sound (WebAudio) ----------
let audioCtx = null;
let beatsTimer = null;

function ensureAudioCtx() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) audioCtx = new Ctx();
  }
  return audioCtx;
}

function playThump() {
  const ctx = ensureAudioCtx();
  if (!ctx) return;

  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(85, now);
  osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.25, now + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);

  const osc2 = ctx.createOscillator();
  osc2.type = "triangle";
  osc2.frequency.setValueAtTime(180, now);
  const gain2 = ctx.createGain();
  gain2.gain.setValueAtTime(0.0001, now);
  gain2.gain.exponentialRampToValueAtTime(0.08, now + 0.008);
  gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);

  osc.connect(gain).connect(ctx.destination);
  osc2.connect(gain2).connect(ctx.destination);

  osc.start(now);
  osc.stop(now + 0.16);
  osc2.start(now);
  osc2.stop(now + 0.06);
}

function stopBeats() {
  if (beatsTimer) clearInterval(beatsTimer);
  beatsTimer = null;
}

async function startBeats() {
  const ctx = ensureAudioCtx();
  if (!ctx) return false;

  try {
    if (ctx.state === "suspended") await ctx.resume();
    // Do not hide the Enable Sound control here. Only unlockAudio() hides it.

    stopBeats();
    const period = 1050;

    playThump();
    setTimeout(playThump, 180);

    beatsTimer = setInterval(() => {
      playThump();
      setTimeout(playThump, 180);
    }, period);

    return true;
  } catch {
    return false;
  }
}

function maybeStartBeatsWithFallback() {
  startBeats().then((ok) => {
    if (!ok && soundHint) soundHint.classList.remove("hidden");
  });
}

if (btnEnableSound) {
  btnEnableSound.addEventListener("click", async () => {
    try { unlockAudio(); } catch {}
    const ok = await startBeats();
    if (!ok && soundHint) soundHint.classList.remove("hidden");
  });
}

// ---------- FX ----------
function clearFx() {
  if (fxLayer) fxLayer.innerHTML = "";
}

function spawnFancyFx(durationMs) {
  clearFx();
  if (!fxLayer) return;

  const emojis = ["✨", "💫", "🌟", "🪄", "💖", "❤️"];
  const count = 38;

  for (let i = 0; i < count; i++) {
    const el = document.createElement("div");
    el.className = "fx";
    el.textContent = emojis[Math.floor(Math.random() * emojis.length)];

    const left = Math.random() * 100;
    const startY = 100 + Math.random() * 30;
    const size = 18 + Math.random() * 22;

    const dur = Math.max(2800, durationMs * (0.6 + Math.random() * 0.9));
    el.style.left = `${left}vw`;
    el.style.top = `${startY}vh`;
    el.style.fontSize = `${size}px`;
    el.style.setProperty("--dur", `${dur}ms`);
    el.style.animationDelay = `${Math.random() * 900}ms`;

    fxLayer.appendChild(el);
  }

  setTimeout(() => clearFx(), Math.max(1200, durationMs + 1500));
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, Math.max(0, ms)));
}

function stopRedirectStuff() {
  if (redirectTimer) clearTimeout(redirectTimer);
  redirectTimer = null;
  if (countdownInterval) clearInterval(countdownInterval);
  countdownInterval = null;
  countdownEl.textContent = "";
}

function showOnly(key) {
  Object.entries(views).forEach(([k, el]) => {
    el.classList.toggle("hidden", k !== key);
  });
  // The interactive field wants the entire screen, and this routine plays no
  // audio, so the Sound pill has nothing to offer while it is up. It comes
  // back for every other phase, so a spectator who never enabled sound still
  // gets the prompt before anything that needs it.
  //
  // The same class also makes the document scrollable (see audience.html),
  // which is what lets iPhone Safari hide its toolbars in landscape. On <html>
  // as well as <body> because both carry height:100%/overflow:hidden and either
  // one left alone keeps the page unscrollable.
  const fieldUp = key === "interactive";
  document.body.classList.toggle("fieldFullScreen", fieldUp);
  document.documentElement.classList.toggle("fieldFullScreen", fieldUp);
  if (!fieldUp) window.scrollTo(0, 0);
}

// ── Interactive emoji routine ───────────────────────────────────────────────
// The set, the instructions and the proof that they converge live in
// interactive-set.js. This only draws the current step.
// The id of the set currently drawn into the field, or null. Compared rather
// than a plain boolean so switching between the logo and emoji routines
// rebuilds the field instead of leaving the previous one on screen.
let interactiveDrawn = null;

/* Fills the letterboxing with decoration.
 *
 * The field is a fixed 3:2 shape and has to stay one: it is what makes a phone
 * and a projector compute the same answers. On a wider screen that leaves black
 * bars, which Shine could see.
 *
 * Filler is the way out. It answers no instruction, so it can be placed
 * anywhere at all -- including outside the proven region -- without touching
 * the routine. Someone starting on a margin item still moves to the nearest
 * face on round 1, and every face converges. So the live geometry stays exactly
 * as verified while the decoration runs to the edges of whatever screen it is
 * on.
 *
 * Positions are generated per device, since the margin depends on the screen.
 * That is fine precisely because none of it can be chosen by any instruction.
 */
function fillMargins(grid, set, box) {
  grid.querySelectorAll(".marginCell").forEach((c) => c.remove());
  const stage = grid.parentElement;
  if (!stage) return;
  const view = stage.parentElement;
  if (!view) return;

  const g = grid.getBoundingClientRect();
  const v = view.getBoundingClientRect();
  if (!g.width || !v.width) return;

  // How far the screen extends past the field, as a fraction of the field.
  const overX = Math.max(0, (v.width - g.width) / 2 / g.width);
  const overY = Math.max(0, (v.height - g.height) / 2 / g.height);
  if (overX < 0.02 && overY < 0.02) return;

  const kit = globalThis.InteractiveSet;
  const pool = (kit && kit.ROSTER && kit.ROSTER.filler) || [];
  if (!pool.length) return;

  // Same spacing as the field itself, so the margins do not read as a
  // different, looser band of decoration.
  const step = (kit.PACK || 0.118) / box.w;
  const placed = set.items.map((i) => ({
    x: INTERACTIVE_INSET + (i.x / box.w) * (1 - 2 * INTERACTIVE_INSET),
    y: INTERACTIVE_INSET + (i.y / box.h) * (1 - 2 * INTERACTIVE_INSET),
  }));

  // Deterministic per device, so it does not reshuffle on every re-render.
  let seed = Math.round(v.width * 7 + v.height * 13);
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  let n = 0;
  for (let i = 0; i < 900 && n < 60; i++) {
    const x = -overX + rand() * (1 + 2 * overX);
    const y = -overY + rand() * (1 + 2 * overY);
    // Only the margins -- the field itself is already full.
    if (x > -0.01 && x < 1.01 && y > -0.01 && y < 1.01) continue;
    if (placed.some((p) => Math.hypot((p.x - x) * box.w, (p.y - y) * box.h) < (kit.PACK || 0.118))) continue;
    placed.push({ x, y });

    const cell = document.createElement("div");
    cell.className = "cell marginCell";
    cell.textContent = pool[Math.floor(rand() * pool.length)];
    cell.style.left = x * 100 + "%";
    cell.style.top = y * 100 + "%";
    cell.style.setProperty("--tilt", ((rand() * 2 - 1) * 14).toFixed(2) + "deg");
    grid.appendChild(cell);
    n += 1;
  }
}

// Fraction of the box kept clear on all four sides. See the note where it is
// applied: presentational only, and provably harmless to the geometry.
const INTERACTIVE_INSET = 0.018;

function renderInteractive(state) {
  const kit = globalThis.InteractiveSet;
  const grid = document.getElementById("interactiveGrid");
  const say = document.getElementById("interactiveSay");
  if (!kit || !grid || !say) return;

  // Which routine is on screen is decided by one thing: whether this gig has a
  // client logo. With one, the field carries logo tiles and closes on the
  // nearest logo. Without one it must not invent a logo nobody chose, so it is
  // emoji only and closes on the nearest green thing. Two genuinely different
  // layouts, each with its own searched seed.
  const clientLogo = state.interactiveLogoUrl || state.logoUrl || "";
  const set = kit.setFor(clientLogo);
  const box = set.box || { w: 1.5, h: 1 };

  // Built once per set. Re-creating the nodes on every state broadcast would
  // restart the CSS transition and make the final vanish stutter -- but the
  // field HAS to be rebuilt if the set itself changed, which happens when a
  // logo is pasted or cleared while the routine is already on screen.
  // Read from the verified set rather than from server state, so the reveal can
  // never disagree with the routine that produced it.
  const targetItem = kit.verifySet(set).target;

  if (interactiveDrawn !== set.id) {
    grid.innerHTML = "";
    // The vanish collapses INWARD: whatever sits furthest from the survivor
    // goes first and the field closes in on it, rather than everything fading
    // at once. Same information, but it reads as the room narrowing to one
    // thing instead of as a screen being cleared. The delay is baked in per
    // cell here, so the whole animation is CSS at reveal time.
    const far = targetItem
      ? Math.max(...set.items.map((i) => kit.distance(i, targetItem)))
      : 1;
    set.items.forEach((item) => {
      const cell = document.createElement("div");
      cell.className = "cell";
      cell.dataset.id = item.id;

      if (item.kind === "logo") {
        // Logos sit on a white plate. That is not decoration: the closing
        // instruction is "move to the nearest LOGO", so a spectator has to sort
        // five marks from forty-four emoji in about a second. The plate makes
        // them one obvious family at a glance, and it also means a client logo
        // drawn in any colour still reads on the dark background.
        cell.classList.add("logoCell");
        const img = document.createElement("img");
        img.alt = "";
        img.decoding = "async";
        cell.appendChild(img);
      } else {
        cell.textContent = item.emoji;
      }

      // Percentages of a fixed-aspect box, so the scatter is geometrically
      // identical on a phone and on a projector. Round 1 asks for the nearest
      // face, so if these reflowed per device the answers would differ.
      //
      // INSET pulls everything away from the edges, because each item is
      // centred on its point and the ones near an edge hung half out of the
      // grid -- a logo plate is wide enough that it landed on the caption.
      // Safe to do: it scales both axes by the same factor in a box whose
      // aspect is fixed, so every distance shrinks by the same amount and the
      // nearest-neighbour relations the whole routine rests on are untouched.
      cell.style.left = (INTERACTIVE_INSET + (item.x / box.w) * (1 - 2 * INTERACTIVE_INSET)) * 100 + "%";
      cell.style.top = (INTERACTIVE_INSET + (item.y / box.h) * (1 - 2 * INTERACTIVE_INSET)) * 100 + "%";
      cell.style.setProperty("--tilt", (item.tilt || 0).toFixed(2) + "deg");
      // 1 at the furthest point, 0 at the survivor. CSS turns this into a
      // delay, so items go out in rings closing on the target.
      const nearness = targetItem && far > 0
        ? 1 - kit.distance(item, targetItem) / far
        : 0;
      cell.style.setProperty("--nearness", nearness.toFixed(3));
      grid.appendChild(cell);
    });
    interactiveDrawn = set.id;
  }

  fillMargins(grid, set, box);

  // Applied on every render, not just at build, because the host can change the
  // logo while the field is already on screen. Within a set the geometry never
  // changes with it -- only the picture at the client slot -- so this cannot
  // affect where anybody walks.
  set.items.forEach((item) => {
    if (item.kind !== "logo") return;
    const img = grid.querySelector(`.cell[data-id="${item.id}"] img`);
    if (!img) return;
    const src = kit.logoSrc(item, clientLogo);
    if (img.getAttribute("src") === src) return;
    // A client logo that fails to load would leave a blank plate, and a blank
    // plate is still the thing the whole room is about to converge on. Falling
    // back to the default mark keeps the finish intact -- wrong picture beats
    // no picture.
    img.onerror = () => {
      if (img.getAttribute("src") !== kit.DEFAULT_LOGO) img.setAttribute("src", kit.DEFAULT_LOGO);
    };
    img.setAttribute("src", src);
  });

  const revealed = !!state.interactive?.revealed;

  // No caption on the audience screen. The instructions are spoken live, which
  // is both better theatre and the only way the field can have the whole
  // screen. The wording still lives in the set and is shown on the host panel,
  // so there is exactly one place it is written down.
  //
  // The element is kept in the DOM rather than deleted: the round is still
  // written into it so anything inspecting the page (or a future debug view)
  // can see where the routine is, and so the host and audience cannot drift
  // apart about which round is live.
  say.textContent = "";
  say.dataset.round = String(state.interactive?.round ?? -1);

  const targetId = targetItem?.id;

  runVanish(grid, revealed, targetId);
}

/* THE VANISH.
 *
 * Driven from JS with one timer per cell rather than from CSS transition
 * delays. The CSS version read better but did not survive contact with this
 * page: renderInteractive re-runs on every state broadcast, roughly once a
 * second, and something in that churn kept resetting the transitions so the
 * field never actually faded. Explicit timers and inline styles cannot be
 * out-cascaded or restarted by a re-render, and the staging is exactly what
 * the numbers here say it is.
 *
 * Order is by distance from the survivor: whatever sits furthest away goes
 * first and the field closes inward, so it reads as the room narrowing to one
 * thing rather than as a screen being cleared.
 */
let vanishTimers = [];
let vanishRunning = false;

function clearVanish(grid) {
  vanishTimers.forEach(clearTimeout);
  vanishTimers = [];
  vanishRunning = false;
  grid.querySelectorAll(".cell").forEach((cell) => {
    cell.style.opacity = "";
    cell.style.transform = "";
    cell.classList.remove("target");
  });
}

function runVanish(grid, revealed, targetId) {
  if (!revealed) {
    if (vanishRunning) clearVanish(grid);
    return;
  }
  if (vanishRunning) return;      // a re-broadcast, not a fresh reveal
  vanishRunning = true;

  const all = [...grid.querySelectorAll(".cell")];
  const target = all.find((c) => c.dataset.id === targetId);
  const others = all.filter((c) => c !== target);

  // Ordered by RANK, not by raw distance. Ranking matters: area grows with
  // radius, so most items sit at a middling distance from the survivor and
  // pacing by distance alone sends a hundred of them out in one clump. Sorting
  // and spreading evenly across the window makes the field retreat at a steady
  // rate, which is what actually looks deliberate.
  const near = (c) => parseFloat(c.style.getPropertyValue("--nearness")) || 0;
  others.sort((a, b) => near(a) - near(b));      // furthest away first

  const SPREAD = 2200;            // how long the field takes to close in
  const HOLD = 350;               // beat between the last item going and the finish

  others.forEach((cell, i) => {
    const tilt = cell.style.getPropertyValue("--tilt") || "0deg";
    const at = (i / Math.max(1, others.length - 1)) * SPREAD;
    vanishTimers.push(setTimeout(() => {
      cell.style.opacity = "0";
      cell.style.transform = `translate(-50%, -50%) rotate(${tilt}) scale(.55)`;
    }, at));
  });

  if (target) {
    vanishTimers.push(setTimeout(() => {
      target.classList.add("target");
      const scale = target.classList.contains("logoCell") ? 4.6 : 3;
      target.style.transform = `translate(-50%, -50%) scale(${scale})`;
    }, SPREAD + HOLD));
  }
}

function showRevealAs(type) {
  const isImage = type === "image";
  revealImg.classList.toggle("hidden", !isImage);
  revealFrame.classList.toggle("hidden", isImage);
  // No manual "Open Reveal" button. The reveal page/image should fill the screen.
  try { frameFallback?.classList.add("hidden"); } catch {}
}

function setRevealContent(state) {
  const type = state.revealType || "page";
  const url = (state.revealUrl || "").trim();
  if (!url) return;

  // Guard: avoid reloading the same content (prevents jitter on audience devices)
  if (currentRevealUrl === url && currentRevealType === type) return;

  currentRevealUrl = url;
  currentRevealType = type;

  showRevealAs(type);

  if (type === "image") {
    if (revealImg.src !== url) revealImg.src = url;
  } else {
    revealFrame.style.marginTop = "0px";
    revealFrame.style.height = "calc(100vh - 85px)";
    revealFrame.style.width = "100vw";
    revealFrame.style.border = "0";
    if (revealFrame.src !== url) revealFrame.src = url;
  }
}

async function showClientTextCard(text, durationMs, state = {}) {
  if (!text) return;
  if (!views.client) return;

  showOnly("client");
  views.client.classList.add("fadeCine");
  views.client.classList.add("show");

  if (clientCard) {
    applyClientTextStyle(state);
    clientCard.textContent = String(text || "").replace(/\\n/g, "\n");
    clientCard.classList.remove("hidden");
  }
  if (clientImg) clientImg.classList.add("hidden");
  if (clientMsg) clientMsg.classList.add("hidden");

  const FADE_MS = 520;
  const holdMs = Math.max(0, durationMs - FADE_MS * 2);
  await wait(FADE_MS + holdMs);

  views.client.classList.remove("show");
  await wait(FADE_MS + 40);
}

// v123: reads state.photoStep (shared across Messages/Karaoke/Cinematic) --
// see showUniversalPhotoStepIfEnabled below for the entry point that decides
// whether/when to call this.
async function showClientPhotoStep(state, durationMs) {
  const cfg = state.photoStep || {};
  const msg = (cfg.message || "").trim();

  if (!views.client) return false;

  showOnly("client");
  views.client.classList.add("fadeCine");
  views.client.classList.add("show");

  if (clientCard) clientCard.classList.add("hidden");
  if (clientMsg) {
    clientMsg.textContent = msg || "";
    clientMsg.classList.toggle("hidden", !msg);
  }

  // The step runs for durationMs (12s in Shine's show), so a generous wait
  // costs nothing and a cold CDN can take more than a few seconds.
  const MAX_WAIT_MS = 9000;

  // Try each candidate in turn. One stale URL must not cost the whole reveal.
  const candidates = [];
  const explicit = (state?.clientImageUrl || cfg.clientImageUrl || cfg.imageUrl || cfg.photoUrl || "").trim();
  if (explicit && explicit !== "/client.png") candidates.push(explicit);
  getClientPhotoCandidates(state || {}).forEach((u) => {
    if (!candidates.includes(u)) candidates.push(u);
  });
  if (!candidates.length) candidates.push("/client.jpg");

  function tryLoad(u) {
    const bust = u.includes("?") ? `${u}&v=${Date.now()}` : `${u}?v=${Date.now()}`;
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = async () => {
        try { if (img.decode) await img.decode(); } catch {}
        resolve(bust);
      };
      img.onerror = () => resolve("");
      img.src = bust;
    });
  }

  const deadline = Date.now() + MAX_WAIT_MS;
  let url = "";
  for (const candidate of candidates) {
    const left = deadline - Date.now();
    if (left <= 0) break;
    const got = await Promise.race([
      tryLoad(candidate),
      new Promise((resolve) => setTimeout(() => resolve(""), left)),
    ]);
    if (got) { url = got; break; }
  }
  const ok = Boolean(url);
  const loadPromise = Promise.resolve(ok);

  if (clientImg) {
    if (ok) {
      clientImg.src = url;
      clientImg.classList.remove("hidden");
    } else {
      // Hidden for now, but NOT given up on. Losing the race used to mean the
      // photo never appeared even though it arrived a moment later, which is
      // the difference between a slow reveal and no reveal at all.
      clientImg.classList.add("hidden");
      loadPromise.then((late) => {
        if (!late) return;
        if (!views.client.classList.contains("show")) return;
        clientImg.src = url;
        clientImg.classList.remove("hidden");
      });
    }
  }

  const FADE_MS = 520;
  const holdMs = Math.max(0, durationMs - FADE_MS * 2);
  await wait(FADE_MS + holdMs);

  views.client.classList.remove("show");
  await wait(FADE_MS + 40);

  return ok;
}

// v123: single entry point for the shared client photo + thank-you step,
// used before the review screen regardless of which of the three
// post-reveal options (Messages/Karaoke/Cinematic) just finished. Excludes
// corporate mode, same as the old Messages-only version did.
async function showUniversalPhotoStepIfEnabled(state) {
  if (state.corporateMode) return;
  const cfg = state.photoStep || {};
  if (cfg.enabled === false) return;
  const durationMs = Number(cfg.durationMs ?? 3000);
  if (durationMs <= 0) return;
  await showClientPhotoStep(state, durationMs);
}

// Replaces every direct startReviewFlow(state) call after Messages/
// Cinematic finish -- runs the shared photo step first if enabled, then the
// real review screen. Karaoke's ending (goToGoogleReviewAfterKaraoke) calls
// showUniversalPhotoStepIfEnabled directly instead, since it doesn't always
// go through startReviewFlow at all (see that function's own comment).
async function proceedToReview(state) {
  await showUniversalPhotoStepIfEnabled(state);
  startReviewFlow(state);
}

// Auto-timer path: any number of text cards (state.clientSplash.cards, was a
// fixed card1..card5 through v84), duration applies to EACH. Only used when
// clientSplash.manualAdvance is false -- see runManualSplash()/
// driveManualSplash() below for the host-paced path. No longer includes the
// photo step (v123 -- that's now shared across all three post-reveal
// options, handled by the caller via showUniversalPhotoStepIfEnabled/
// proceedToReview, not embedded in here).
async function showClientSplashIfPresent(state, token) {
  // Corporate mode skips the personal message cards entirely and goes
  // straight to whatever's next (the shared photoStep also excludes
  // corporate mode -- see showUniversalPhotoStepIfEnabled -- so this ends
  // up going straight to the review screen, same as before).
  if (state.corporateMode) return false;

  const cfg = state.clientSplash || {};
  const enabled = cfg.enabled !== false;
  const durationMs = Number(cfg.durationMs ?? 0);

  if (!enabled || durationMs <= 0) return false;

  const cards = (Array.isArray(cfg.cards) ? cfg.cards : []).map((c) => (c || "").trim()).filter(Boolean);
  for (const card of cards) {
    await showClientTextCard(card, durationMs, state);
    if (token && !isCurrentRun(token)) return false;
  }
  return true;
}

// ── Manual (host-paced) advance ─────────────────────────────────────────────
// Renders exactly one step (a text card, or "done") based on
// state.clientSplash.currentCardIndex, and does nothing else -- no internal
// timer. Re-entrant/idempotent: calling it again with an unchanged index is a
// no-op, and calling it with a new index while a transition is still fading
// queues to the latest requested index rather than overlapping animations
// (so rapid next/prev clicks from the host can't race each other visually).
// No longer includes a photo step (v123 -- see showClientSplashIfPresent's
// comment above; caller handles that separately via proceedToReview).
let manualSplashLastRendered = -1;
let manualSplashDesiredIndex = null;
let manualSplashBusy = false;
let manualSplashLatestState = null;
let manualSplashShowing = false;
let manualSplashToken = null;
let manualSplashDoneCb = null;

function resetManualSplashTracking() {
  manualSplashLastRendered = -1;
  manualSplashDesiredIndex = null;
  manualSplashShowing = false;
}

// token is the same runToken-style value the caller uses elsewhere (isCurrentRun)
// so a phase change mid-transition (e.g. host hits Reset while a card is fading)
// can't let this stale async loop fire onDone()/startReviewFlow at the wrong time.
function runManualSplash(state, token, onDone) {
  const cfg = state.clientSplash || {};
  if (state.corporateMode) { onDone(); return; }
  if (cfg.enabled === false) { onDone(); return; }

  const cards = (Array.isArray(cfg.cards) ? cfg.cards : []).map((c) => (c || "").trim()).filter(Boolean);
  const maxIdx = cards.length; // cards.length itself is the terminal ("done") index
  const idx = Math.max(0, Math.min(Number(cfg.currentCardIndex || 0), maxIdx));

  manualSplashLatestState = state;
  manualSplashDesiredIndex = idx;
  manualSplashToken = token;
  manualSplashDoneCb = onDone;
  if (!manualSplashBusy) driveManualSplash();
}

async function driveManualSplash() {
  manualSplashBusy = true;
  while (manualSplashDesiredIndex !== null && manualSplashDesiredIndex !== manualSplashLastRendered) {
    const idx = manualSplashDesiredIndex;
    const token = manualSplashToken;
    const state = manualSplashLatestState;
    const cfg = state.clientSplash || {};
    const cards = (Array.isArray(cfg.cards) ? cfg.cards : []).map((c) => (c || "").trim()).filter(Boolean);
    manualSplashLastRendered = idx;

    if (idx >= cards.length) {
      // Past the last card -- fade out and hand off to whatever's next
      // (shared photo step, then review -- see proceedToReview).
      if (manualSplashShowing) {
        views.client.classList.remove("show");
        await wait(520 + 40);
        manualSplashShowing = false;
      }
      manualSplashBusy = false;
      if (token && !isCurrentRun(token)) return;
      manualSplashDoneCb?.();
      return;
    }

    await renderManualSplashStep({ text: cards[idx], state });
    if (token && !isCurrentRun(token)) { manualSplashBusy = false; return; }
  }
  manualSplashBusy = false;
}

async function renderManualSplashStep({ text, state }) {
  if (!views.client) return;

  if (manualSplashShowing) {
    views.client.classList.remove("show");
    await wait(520 + 40);
  }

  showOnly("client");
  views.client.classList.add("fadeCine");

  if (clientCard) {
    applyClientTextStyle(state);
    clientCard.textContent = String(text || "").replace(/\\n/g, "\n");
    clientCard.classList.remove("hidden");
  }
  if (clientImg) clientImg.classList.add("hidden");
  if (clientMsg) clientMsg.classList.add("hidden");

  views.client.classList.add("show");
  manualSplashShowing = true;
}

// ── School Show (third post-show option, alongside Messages/Karaoke) ──────
// Same auto/manual split as clientSplash above, but each slide is a
// heading + body (body may contain **bold** spans) instead of one flat
// string, and hold duration is computed per-slide from word count rather
// than a single fixed durationMs, since slide length varies far more here
// than clientSplash's short one-liners.
const SCHOOL_SHOW_FADE_MS = 700; // must match the CSS transition duration in audience.html
const SCHOOL_SHOW_HOLD_BASE_MS = 2200;
const SCHOOL_SHOW_HOLD_PER_WORD_MS = 320;

function schoolShowWordCount(s) {
  return String(s || "").replace(/\*\*/g, "").split(/\s+/).filter(Boolean).length;
}
function schoolShowHoldMs(slide) {
  const words = schoolShowWordCount(slide.heading) + schoolShowWordCount(slide.body);
  return SCHOOL_SHOW_HOLD_BASE_MS + words * SCHOOL_SHOW_HOLD_PER_WORD_MS;
}
function schoolShowRenderBold(text) {
  return String(text || "").replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
}
function applySchoolShowMode(state) {
  const mode = state.schoolShow?.mode === "phone" ? "phone" : "projector";
  document.body.classList.toggle("schoolShow-phone", mode === "phone");
}
function validSchoolShowSlides(cfg) {
  return Array.isArray(cfg?.slides) ? cfg.slides.filter((s) => s && (s.heading || s.body)) : [];
}

async function renderSchoolShowSlide(slide, holdMs) {
  if (!views.schoolShow) return;
  showOnly("schoolShow");
  if (schoolShowHeadingEl) schoolShowHeadingEl.textContent = slide.heading || "";
  if (schoolShowBodyEl) schoolShowBodyEl.innerHTML = schoolShowRenderBold(slide.body);
  requestAnimationFrame(() => {
    schoolShowHeadingEl?.classList.add("show");
    schoolShowBodyEl?.classList.add("show");
  });
  await wait(SCHOOL_SHOW_FADE_MS + holdMs);
  schoolShowHeadingEl?.classList.remove("show");
  schoolShowBodyEl?.classList.remove("show");
  await wait(SCHOOL_SHOW_FADE_MS + 40);
}

// Auto-timer path: each phone independently advances through its own copy
// of the slide data on a local timer -- same "no server-driven per-step
// sync" approach clientSplash's auto path already uses (see
// showClientSplashIfPresent above).
async function showSchoolShowIfPresent(state, token) {
  const cfg = state.schoolShow || {};
  if (cfg.enabled === false) return false;
  const slides = validSchoolShowSlides(cfg);
  if (!slides.length) return false;

  applySchoolShowMode(state);
  for (const slide of slides) {
    await renderSchoolShowSlide(slide, schoolShowHoldMs(slide));
    if (token && !isCurrentRun(token)) return false;
  }
  return true;
}

// ── Manual (host-paced) advance ── mirrors runManualSplash/driveManualSplash
// above exactly (see clientSplash's version for the reentrancy rationale).
let manualSchoolShowLastRendered = -1;
let manualSchoolShowDesiredIndex = null;
let manualSchoolShowBusy = false;
let manualSchoolShowLatestState = null;
let manualSchoolShowShowing = false;
let manualSchoolShowToken = null;
let manualSchoolShowDoneCb = null;

function resetManualSchoolShowTracking() {
  manualSchoolShowLastRendered = -1;
  manualSchoolShowDesiredIndex = null;
  manualSchoolShowShowing = false;
}

function runManualSchoolShow(state, token, onDone) {
  const cfg = state.schoolShow || {};
  if (cfg.enabled === false) { onDone(); return; }
  const slides = validSchoolShowSlides(cfg);
  if (!slides.length) { onDone(); return; }
  const maxIdx = slides.length - 1;
  const idx = Math.max(0, Math.min(Number(cfg.currentCardIndex || 0), maxIdx));

  applySchoolShowMode(state);
  manualSchoolShowLatestState = state;
  manualSchoolShowDesiredIndex = idx;
  manualSchoolShowToken = token;
  manualSchoolShowDoneCb = onDone;
  if (!manualSchoolShowBusy) driveManualSchoolShow();
}

async function driveManualSchoolShow() {
  manualSchoolShowBusy = true;
  while (manualSchoolShowDesiredIndex !== null && manualSchoolShowDesiredIndex !== manualSchoolShowLastRendered) {
    const idx = manualSchoolShowDesiredIndex;
    const token = manualSchoolShowToken;
    const state = manualSchoolShowLatestState;
    const cfg = state.schoolShow || {};
    const slides = validSchoolShowSlides(cfg);
    manualSchoolShowLastRendered = idx;

    if (!slides.length || idx > slides.length - 1) {
      if (manualSchoolShowShowing) {
        schoolShowHeadingEl?.classList.remove("show");
        schoolShowBodyEl?.classList.remove("show");
        await wait(SCHOOL_SHOW_FADE_MS + 40);
        manualSchoolShowShowing = false;
      }
      manualSchoolShowBusy = false;
      if (token && !isCurrentRun(token)) return;
      manualSchoolShowDoneCb?.();
      return;
    }

    if (manualSchoolShowShowing) {
      schoolShowHeadingEl?.classList.remove("show");
      schoolShowBodyEl?.classList.remove("show");
      await wait(SCHOOL_SHOW_FADE_MS + 40);
    }
    if (token && !isCurrentRun(token)) { manualSchoolShowBusy = false; return; }

    showOnly("schoolShow");
    if (schoolShowHeadingEl) schoolShowHeadingEl.textContent = slides[idx].heading || "";
    if (schoolShowBodyEl) schoolShowBodyEl.innerHTML = schoolShowRenderBold(slides[idx].body);
    requestAnimationFrame(() => {
      schoolShowHeadingEl?.classList.add("show");
      schoolShowBodyEl?.classList.add("show");
    });
    manualSchoolShowShowing = true;
  }
  manualSchoolShowBusy = false;
}

async function runRevealSequence(state, token) {
  const url = (state.revealUrl || "").trim();
  if (!url) return;

  stopBeats();
  clearFx();

  if (state.skipAnimation) {
    if (token && !isCurrentRun(token)) return;
    setRevealContent(state);
    showOnly("reveal");
    return;
  }

  const chosenLogo = state.logoUrl?.trim() ? state.logoUrl.trim() : DEFAULT_LOGO_PATH;
  logoImg.src = chosenLogo;

  const logoMs = Number(state.timings?.logoMs ?? 4000);
  const animationMs = Number(state.timings?.animationMs ?? 12000);

  showOnly("logo");
  await wait(logoMs);
  if (token && !isCurrentRun(token)) return;

  showOnly("anim");
  spawnFancyFx(animationMs);
  await wait(animationMs);
  if (token && !isCurrentRun(token)) return;
  clearFx();

  setRevealContent(state);
  showOnly("reveal");

  // Do not auto-change server phase here. Keeping the room in reveal_sequence until the host clicks Review or Reset prevents other audience devices from cancelling mid-animation.
}


function cleanLyricText(raw) {
  let t = String(raw || "");
  // Some generators/export paths save lyrics with HTML spans/br tags. Remove those safely.
  t = t.replace(/<\s*br\s*\/?>/gi, "\n");
  t = t.replace(/<[^>]*>/g, "");
  t = t.replace(/&nbsp;/gi, " ");
  t = t.replace(/&amp;/gi, "&");
  t = t.replace(/&lt;/gi, "<");
  t = t.replace(/&gt;/gi, ">");
  t = t.replace(/&quot;/gi, '"');
  t = t.replace(/&#39;/g, "'");
  t = t.replace(/\s+\n/g, "\n").replace(/\n\s+/g, "\n").replace(/[ \t]{2,}/g, " ");
  return t.trim();
}

// Like cleanLyricText, but leaves <mm:ss.xx> word-timing tags (Enhanced LRC)
// alone so parseLrcText can read them before they'd otherwise be stripped as
// if they were stray HTML.
function cleanLyricTextKeepWordTags(raw) {
  let t = String(raw || "");
  t = t.replace(/<\s*br\s*\/?>/gi, "\n");
  t = t.replace(/<(?!\d{1,2}:\d{2})[^>]*>/g, "");
  t = t.replace(/&nbsp;/gi, " ");
  t = t.replace(/&amp;/gi, "&");
  t = t.replace(/&lt;/gi, "<");
  t = t.replace(/&gt;/gi, ">");
  t = t.replace(/&quot;/gi, '"');
  t = t.replace(/&#39;/g, "'");
  t = t.replace(/\s+\n/g, "\n").replace(/\n\s+/g, "\n").replace(/[ \t]{2,}/g, " ");
  return t.trim();
}

function parseLrcText(text) {
  const out = [];
  const lines = String(text || "").replace(/<\s*br\s*\/?>/gi, "\n").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = cleanLyricTextKeepWordTags(rawLine);
    const tags = [...line.matchAll(/\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
    if (!tags.length) continue;
    const rest = line.replace(/\[[^\]]+\]/g, "");

    // Enhanced LRC: inline <mm:ss.xx> tags marking when each word starts,
    // e.g. [00:12.00]<00:12.00>Welcome <00:12.30>home. Falls back to plain
    // line-level timing (below) when a line has no word tags at all.
    const wordMatches = [...rest.matchAll(/<(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?>([^<]*)/g)];
    let words = null;
    if (wordMatches.length) {
      words = wordMatches
        .map((m) => {
          const w = m[4].replace(/\n+/g, " ").trim();
          if (!w) return null;
          const min = Number(m[1] || 0);
          const sec = Number(m[2] || 0);
          const frac = String(m[3] || "0").padEnd(3, "0").slice(0, 3);
          return { time: min * 60 + sec + Number(frac) / 1000, text: w };
        })
        .filter(Boolean);
      if (!words.length) words = null;
    }

    const lyric = rest.replace(/<[^>]*>/g, "").replace(/\n+/g, " ").trim();
    if (!lyric && !words) continue;

    for (const tag of tags) {
      const min = Number(tag[1] || 0);
      const sec = Number(tag[2] || 0);
      const frac = String(tag[3] || "0").padEnd(3, "0").slice(0, 3);
      out.push({
        time: min * 60 + sec + Number(frac) / 1000,
        text: lyric || words.map((w) => w.text).join(" "),
        words,
      });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

function renderKaraokeLine() {
  if (!karaokeLines.length) return;
  const t = Number(karaokeMusic.currentTime || 0);
  let idx = 0;
  for (let i = 0; i < karaokeLines.length; i++) {
    if (karaokeLines[i].time <= t + 0.08) idx = i;
    else break;
  }
  // A "♪" line (a music break, from the mini's timing) is never shown as the line before or after.
  const sung = (i) => (i >= 0 && i < karaokeLines.length && karaokeLines[i].text.trim() !== "♪" ? karaokeLines[i].text : "");
  karaokePrev.textContent = sung(idx - 1) || sung(idx - 2);
  karaokeNext.textContent = sung(idx + 1) || sung(idx + 2);

  const cur = karaokeLines[idx];
  if (cur && cur.words && cur.words.length) {
    // Enhanced LRC: progressively highlight each word as its timestamp passes.
    karaokeCurrent.innerHTML = cur.words
      .map((w) => `<span class="${t + 0.08 >= w.time ? "wordSung" : "wordUpcoming"}">${escapeHtml(w.text)}</span>`)
      .join(" ");
  } else {
    karaokeCurrent.textContent = cur?.text || "";
  }
}


async function preloadKaraokeSilently(state) {
  const k = state.karaoke || {};
  const audioUrl = (k.audioUrl || "").trim();
  const lrcUrl = (k.lrcUrl || "").trim();
  if (!audioUrl || !lrcUrl) return;

  lastKaraokeState = state;
  const key = `${audioUrl}|${lrcUrl}`;
  if (lastKaraokeKey === key && karaokeLines && karaokeLines.length) return;

  lastKaraokeKey = key;
  karaokeLines = [];
  karaokeReady = false;
  karaokeUserStarted = false;

  try {
    const r = await fetch(lrcUrl, { cache: "no-store" });
    if (r.ok) karaokeLines = parseLrcText(await r.text());
  } catch {}

  try {
    karaokeMusic.pause();
    karaokeMusic.preload = "auto";
    karaokeMusic.src = audioUrl;
    karaokeMusic.load();
  } catch {}
}


function stopKaraoke(clearScreen = true) {
  if (karaokeTimer) clearInterval(karaokeTimer);
  karaokeTimer = null;
  try { karaokeMusic.pause(); karaokeMusic.currentTime = 0; } catch {}
  lastKaraokePhase = "idle";
  if (clearScreen) {
    karaokeUserStarted = false;
    karaokeReady = false;
    if (karaokeStatus) karaokeStatus.textContent = "";
    if (btnKaraokeStart) btnKaraokeStart.classList.remove("hidden");
  }
}

async function prepareKaraoke(state, shouldAutoStart = false) {
  const k = state.karaoke || {};
  lastKaraokeState = state;
  lastKaraokePhase = shouldAutoStart ? "start" : "prepare";
  const audioUrl = (k.audioUrl || "").trim();
  const lrcUrl = (k.lrcUrl || "").trim();
  const bgUrl = (k.bgUrl || k.backgroundUrl || k.imageUrl || state.karaokeBgUrl || state.clientImageUrl || state.clientImage || "").trim();
  const title = (k.title || "").trim();
  const key = `${audioUrl}|${lrcUrl}`;

  stopBeats();
  clearFx();
  stopRedirectStuff();
  try { revealMusic.pause(); } catch {}
  try { reviewMusic.pause(); } catch {}
  showOnly("karaoke");

  if (karaokeBg) {
    const bgValue = bgUrl ? `url("${bgUrl.replace(/"/g, '%22')}")` : "radial-gradient(circle at top,#233,#050505 70%)";
    karaokeBg.style.backgroundImage = bgValue;
    karaokeBg.style.backgroundSize = "cover";
    karaokeBg.style.backgroundPosition = "center center";
    karaokeBg.style.backgroundRepeat = "no-repeat";
    // Opacity is intentionally left to the #karaokeBg CSS rule (v109), not
    // set here -- an inline style here would silently override that fix.
    if (bgUrl) {
      try { const img = new Image(); img.src = bgUrl; } catch {}
    }
  }
  const karaokeScreenEl = document.getElementById("karaokeScreen") || document.getElementById("karaoke");
  if (karaokeScreenEl && bgUrl) {
    karaokeScreenEl.style.backgroundImage = `linear-gradient(rgba(0,0,0,.58), rgba(0,0,0,.78)), url("${bgUrl.replace(/"/g, '%22')}")`;
    karaokeScreenEl.style.backgroundSize = "cover";
    karaokeScreenEl.style.backgroundPosition = "center center";
    karaokeScreenEl.style.backgroundRepeat = "no-repeat";
  }
  if (karaokeTitleEl) {
    karaokeTitleEl.textContent = title;
    karaokeTitleEl.classList.toggle("hidden", !title);
  }

  if (!audioUrl || !lrcUrl) {
    karaokeCurrent.textContent = "Karaoke URLs missing";
    karaokeStatus.textContent = "Enter MP3 URL and .LRC URL on the host page.";
    btnKaraokeStart.classList.add("hidden");
    return;
  }

  if (lastKaraokeKey !== key) {
    lastKaraokeKey = key;
    karaokeLines = [];
    karaokeReady = false;
    karaokeUserStarted = false;
    karaokeCurrent.textContent = "Preparing karaoke…";
    karaokePrev.textContent = "";
    karaokeNext.textContent = "";
    karaokeStatus.textContent = "Loading lyrics and preloading MP3…";
    try {
      const r = await fetch(lrcUrl, { cache: "no-store" });
      if (!r.ok) throw new Error(`Lyrics HTTP ${r.status}`);
      karaokeLines = parseLrcText(await r.text());
      if (!karaokeLines.length) throw new Error("No timestamped lyrics found");
    } catch (err) {
      karaokeCurrent.textContent = "Lyrics could not load";
      karaokeStatus.textContent = "Check that the .LRC file URL is public and contains timestamps like [00:03.10].";
      btnKaraokeStart.classList.add("hidden");
      return;
    }
    try {
      karaokeMusic.pause();
      karaokeMusic.preload = "auto";
      karaokeMusic.src = audioUrl;
      karaokeMusic.load();
    } catch {}
  } else {
    try { karaokeMusic.load(); } catch {}
  }

  karaokePrev.textContent = "";
  karaokeNext.textContent = karaokeLines[0]?.text || "";

  if (shouldAutoStart) {
    // Try to start automatically. If the audience already tapped Enable Sound
    // on the heart screen, most phones will allow this. If iPhone blocks it,
    // startKaraokePlayback() will show the fallback tap button.
    await startKaraokePlayback();
    return;
  }

  // Only show the faint "Ready" confirmation once BOTH the song has loaded
  // AND this phone's audio is actually unlocked -- Shine can then ask the
  // room "does everyone see Ready at the bottom?" as a manual roll-call
  // before starting. Shown at the bottom of the screen, well away from the
  // lyric display, so it can't be mistaken for part of a lyric.
  karaokeCurrent.textContent = "";
  if (karaokeReadyMsg) karaokeReadyMsg.textContent = karaokeReady ? "Ready" : "";
  karaokeStatus.textContent = karaokeReady
    ? "Waiting for Shine to start…"
    : "Tap once now to unlock sound. Then wait for Shine to start.";
  btnKaraokeStart.textContent = karaokeReady ? "Ready" : "Enable Sound & Ready";
  btnKaraokeStart.classList.toggle("hidden", karaokeReady);
}

async function unlockKaraokeForLater() {
  const state = lastKaraokeState;
  if (!state) return;
  if (btnKaraokeStart) btnKaraokeStart.classList.add("hidden");
  if (karaokeStatus) karaokeStatus.textContent = "Unlocking sound…";

  try {
    // iPhone Safari needs a user gesture. We start the same audio element briefly,
    // pause it, and keep it ready so the host's Start Karaoke can begin cleanly.
    try { karaokeMusic.pause(); } catch {}
    syncKaraokeToHostClock();
    await karaokeMusic.play();
    try { karaokeMusic.pause(); karaokeMusic.currentTime = 0; } catch {}
    audioUnlocked = true;
    karaokeUserStarted = true;
    karaokeReady = true;
    hideAudioEnableButton();
    if (karaokeReadyMsg) karaokeReadyMsg.textContent = "Ready";
    if (karaokeStatus) karaokeStatus.textContent = "Waiting for Shine to start…";
  } catch (err) {
    if (btnKaraokeStart) btnKaraokeStart.classList.remove("hidden");
    const detail = err && (err.name || err.message) ? ` (${err.name || err.message})` : "";
    if (karaokeStatus) karaokeStatus.textContent = `Could not unlock audio${detail}. Tap again, or check the MP3 URL.`;
  }
}


function getReviewUrlFromState(state = {}) {
  const k = state.karaoke || {};
  return (
    state.googleReviewUrl ||
    state.reviewUrl ||
    state.reviewLink ||
    state.googleUrl ||
    state.googleReview ||
    k.googleReviewUrl ||
    k.reviewUrl ||
    ""
  );
}

function goToGoogleReviewAfterKaraoke() {
  // Remember which run this is. A Reset bumps runToken, and without this the
  // timer below still fires and navigates to the review page from the idle
  // screen -- which looks like the audience page wandering off on its own
  // several seconds after Reset put it back on the heart.
  const myRun = runToken;
  const state = lastKaraokeState || currentState || {};
  if (karaokeTimer) clearInterval(karaokeTimer);
  karaokeTimer = null;

  try { karaokeMusic.pause(); } catch {}

  if (btnKaraokeStart) btnKaraokeStart.classList.add("hidden");
  if (karaokePrev) karaokePrev.textContent = "";
  if (karaokeCurrent) karaokeCurrent.textContent = "Thank you!";
  if (karaokeNext) karaokeNext.textContent = "Please tap below to leave a quick review.";
  if (karaokeStatus) karaokeStatus.textContent = "Redirecting in a few seconds…";

  const reviewUrl = getReviewUrlFromState(state);

  setTimeout(() => {
    // The show may have moved on while this was waiting.
    if (!isCurrentRun(myRun)) return;
    if (reviewUrl) {
      window.location.href = reviewUrl;
      return;
    }

    // Fallback: if your app has a built-in review screen function, use it only when no URL exists.
    try {
      if (typeof startReviewFlow === "function") startReviewFlow(state);
      else if (typeof renderReview === "function") renderReview(state);
    } catch {}
  }, 3500);
}



// Every candidate, in order, rather than only the winner.
//
// The chain used to return the FIRST non-empty URL and that was that. A stale
// karaoke end-photo left over from a previous show therefore beat the client
// photo that had just been set, and when that stale file no longer existed the
// step showed nothing at all -- the message appeared over an empty screen and
// the actual photo was never even attempted. Returning the list lets the
// loader fall through to the next one.
function getClientPhotoCandidates(state = {}) {
  const k = state.karaoke || {};
  return [
    state.karaokeEndPhotoUrl,
    k.endPhotoUrl,
    state.clientImageUrl,
    state.clientImage,
    state.clientPhotoUrl,
    state.revealImageUrl,
    state.revealUrl,
    state.imageUrl,
    state.finalImageUrl,
    state.finalImage,
    state.photoUrl,
    k.bgUrl,
    k.backgroundUrl,
    k.imageUrl,
    k.photoUrl,
  ].map((u) => (typeof u === "string" ? u.trim() : ""))
   .filter(Boolean)
   .filter((u) => u !== "/client.png");
}

function getClientPhotoUrlFromState(state = {}) {
  const k = state.karaoke || {};
  return (
    state.karaokeEndPhotoUrl ||
    k.endPhotoUrl ||
    state.clientImageUrl ||
    state.clientImage ||
    state.clientPhotoUrl ||
    state.revealImageUrl ||
    state.revealUrl ||
    state.imageUrl ||
    state.finalImageUrl ||
    state.finalImage ||
    state.photoUrl ||
    k.bgUrl ||
    k.backgroundUrl ||
    k.imageUrl ||
    k.photoUrl ||
    ""
  );
}

function getClientPhotoDurationMsFromState(state = {}) {
  const candidates = [
    state.clientSplash?.durationMs,
    state.clientImageDurationMs,
    state.clientPhotoDurationMs,
    state.finalImageDurationMs,
    state.photoDurationMs,
    state.clientImageSeconds,
    state.clientPhotoSeconds,
    state.finalImageSeconds,
    state.photoSeconds,
    state.clientImageDuration,
    state.clientPhotoDuration,
    state.finalImageDuration,
    state.photoDuration
  ];

  for (const v of candidates) {
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n <= 0) continue;
    // If value is small, treat as seconds. If large, treat as milliseconds.
    return n < 100 ? n * 1000 : n;
  }

  // Fallback if your original field is not exposed under a known name.
  return 5000;
}

// v123: uses the shared photoStep (message/enabled/corporateMode -- see
// showUniversalPhotoStepIfEnabled) same as Messages/Cinematic now do, but
// keeps its own richer end-photo URL fallback chain layered on top
// (karaokeEndPhotoUrl etc. -- a genuinely-used, deliberately-different
// closing photo for some shows, e.g. Jacquie's karaoke ending) rather than
// only the plain clientImageUrl the shared step uses by default.
async function showKaraokeEndPhotoThenReview() {
  // Same reason as goToGoogleReviewAfterKaraoke: this awaits a photo step that
  // can take several seconds, and a Reset landing in that window used to leave
  // the navigation below to fire anyway.
  const myRun = runToken;
  const state = lastKaraokeState || currentState || {};
  const reviewUrl = getReviewUrlFromState(state);

  if (karaokeTimer) clearInterval(karaokeTimer);
  karaokeTimer = null;
  try { karaokeMusic.pause(); } catch {}

  if (!state.corporateMode && state.photoStep?.enabled !== false) {
    const durationMs = Number(state.photoStep?.durationMs ?? 3000);
    const photoUrl = getClientPhotoUrlFromState(state);
    const photoState = { ...state, clientImageUrl: photoUrl || state.clientImageUrl };
    try { await showClientPhotoStep(photoState, durationMs); } catch {}
  } else {
    if (btnKaraokeStart) btnKaraokeStart.classList.add("hidden");
    if (karaokePrev) karaokePrev.textContent = "";
    if (karaokeCurrent) karaokeCurrent.textContent = "Thank you!";
    if (karaokeNext) karaokeNext.textContent = "";
    if (karaokeStatus) karaokeStatus.textContent = "Redirecting in a few seconds…";
    await wait(1200);
  }

  // Checked AFTER the awaits, which is the whole point -- the show can have
  // been reset while the photo was on screen.
  if (!isCurrentRun(myRun)) return;

  if (reviewUrl) {
    window.location.href = reviewUrl;
    return;
  }

  try {
    if (typeof startReviewFlow === "function") startReviewFlow(state);
    else if (typeof renderReview === "function") renderReview(state);
  } catch {}
}


function getKaraokeElapsedSeconds() {
  const state = lastKaraokeState || currentState || {};
  const startedAt = Number(state.karaokeStartedAt || 0);
  if (!startedAt) return 0;
  return Math.max(0, (Date.now() - startedAt) / 1000);
}

function syncKaraokeToHostClock() {
  const elapsed = getKaraokeElapsedSeconds();
  if (!Number.isFinite(elapsed) || elapsed <= 0) return 0;
  try {
    const dur = Number(karaokeMusic.duration || 0);
    const safeElapsed = dur > 0 ? Math.min(elapsed, Math.max(0, dur - 0.25)) : elapsed;
    if (Math.abs((karaokeMusic.currentTime || 0) - safeElapsed) > 0.35) {
      karaokeMusic.currentTime = safeElapsed;
    }
    return safeElapsed;
  } catch {
    return elapsed;
  }
}


async function startKaraokePlayback() {
  const state = lastKaraokeState;
  if (!state) return;
  karaokeUserStarted = true;
  karaokeReady = true;
  if (btnKaraokeStart) btnKaraokeStart.classList.add("hidden");
  if (karaokeStatus) karaokeStatus.textContent = "Starting…";

  try {
    try { karaokeMusic.pause(); } catch {}
    syncKaraokeToHostClock();
    await karaokeMusic.play();
    audioUnlocked = true;
    hideAudioEnableButton();
    if (karaokeStatus) karaokeStatus.textContent = "";
    if (karaokeReadyMsg) karaokeReadyMsg.textContent = "";
    renderKaraokeLine();
    if (karaokeTimer) clearInterval(karaokeTimer);
    karaokeTimer = setInterval(renderKaraokeLine, 90);
    karaokeMusic.onended = () => { showKaraokeEndPhotoThenReview(); };
  } catch (err) {
    if (btnKaraokeStart) {
      btnKaraokeStart.textContent = "No audio? Tap here";
      setTimeout(() => {
        btnKaraokeStart.classList.remove("hidden");
      }, 2200);
    }
    const detail = err && (err.name || err.message) ? ` (${err.name || err.message})` : "";
    if (karaokeStatus) karaokeStatus.textContent = `iPhone blocked autoplay${detail}. Tap once to start, or check that the MP3 URL opens directly in Safari and is public.`;
  }
}

btnKaraokeStart?.addEventListener("click", () => {
  // Do not let audience restart karaoke from the beginning.
  // If it is already playing, hide the button and keep the phone in sync.
  if (lastKaraokePhase !== "prepare" && karaokeMusic && !karaokeMusic.paused) {
    syncKaraokeToHostClock();
    btnKaraokeStart.classList.add("hidden");
    return;
  }

  if (lastKaraokePhase === "prepare") unlockKaraokeForLater();
  else startKaraokePlayback();
}, true);

// Highlights any "5 star"/"5-star"/"five stars" style mention in the
// thank-you message in gold, so the default review-ask reads with real
// emphasis on the ask ("...a <gold>5 star</gold> review!"). Works on
// whatever text the host actually typed, not just the exact default wording,
// so it stays useful if they rephrase it. Escapes the rest of the text first
// since this renders via innerHTML (host-authored content only, not visitor
// input, so this is about correct rendering, not an XSS boundary).
function escapeHtml(s) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function highlightStarRating(text) {
  return escapeHtml(text).replace(/(\d+[\s-]?stars?)/gi, '<span style="color:#ffd76a">$1</span>');
}

function startReviewFlow(state) {
  stopRedirectStuff();
  stopBeats();
  clearFx();

  const url = (state.reviewUrl || "").trim();
  if (!url) return;

  // Configurable thank-you title + review-request line (used mainly in corporate
  // mode). Both fall back to today's behavior when blank.
  const title = (state.reviewMode?.thankTitle || "").trim();
  const message = (state.reviewMode?.thankMessage || "").trim();
  if (reviewTitleEl) reviewTitleEl.textContent = title || "Thank you!";
  if (reviewMsgEl) {
    reviewMsgEl.innerHTML = highlightStarRating(message);
    reviewMsgEl.classList.toggle("hidden", !message);
  }

  btnReview.onclick = () => (window.location.href = url);

  showOnly("review");

  const auto = !!state.reviewMode?.autoRedirect;
  const delayMs = Number(state.reviewMode?.autoRedirectDelayMs ?? 3000);

  if (!auto) return;

  let remaining = Math.ceil(delayMs / 1000);
  countdownEl.textContent = `Redirecting in ${remaining}s…`;

  countdownInterval = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(countdownInterval);
      countdownInterval = null;
      countdownEl.textContent = "Redirecting…";
    } else {
      countdownEl.textContent = `Redirecting in ${remaining}s…`;
    }
  }, 1000);

  redirectTimer = setTimeout(() => (window.location.href = url), Math.max(0, delayMs));
}

setInterval(() => {
  if (socket.connected) socket.emit("client:keepalive", { room: ROOM });
}, 20000);

socket.on("state:update", async (state) => {
  await handleStateUpdate(state);
});

// Manual "go to the Google review page right now" trigger (for when Auto
// redirect is off) -- a direct navigate, deliberately outside the phase/
// state:update system so it can't restart or interrupt whatever's currently
// on screen.
socket.on("audience:goToReview", (payload) => {
  const url = (payload?.reviewUrl || "").trim();
  if (url) window.location.href = url;
});

async function handleStateUpdate(state) {
  if (state?.room && String(state.room).toUpperCase() !== String(ROOM).toUpperCase()) return;

  const phase = state.phase || "idle";
  const seq = Number(state.seq || 0);

  // Always update media URLs/settings from latest state, but never let duplicate
  // reveal_sequence updates restart or cancel an already-running local sequence.
  updateMediaSources(state);
  pendingMusicPhase = phase;

  if (phase === "reveal_sequence" && running) {
    if (seq && seq > lastSeq) lastSeq = seq;
    try { setMusicForPhase(phase); } catch {}
    return;
  }

  // Ignore old/duplicate states after the running check above.
  if (seq && seq <= lastSeq && phase === lastPhase) return;

  // Important: after the reveal page is already showing, host setting saves or
  // fallback polling may send a newer seq while the server phase is still
  // reveal_sequence. Do NOT replay logo/animation in that case. Just keep the
  // reveal view visible and update the reveal URL only if the host changed it.
  if (phase === "reveal_sequence" && lastPhase === "reveal_sequence" && !running) {
    if (seq) lastSeq = seq;
    stopBeats();
    clearFx();
    setRevealContent(state);
    showOnly("reveal");
    try { setMusicForPhase(phase); } catch {}
    return;
  }

  if (seq) lastSeq = seq;

  const phaseChanged = phase !== lastPhase;

  // Only a real phase change cancels the current visual sequence.
  if (phaseChanged) {
    runToken++;
    running = false;
    stopRedirectStuff();
    clearFx();
  }

  lastPhase = phase;

  // Start/stop background music for the current phase. Do not await this,
  // because some mobile browsers leave play() promises pending and that can
  // freeze the visual sequence on the logo screen.
  try { setMusicForPhase(phase); } catch {}

  // The idle heartbeat should only ever play on the idle screen. Individual
  // phase branches below used to each need their own stopBeats() call (some
  // had it, some -- review, school_show, karaoke_prepare/karaoke -- didn't),
  // which meant the heartbeat kept playing underneath review/Cinematic/
  // karaoke music whenever a phase was entered directly from idle (e.g. the
  // dock's alternate-path button right after Reset Phase, skipping the
  // reveal step). Stopping it once here, generically, for any non-idle
  // phase is correct and safe -- stopBeats() is a no-op if already stopped.
  if (phase !== "idle") stopBeats();

  if (phase === "idle") {
    running = false;
    stopKaraoke();
    showOnly("idle");
    const corporateLogoShown = applyIdleVisual(state);
    if (corporateLogoShown) stopBeats();
    else maybeStartBeatsWithFallback();
    return;
  }

  if (phase === "reveal_sequence") {
    stopKaraoke();
    running = true;
    const sequenceRun = ++runToken;
    runRevealSequence(state, sequenceRun).finally(() => {
      if (isCurrentRun(sequenceRun)) running = false;
    });
    return;
  }

  if (phase === "revealed") {
    stopBeats();
    clearFx();
    stopKaraoke();
    setRevealContent(state);
    showOnly("reveal");
    return;
  }

  if (phase === "karaoke_prepare") {
    await prepareKaraoke(state, false);
    return;
  }

  if (phase === "karaoke") {
    await prepareKaraoke(state, true);
    return;
  }

  if (phase === "school_show") {
    stopKaraoke();

    if (state.schoolShow?.manualAdvance) {
      if (phaseChanged) resetManualSchoolShowTracking();
      const schoolShowRun = runToken;
      runManualSchoolShow(state, schoolShowRun, () => { proceedToReview(state); });
      return;
    }

    if (!phaseChanged) return; // avoid restarting the auto-cycle on an unrelated re-broadcast
    const schoolShowRun = ++runToken;
    showSchoolShowIfPresent(state, schoolShowRun).then(() => {
      if (!isCurrentRun(schoolShowRun)) return;
      proceedToReview(state);
    });
    return;
  }

  if (phase === "interactive") {
    stopKaraoke();
    // Silence, deliberately. This branch returns before setMusicForPhase, which
    // is what every other phase relies on to stop the previous bed -- so a room
    // that had been in reveal or review carried that music on underneath the
    // whole routine. The routine's entire design is one voice through the PA
    // rather than fifty phones a beat apart, and this was the one path where a
    // phone could still be making noise under it.
    stopAllMusic();
    if (phaseChanged) interactiveDrawn = null;  // fresh field on a fresh run
    showOnly("interactive");
    renderInteractive(state);
    return;
  }

  if (phase === "review") {
    stopKaraoke();

    if (state.clientSplash?.manualAdvance) {
      // Host-paced path: no internal timer. phaseChanged means this is a fresh
      // entry into review (host just clicked "Show Messages") -- reset local
      // tracking so index 0 actually renders even if it happens to match
      // whatever was last shown in a previous review run this session.
      // Note: runToken is already bumped for any phaseChanged by the generic
      // block earlier in this function -- just reset our own tracking here.
      if (phaseChanged) resetManualSplashTracking();
      const reviewRun = runToken;
      runManualSplash(state, reviewRun, () => { proceedToReview(state); });
      return;
    }

    if (!phaseChanged) return; // avoid restarting the auto-cycle on an unrelated re-broadcast
    const reviewRun = ++runToken;
    showClientSplashIfPresent(state, reviewRun).then(() => {
      if (!isCurrentRun(reviewRun)) return;
      proceedToReview(state);
    });
    return;
  }

  showOnly("idle");
  if (applyIdleVisual(state)) stopBeats();
  else maybeStartBeatsWithFallback();
}

socket.on("connect", async () => {
  socket.emit("client:role", { role: "audience", room: ROOM });
  showNetBanner(false);
  startPollingFallback();
  await pollStateOnce();
});

socket.on("disconnect", () => {
  running = false;
  showNetBanner(true, "Reconnecting… keep this page open");
  startPollingFallback();
});

// Start backup polling immediately, even before the socket finishes connecting.
startPollingFallback();

socket.on("karaoke:preload", (state) => { preloadKaraokeSilently(state); });
