// =========================================================================
// КОНФИГУРАЦИЯ
// =========================================================================
const SUPABASE_URL = "https://449e5b66bee71710c53a6cc6aeba4def.supa.tatnet.cloud";
const SUPABASE_ANON_KEY = "sb_publishable_HM9gEE6ntFGPKALPvottD5iDuJma";
const cleanSupabaseUrl = SUPABASE_URL.replace(/\/$/, "");

const POLL_INTERVAL_MS = 1800;
const REQUEST_TIMEOUT_MS = 9000;

const $ = (id) => document.getElementById(id);

function storageGet(key) {
  try { return localStorage.getItem(key) || ""; } catch { return ""; }
}
function storageSet(key, value) {
  try { localStorage.setItem(key, value); } catch { /* localStorage недоступен */ }
}

// =========================================================================
// НИК ИГРОКА
// =========================================================================
let playerName = storageGet("ctx_player").trim();
const NAME_RE = /^[а-яёa-z0-9 _-]{2,20}$/i;
let nameModalRequired = false;

function sanitizeName(raw) {
  return String(raw || "").trim().replace(/\s+/g, " ");
}

function validateName(name) {
  if (name.length < 2) return "Ник должен содержать минимум 2 символа.";
  if (name.length > 20) return "Ник должен быть не длиннее 20 символов.";
  if (!NAME_RE.test(name)) return "Можно использовать буквы, цифры, пробел, дефис и подчёркивание.";
  return "";
}

function setPlayerName(name) {
  playerName = name;
  storageSet("ctx_player", name);
  $("playerNameDisplay").textContent = name;
}

function setFieldError(el, message) {
  if (!el) return;
  el.textContent = message || "";
  el.hidden = !message;
}

function shake(el) {
  el.classList.remove("fx-red");
  void el.offsetWidth;
  el.classList.add("fx-red");
}

// =========================================================================
// МОДАЛКИ (фокус-ловушка, Escape, возврат фокуса)
// =========================================================================
const FOCUSABLE = 'button:not([disabled]), [href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';
const modalReturnFocus = new WeakMap();
const nameModal = $("nameModal");
const customModal = $("customModal");
const rulesModal = $("rulesModal");

function openModal(modal) {
  if (modal.classList.contains("open")) return;
  modalReturnFocus.set(modal, document.activeElement);
  modal.classList.add("open");
  document.body.classList.add("modal-open");
  const target = modal.querySelector("[data-autofocus]") || modal.querySelector(FOCUSABLE);
  if (target) {
    requestAnimationFrame(() => {
      target.focus();
      if (typeof target.select === "function" && target.value) target.select();
    });
  }
}

function closeModal(modal) {
  if (!modal.classList.contains("open")) return;
  modal.classList.remove("open");
  if (!document.querySelector(".modal-backdrop.open")) document.body.classList.remove("modal-open");
  const prev = modalReturnFocus.get(modal);
  if (prev && typeof prev.focus === "function" && document.contains(prev)) prev.focus();
}

function topOpenModal() {
  const open = [...document.querySelectorAll(".modal-backdrop.open")];
  return open[open.length - 1] || null;
}

document.addEventListener("keydown", (e) => {
  const modal = topOpenModal();
  if (!modal) return;

  if (e.key === "Escape") {
    if (modal === nameModal && nameModalRequired) return;
    closeModal(modal);
    return;
  }

  if (e.key === "Tab") {
    const items = [...modal.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (!modal.contains(document.activeElement)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }
});

function bindBackdropClose(modal, canClose) {
  modal.addEventListener("click", (e) => {
    if (e.target === modal && canClose()) closeModal(modal);
  });
}
bindBackdropClose(rulesModal, () => true);
bindBackdropClose(customModal, () => true);
bindBackdropClose(nameModal, () => !nameModalRequired);

function openNameFlow(required) {
  nameModalRequired = required;
  const input = $("nameInput");
  input.value = playerName || "";
  input.classList.remove("fx-red");
  setFieldError($("nameError"), "");
  openModal(nameModal);
  requestAnimationFrame(() => input.focus());
}

function saveName() {
  const input = $("nameInput");
  const val = sanitizeName(input.value);
  const problem = validateName(val);
  if (problem) {
    setFieldError($("nameError"), problem);
    shake(input);
    input.focus();
    return;
  }
  const wasRequired = nameModalRequired;
  nameModalRequired = false;
  setPlayerName(val);
  closeModal(nameModal);
  if (!wasRequired) setStatus("Ник обновлён: " + val, "success");
  render(false);
  if (wasRequired) $("wordInput").focus();
}

function promptNameIfNeeded() {
  if (playerName && !validateName(playerName)) {
    playerName = "";
    storageSet("ctx_player", "");
  }
  if (playerName) {
    setPlayerName(playerName);
    return;
  }
  openNameFlow(true);
}

// =========================================================================
// КОМНАТА
// =========================================================================
const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateRoomCode(length = 6) {
  const bytes = new Uint8Array(length);
  if (window.crypto && typeof window.crypto.getRandomValues === "function") {
    window.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  let out = "";
  for (let i = 0; i < length; i++) out += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  return out;
}

const urlParams = new URLSearchParams(window.location.search);
let roomCode = (urlParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
if (roomCode.length < 3) {
  roomCode = generateRoomCode();
  const url = new URL(window.location.href);
  url.searchParams.set("room", roomCode);
  window.history.replaceState({}, "", url);
}
$("roomCodeDisplay").textContent = roomCode;

// =========================================================================
// СОСТОЯНИЕ
// =========================================================================
let state = {
  guesses: [],
  solved: false,
  hintsUsed: 0
};

let submitting = false;
let hintBusy = false;
let roundBusy = false;
let customBusy = false;

const normalize = (w) => String(w || "").trim().toLowerCase().replace(/ё/g, "е");

function isValidRussianWord(raw) {
  const w = raw.trim().toLowerCase().replace(/\s+/g, " ");
  // 1–3 слова через пробел, только русские буквы и дефис
  if (!/^[а-яё-]+( [а-яё-]+){0,2}$/.test(w)) return false;
  // без дефисов по краям и двойных дефисов
  if (/(^|\s)-|-(?=\s|$)|--/.test(w)) return false;

  // проверяем каждое слово отдельно
  const parts = w.split(" ");
  for (const p of parts) {
    if (p.length < 2) return false;
    const vowels = (p.match(/[аеёиоуыэюя]/g) || []).length;
    // короткие слова (тв, днк, мвд) — пропускаем без проверки гласных
    const isShortAbbr = p.length <= 3;
    if (!isShortAbbr) {
      if (vowels === 0) return false;
      if (p.length >= 4 && vowels / p.length < 0.12) return false;
      if (/[аеёиоуыэюя]{4,}/.test(p)) return false;
      if (/(.)\1\1/.test(p)) return false;
      if (/^[йъыь]/.test(p)) return false;
    }
    if (/[бвгджзклмнпрстфхцчшщ]{5,}/.test(p)) return false;
  }
  return true;
}

// =========================================================================
// SUPABASE REST
// =========================================================================
async function supabaseRequest(method, path, body = null, extraHeaders = {}) {
  const headers = {
    "apikey": SUPABASE_ANON_KEY,
    "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
    ...extraHeaders
  };
  const options = { method, headers };
  if (body !== null) options.body = JSON.stringify(body);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  options.signal = controller.signal;

  let res;
  try {
    res = await fetch(`${cleanSupabaseUrl}/rest/v1/${path}`, options);
  } catch (e) {
    if (e && e.name === "AbortError") throw new Error("Сервер не отвечает (таймаут)");
    throw e;
  } finally {
    clearTimeout(timer);
  }

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`HTTP ${res.status}: ${errText}`);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

async function rpc(name, args) {
  return supabaseRequest("POST", `rpc/${name}`, args);
}

// =========================================================================
// СОХРАНЕНИЕ / ОПРОС КОМНАТЫ
// =========================================================================
let roomPromise = null;
let roomReady = false;

function ensureRoomExists() {
  if (roomReady) return Promise.resolve();
  if (!roomPromise) {
    roomPromise = (async () => {
      const res = (await rpc("create_room", { p_room: roomCode })) || {};
      if (res.error) throw new Error("create_room: " + res.error);
      roomReady = true;
    })().catch((e) => {
      roomPromise = null;
      throw e;
    });
  }
  return roomPromise;
}

let lastStateJson = "";
let hasLoadedState = false;
let pollSeq = 0;
let appliedSeq = 0;

function updateBadge(text, status) {
  const badge = $("syncBadge");
  badge.textContent = text;
  badge.className = "badge-mode " + (status || "pending");
}

function applyRemoteState(remote, allowAnimation) {
  const next = {
    guesses: Array.isArray(remote.guesses) ? remote.guesses : [],
    solved: Boolean(remote.solved),
    hintsUsed: Number(remote.hintsUsed) || 0
  };
  const json = JSON.stringify(next);
  if (json === lastStateJson) return;

  const prevLen = state.guesses.length;
  state = next;
  lastStateJson = json;
  const grew = state.guesses.length > prevLen;
  render(allowAnimation && grew);
}

async function pollRoomState() {
  const seq = ++pollSeq;
  try {
    const res = (await rpc("get_room_state", { p_room: roomCode })) || {};
    if (seq < appliedSeq) return; // пришёл устаревший ответ
    appliedSeq = seq;

    if (res.error) {
      updateBadge(res.error === "room_not_found" ? "Комната не найдена" : "Ошибка сервера", "error");
      return;
    }
    updateBadge("Онлайн", "ok");

    const firstLoad = !hasLoadedState;
    hasLoadedState = true;
    applyRemoteState(res, !firstLoad);
  } catch (e) {
    if (seq < appliedSeq) return;
    console.error("Ошибка опроса:", e);
    updateBadge("Нет связи", "error");
  }
}

async function initStorage() {
  updateBadge("Подключение…", "pending");
  try {
    await ensureRoomExists();
    await pollRoomState();
  } catch (e) {
    console.error("initStorage:", e);
    updateBadge("Нет связи", "error");
    setStatus("Не удалось подключиться к серверу. Проверьте интернет — игра продолжит попытки подключения.", "error");
  }

  setInterval(async () => {
    if (document.hidden) return;
    if (!roomReady) {
      try {
        await ensureRoomExists();
      } catch {
        updateBadge("Нет связи", "error");
        return;
      }
    }
    pollRoomState();
  }, POLL_INTERVAL_MS);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && roomReady) pollRoomState();
  });
}

// =========================================================================
// UI
// =========================================================================
function setStatus(text, type) {
  const el = $("statusMsg");
  el.textContent = text;
  el.className = "status-msg " + (type || "");
}

function syncButtons() {
  $("submitBtn").disabled = submitting;
  $("hintBtn").disabled = hintBusy || submitting || state.solved;
  $("newGameBtn").disabled = roundBusy;
  $("winNextBtn").disabled = roundBusy;
  $("saveCustomBtn").disabled = customBusy;
}

function plural(n, forms) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return forms[0];
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return forms[1];
  return forms[2];
}

function createRowElement(item, { latest = false, animate = false } = {}) {
  const rank = Number(item.rank) || 0;
  let color = "var(--red)";
  let label = "Далеко";
  let pillBg = "rgba(248, 113, 113, 0.18)";
  let widthPct = Math.max(4, 100 - Math.min(96, (rank / 5000) * 100));

  if (rank === 1) {
    color = "var(--green)";
    label = "Угадано!";
    pillBg = "rgba(52, 211, 153, 0.25)";
    widthPct = 100;
  } else if (rank <= 300) {
    color = "var(--green)";
    label = rank <= 50 ? "Обжигает" : "Горячо";
    pillBg = "rgba(52, 211, 153, 0.18)";
    widthPct = Math.max(55, 100 - (rank / 300) * 45);
  } else if (rank <= 1500) {
    color = "var(--yellow)";
    label = "Тепло";
    pillBg = "rgba(251, 191, 36, 0.18)";
    widthPct = Math.max(22, 55 - ((rank - 300) / 1200) * 33);
  }

  const author = String(item.author ?? "");
  const isOwn = author !== "" && normalize(author) === normalize(playerName);

  const row = document.createElement("div");
  row.className = "word-row" + (latest ? " latest" : "") + (isOwn ? " own" : "");
  if (animate && latest) {
    if (rank <= 300) row.classList.add("fx-green");
    else if (rank > 1500) row.classList.add("fx-red");
    else row.classList.add("fx-submit");
  }

  const fill = document.createElement("div");
  fill.className = "progress-fill";
  fill.style.width = widthPct + "%";
  fill.style.background = color;

  const left = document.createElement("div");
  left.className = "word-left";

  const wordText = document.createElement("span");
  wordText.className = "word-text";
  wordText.textContent = String(item.word ?? "");

  const authorTag = document.createElement("span");
  authorTag.className = "author-tag";
  authorTag.textContent = (author || "—") + (isOwn ? " · вы" : "");
  authorTag.title = isOwn ? "Ваша попытка" : "Автор попытки";

  left.append(wordText, authorTag);

  const right = document.createElement("div");
  right.className = "word-right";

  const pill = document.createElement("span");
  pill.className = "zone-pill";
  pill.style.background = pillBg;
  pill.style.color = color;
  pill.textContent = label;

  const rankNum = document.createElement("span");
  rankNum.className = "rank-num";
  rankNum.style.color = color;
  rankNum.textContent = String(item.rank ?? rank);

  right.append(pill, rankNum);
  row.append(fill, left, right);
  return row;
}

function render(animateLatest = false) {
  const guesses = state.guesses;
  $("attemptCount").textContent = String(guesses.length);
  $("hintsUsedDisplay").textContent = String(state.hintsUsed || 0);

  const winBanner = $("winBanner");
  if (state.solved) {
    winBanner.classList.add("show");
    const winner = guesses.find((g) => Number(g.rank) === 1);
    const tries = plural(guesses.length, ["попытку", "попытки", "попыток"]);
    $("winDetails").textContent =
      `Слово разгадано за ${guesses.length} ${tries}${winner ? " — " + String(winner.word).toUpperCase() : ""}!`;
    if (animateLatest) launchConfetti();
  } else {
    winBanner.classList.remove("show");
  }

  const latestContainer = $("latestContainer");
  const latestSlot = $("latestWordSlot");
  const listLabel = $("listLabel");
  const listEl = $("wordsList");

  latestSlot.replaceChildren();
  listEl.replaceChildren();
  syncButtons();

  if (guesses.length === 0) {
    latestContainer.hidden = true;
    listLabel.hidden = true;
    return;
  }

  const byTime = [...guesses].sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0));
  latestContainer.hidden = false;
  latestSlot.appendChild(createRowElement(byTime[0], { latest: true, animate: animateLatest }));

  const sorted = [...guesses].sort((a, b) => (Number(a.rank) || 0) - (Number(b.rank) || 0));
  listLabel.hidden = false;
  const fragment = document.createDocumentFragment();
  sorted.forEach((item) => fragment.appendChild(createRowElement(item)));
  listEl.appendChild(fragment);
}

let confettiRaf = 0;

function launchConfetti() {
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const canvas = $("confettiCanvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  canvas.style.width = w + "px";
  canvas.style.height = h + "px";
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const colors = ["#34d399", "#7dd3fc", "#fbbf24", "#f43f5e", "#a855f7", "#fcd34d"];
  const pieces = Array.from({ length: 90 }, () => ({
    x: Math.random() * w,
    y: -20 - Math.random() * 200,
    r: 4 + Math.random() * 6,
    c: colors[Math.floor(Math.random() * colors.length)],
    vx: -2 + Math.random() * 4,
    vy: 3 + Math.random() * 5,
    a: Math.random() * Math.PI,
    va: -0.15 + Math.random() * 0.3
  }));

  cancelAnimationFrame(confettiRaf);
  let frames = 0;
  function tick() {
    ctx.clearRect(0, 0, w, h);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.a += p.va;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.a);
      ctx.fillStyle = p.c;
      ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 1.4);
      ctx.restore();
    }
    if (++frames < 140) confettiRaf = requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, w, h);
  }
  tick();
}

// =========================================================================
// ДЕЙСТВИЯ
// =========================================================================
async function submitWord() {
  if (submitting) return;
  const input = $("wordInput");
  const raw = input.value.trim();
  if (!raw) {
    input.focus();
    return;
  }

  if (!isValidRussianWord(raw)) {
    setStatus(`Слово «${raw}» не похоже на русское слово.`, "error");
    shake(input);
    input.focus();
    return;
  }

  submitting = true;
  syncButtons();
  try {
    await ensureRoomExists();
    const res = (await rpc("guess_word", {
      p_room: roomCode,
      p_word: raw,
      p_author: playerName || "Игрок"
    })) || {};

    if (res.error === "duplicate") {
      setStatus(`Слово «${raw}» уже было.`, "error");
      input.value = "";
      input.focus();
      return;
    }
    if (res.error === "invalid_word") {
      const reasons = {
        verb: "Глаголы не принимаются — только существительные.",
        verb_past: "Похоже на глагол прошедшего времени. Нужно существительное.",
        plural: "Множественное число не принимается — вводите в единственном.",
        not_in_dictionary: "Такого слова нет в словаре (или это не существительное)."
      };
      setStatus(reasons[res.reason] || "Слово не подходит.", "error");
      shake(input);
      input.focus();
      return;
    }
    if (res.error) {
      const otherErrors = {
        already_solved: "Слово уже угадано — нажмите «Новое слово» или загадайте своё.",
        too_many_guesses: "Слишком много попыток в этом раунде — начните новый раунд.",
        room_not_found: "Комната не найдена. Обновите страницу.",
        topic_not_found: "Тема не найдена — нажмите «Новое слово»."
      };
      setStatus(otherErrors[res.error] || "Ошибка: " + res.error, "error");
      return;
    }

    const rank = Number(res.rank);
    if (!Number.isFinite(rank)) throw new Error("Некорректный ответ сервера");
    const cleanWord = raw.toLowerCase();

    if (rank === 1) {
      setStatus("Поздравляем! Секретное слово угадано!", "success");
    } else if (rank <= 300) {
      setStatus(`Очень горячо! «${cleanWord}» на ${rank}-м месте!`, "success");
    } else if (rank <= 1500) {
      setStatus(`Тепло! «${cleanWord}» уже ближе (${rank}-е место).`, "");
    } else {
      setStatus(`Далеко (${rank}-е место). Попробуйте другую тему.`, "");
    }

    input.value = "";
    input.focus();
    await pollRoomState();
  } catch (e) {
    console.error("submitWord error:", e);
    setStatus("Не удалось отправить слово. Проверьте соединение и попробуйте ещё раз.", "error");
  } finally {
    submitting = false;
    syncButtons();
  }
}

async function giveHint() {
  if (state.solved || hintBusy) return;
  hintBusy = true;
  syncButtons();
  try {
    await ensureRoomExists();
    const res = (await rpc("hint_word", { p_room: roomCode })) || {};
    if (res.error === "no_hints") {
      setStatus("Все близкие подсказки уже открыты!", "");
      return;
    }
    if (res.error === "already_solved") {
      setStatus("Слово уже угадано — начните новый раунд или загадайте своё.", "");
      return;
    }
    if (res.error) {
      setStatus("Не удалось получить подсказку: " + res.error, "error");
      return;
    }
    setStatus(`Подсказка добавлена: «${res.word}» (#${res.rank})`, "success");
    await pollRoomState();
  } catch (e) {
    console.error("giveHint error:", e);
    setStatus("Не удалось получить подсказку. Проверьте соединение и попробуйте ещё раз.", "error");
  } finally {
    hintBusy = false;
    syncButtons();
  }
}

async function startNewRound(skipConfirm = false) {
  if (roundBusy) return;
  if (!skipConfirm && state.guesses.length > 0 && !state.solved) {
    const ok = window.confirm("Начать новый раунд? Текущее слово и все попытки сбросятся для всех игроков комнаты.");
    if (!ok) return;
  }
  roundBusy = true;
  syncButtons();
  try {
    await ensureRoomExists();
    const res = (await rpc("new_round", { p_room: roomCode })) || {};
    if (res.error === "no_topics") {
      setStatus("В базе пока нет тем для игры — пополните таблицу topics.", "error");
      return;
    }
    if (res.error === "room_not_found") {
      roomReady = false;
      roomPromise = null;
      setStatus("Комната была пересоздана — нажмите «Новое слово» ещё раз.", "error");
      return;
    }
    if (res.error) {
      setStatus("Не удалось начать новый раунд: " + res.error, "error");
      return;
    }
    setStatus("Новое случайное слово загадано! Удачи!", "");
    $("wordInput").focus();
    await pollRoomState();
  } catch (e) {
    console.error("startNewRound error:", e);
    setStatus("Не удалось начать новый раунд. Попробуйте ещё раз.", "error");
  } finally {
    roundBusy = false;
    syncButtons();
  }
}

async function saveCustomWord() {
  if (customBusy) return;
  const errEl = $("customError");
  const secretInput = $("customSecretInput");
  const closeInput = $("customCloseInput");
  const secretRaw = sanitizeName(secretInput.value).toLowerCase();
  const closeRaw = closeInput.value;

  setFieldError(errEl, "");

  if (!secretRaw) {
    setFieldError(errEl, "Введите секретное слово.");
    secretInput.focus();
    return;
  }
  if (!isValidRussianWord(secretRaw)) {
    setFieldError(errEl, "Секретное слово должно быть русским существительным (можно словосочетание).");
    shake(secretInput);
    secretInput.focus();
    return;
  }

  const seen = new Set([normalize(secretRaw)]);
  const closeWords = [];
  closeRaw
    .split(/[,\n;]+/)
    .map((s) => s.trim().toLowerCase().replace(/\s+/g, " "))
    .filter(Boolean)
    .forEach((s) => {
      if (s.length < 2) return;
      const key = normalize(s);
      if (seen.has(key)) return;
      seen.add(key);
      closeWords.push(s);
    });

  if (closeWords.length < 5 || closeWords.length > 15) {
    setFieldError(errEl, `Нужно от 5 до 15 слов-ассоциаций (сейчас ${closeWords.length}).`);
    closeInput.focus();
    return;
  }

  if (state.guesses.length > 0 && !state.solved) {
    const ok = window.confirm("Загадать своё слово? Текущий раунд и попытки сбросятся для всех игроков комнаты.");
    if (!ok) return;
  }

  customBusy = true;
  syncButtons();
  try {
    await ensureRoomExists();
    const res = (await rpc("set_custom", {
      p_room: roomCode,
      p_secret: secretRaw,
      p_close: closeWords
    })) || {};
    if (res.error) {
      const customErrors = {
        invalid_secret: "Секретное слово должно быть русским существительным (2–40 символов).",
        invalid_close: "Нужно от 5 до 15 корректных русских слов-ассоциаций.",
        room_not_found: "Комната не найдена. Обновите страницу.",
        no_topics: "В базе пока нет тем для игры."
      };
      setFieldError(errEl, customErrors[res.error] || "Не удалось загадать слово: " + res.error);
      return;
    }
    secretInput.value = "";
    closeInput.value = "";
    closeModal(customModal);
    setStatus("Ваше слово загадано! Отправьте ссылку друзьям.", "success");
    await pollRoomState();
  } catch (e) {
    console.error("saveCustomWord error:", e);
    setFieldError(errEl, "Не удалось сохранить слово. Проверьте соединение и попробуйте ещё раз.");
  } finally {
    customBusy = false;
    syncButtons();
  }
}

async function copyLink() {
  const url = window.location.href;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(url);
    } else {
      const ta = document.createElement("textarea");
      ta.value = url;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      if (!ok) throw new Error("copy command failed");
    }
    setStatus("Ссылка скопирована! Отправьте её друзьям.", "success");
  } catch (e) {
    console.error("copyLink error:", e);
    setStatus("Не удалось скопировать автоматически. Скопируйте адрес из строки браузера.", "error");
  }
}

function joinRoom() {
  const input = $("joinCodeInput");
  const code = input.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code.length < 3) {
    setStatus("Введите код комнаты (минимум 3 символа).", "error");
    input.focus();
    return;
  }
  if (code === roomCode) {
    setStatus("Вы уже в этой комнате.", "");
    input.value = "";
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set("room", code);
  window.location.href = url.toString();
}

// =========================================================================
// СОБЫТИЯ
// =========================================================================
$("submitBtn").addEventListener("click", submitWord);
$("wordInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    submitWord();
  }
});
$("newGameBtn").addEventListener("click", () => startNewRound(false));
$("winNextBtn").addEventListener("click", () => startNewRound(true));
$("hintBtn").addEventListener("click", giveHint);
$("changeNameBtn").addEventListener("click", () => openNameFlow(false));
$("saveNameBtn").addEventListener("click", saveName);
$("nameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    saveName();
  }
});
$("nameInput").addEventListener("input", () => setFieldError($("nameError"), ""));
$("copyLinkBtn").addEventListener("click", copyLink);
$("joinBtn").addEventListener("click", joinRoom);
$("joinCodeInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    joinRoom();
  }
});

$("openCustomBtn").addEventListener("click", () => {
  setFieldError($("customError"), "");
  openModal(customModal);
});
$("cancelCustomBtn").addEventListener("click", () => closeModal(customModal));
$("saveCustomBtn").addEventListener("click", saveCustomWord);
$("customSecretInput").addEventListener("input", () => setFieldError($("customError"), ""));
$("customCloseInput").addEventListener("input", () => setFieldError($("customError"), ""));
$("customSecretInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    saveCustomWord();
  }
});

$("rulesBtn").addEventListener("click", () => openModal(rulesModal));
$("closeRulesBtn").addEventListener("click", () => closeModal(rulesModal));

// =========================================================================
// СТАРТ
// =========================================================================
promptNameIfNeeded();
initStorage();
