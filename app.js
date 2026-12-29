// =========================================================================
// КОНФИГУРАЦИЯ
// =========================================================================
const SUPABASE_URL = "https://449e5b66bee71710c53a6cc6aeba4def.supa.tatnet.cloud";
const SUPABASE_ANON_KEY = "sb_publishable_HM9gEE6ntFGPKALPvottD5iDuJma";
const cleanSupabaseUrl = SUPABASE_URL.replace(/\/$/, "");

// =========================================================================
// НИК ИГРОКА
// =========================================================================
let playerName = localStorage.getItem("ctx_player") || "";

function setPlayerName(name) {
  playerName = name;
  localStorage.setItem("ctx_player", name);
  document.getElementById("playerNameDisplay").textContent = name;
}

function promptNameIfNeeded() {
  if (playerName) {
    setPlayerName(playerName);
    return;
  }
  const modal = document.getElementById("nameModal");
  const input = document.getElementById("nameInput");
  modal.classList.add("open");
  input.focus();

  const save = () => {
    const val = input.value.trim();
    if (val.length < 2) {
      input.classList.remove("fx-red");
      void input.offsetWidth;
      input.classList.add("fx-red");
      return;
    }
    setPlayerName(val);
    modal.classList.remove("open");
  };

  document.getElementById("saveNameBtn").onclick = save;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
  };
}

function openNameModal() {
  const modal = document.getElementById("nameModal");
  const input = document.getElementById("nameInput");
  input.value = playerName || "";
  modal.classList.add("open");
  input.focus();

  const save = () => {
    const val = input.value.trim();
    if (val.length < 2) {
      input.classList.remove("fx-red");
      void input.offsetWidth;
      input.classList.add("fx-red");
      return;
    }
    setPlayerName(val);
    modal.classList.remove("open");
    setStatus("Ник обновлён: " + val, "success");
  };

  document.getElementById("saveNameBtn").onclick = save;
  input.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      save();
    }
  };
}

// =========================================================================
// КОМНАТА
// =========================================================================
const urlParams = new URLSearchParams(window.location.search);
let roomCode = (urlParams.get("room") || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
if (!roomCode || roomCode.length < 3) {
  roomCode = Math.random().toString(36).substring(2, 7).toUpperCase();
  window.history.replaceState({}, "", `${window.location.pathname}?room=${roomCode}`);
}
document.getElementById("roomCodeDisplay").textContent = roomCode;

// =========================================================================
// СОСТОЯНИЕ
// =========================================================================
let state = {
  guesses: [],
  solved: false,
  hintsUsed: 0
};

const normalize = (w) => w.trim().toLowerCase().replace(/ё/g, "е");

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
let lastKnownJson = "";
let isSyncing = false;

function updateBadge(text, ok) {
  const badge = document.getElementById("syncBadge");
  badge.textContent = text;
  if (ok) {
    badge.style.color = "#34d399";
    badge.style.borderColor = "rgba(52,211,153,0.4)";
    badge.style.background = "rgba(52,211,153,0.15)";
  } else {
    badge.style.color = "#f87171";
    badge.style.borderColor = "rgba(248,113,113,0.4)";
    badge.style.background = "rgba(248,113,113,0.15)";
  }
}

async function supabaseRequest(method, path, body = null, extraHeaders = {}) {
  const headers = {
    "apikey": SUPABASE_ANON_KEY,
    "Authorization": `Bearer ${SUPABASE_ANON_KEY}`,
    "Content-Type": "application/json",
    ...extraHeaders
  };
  const options = { method, headers };
  if (body !== null) options.body = JSON.stringify(body);
  const res = await fetch(`${cleanSupabaseUrl}/rest/v1/${path}`, options);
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
async function saveRoomState() {
  if (isSyncing) return;
  isSyncing = true;
  try {
    await supabaseRequest(
      "POST",
      "rooms?on_conflict=id",
      { id: roomCode, state: state, updated_at: new Date().toISOString() },
      { "Prefer": "resolution=merge-duplicates,return=minimal" }
    );
  } catch (e) {
    console.error("Ошибка сохранения:", e);
    setStatus("Ошибка связи с базой.", "error");
  } finally {
    isSyncing = false;
  }
}

async function ensureRoomExists() {
  try {
    const rows = await supabaseRequest("GET", `rooms?id=eq.${roomCode}&select=id`);
    if (rows && rows.length > 0) return;
  } catch (e) {
    console.error("GET rooms failed:", e);
  }

  try {
    await rpc("create_room", { p_room: roomCode });
  } catch (e) {
    console.error("create_room failed:", e);
    setStatus("Не удалось создать комнату.", "error");
  }
}

async function pollRoomState(initial = false) {
  if (isSyncing) return;
  try {
    const rows = await supabaseRequest("GET", `rooms?id=eq.${roomCode}&select=state`);
    if (!rows || rows.length === 0) {
      updateBadge("Supabase Онлайн", true);
      return;
    }
    updateBadge("Supabase Онлайн", true);
    const remote = rows[0].state || {};
    const prevLen = state.guesses.length;
    state = {
      guesses: Array.isArray(remote.guesses) ? remote.guesses : [],
      solved: Boolean(remote.solved),
      hintsUsed: remote.hintsUsed || 0
    };
    lastKnownJson = JSON.stringify(state);
    render(state.guesses.length > prevLen);
  } catch (e) {
    console.error("Ошибка опроса:", e);
    updateBadge("Ошибка Supabase", false);
  }
}

async function initStorage() {
  updateBadge("Подключение...", false);
  await ensureRoomExists();
  await pollRoomState(true);
  setInterval(() => pollRoomState(false), 1800);
}

// =========================================================================
// UI
// =========================================================================
function setStatus(text, type) {
  const el = document.getElementById("statusMsg");
  el.textContent = text;
  el.className = "status-msg " + (type || "");
}

async function startNewRound() {
  await ensureRoomExists();
  try {
    await rpc("new_round", { p_room: roomCode });
    setStatus("Новое случайное слово загадано! Удачи!", "");
    await pollRoomState(false);
  } catch (e) {
    console.error(e);
    setStatus("Не удалось начать новый раунд: " + (e.message || e), "error");
  }
}

async function submitWord() {
  const input = document.getElementById("wordInput");
  const raw = input.value.trim();
  if (!raw) return;

  if (!isValidRussianWord(raw)) {
    setStatus(`Слово «${raw}» не похоже на русское слово.`, "error");
    input.classList.remove("fx-red");
    void input.offsetWidth;
    input.classList.add("fx-red");
    return;
  }

  await ensureRoomExists();

  try {
    const res = await rpc("guess_word", {
      p_room: roomCode,
      p_word: raw,
      p_author: playerName
    });

    if (res.error === "duplicate") {
      setStatus(`Слово «${raw}» уже было.`, "error");
      input.value = "";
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
      input.classList.remove("fx-red");
      void input.offsetWidth;
      input.classList.add("fx-red");
      return;
    }
    if (res.error) {
      setStatus("Ошибка: " + res.error, "error");
      return;
    }

    const { rank, solved } = res;
    const cleanWord = raw.toLowerCase();

    if (rank === 1) {
      setStatus(`Поздравляем! Секретное слово угадано!`, "success");
    } else if (rank <= 300) {
      setStatus(`Очень горячо! «${cleanWord}» на ${rank}-м месте!`, "success");
    } else if (rank <= 1500) {
      setStatus(`Тепло! «${cleanWord}» уже ближе (${rank}-е место).`, "");
    } else {
      setStatus(`Далёко (${rank}-е место). Попробуйте другую тему.`, "");
    }

    input.value = "";
    await pollRoomState(false);
  } catch (e) {
    console.error("submitWord error:", e);
    setStatus("Ошибка отправки: " + (e.message || e), "error");
  }
}

async function giveHint() {
  if (state.solved) return;
  await ensureRoomExists();
  try {
    const res = await rpc("hint_word", { p_room: roomCode });
    if (res.error === "no_hints") {
      setStatus("Все близкие подсказки уже открыты!", "");
      return;
    }
    if (res.error) {
      setStatus("Ошибка подсказки: " + res.error, "error");
      return;
    }
    setStatus(`Подсказка добавлена: «${res.word}» (#${res.rank})`, "success");
    await pollRoomState(false);
  } catch (e) {
    console.error(e);
    setStatus("Ошибка подсказки: " + (e.message || e), "error");
  }
}

function createRowElement(item, isLatest, animate) {
  const row = document.createElement("div");
  row.className = "word-row" + (isLatest ? " latest" : "");

  let color = "var(--red)";
  let label = "Далеко";
  let pillBg = "rgba(248, 113, 113, 0.18)";
  let widthPct = Math.max(4, 100 - Math.min(96, (item.rank / 5000) * 100));

  if (item.rank === 1) {
    color = "var(--green)";
    label = "Угадано!";
    pillBg = "rgba(52, 211, 153, 0.25)";
    widthPct = 100;
  } else if (item.rank <= 300) {
    color = "var(--green)";
    label = item.rank <= 50 ? "Обжигает" : "Горячо";
    pillBg = "rgba(52, 211, 153, 0.18)";
    widthPct = Math.max(55, 100 - (item.rank / 300) * 45);
  } else if (item.rank <= 1500) {
    color = "var(--yellow)";
    label = "Тепло";
    pillBg = "rgba(251, 191, 36, 0.18)";
    widthPct = Math.max(22, 55 - ((item.rank - 300) / 1200) * 33);
  }

  if (animate && isLatest) {
    if (item.rank <= 300) row.classList.add("fx-green");
    else if (item.rank > 1500) row.classList.add("fx-red");
    else row.classList.add("fx-submit");
  }

  row.innerHTML = `<div class="progress-fill" style="width:${widthPct}%; background:${color};"></div>
    <div class="word-left">
      <span class="word-text">${item.word}</span>
      <span class="author-tag">${item.author}</span>
    </div>
    <div class="word-right">
      <span class="zone-pill" style="background:${pillBg}; color:${color};">${label}</span>
      <span class="rank-num" style="color:${color};">${item.rank}</span>
    </div>`;
  return row;
}

function render(animateLatest) {
  document.getElementById("attemptCount").textContent = state.guesses.length;

  const winBanner = document.getElementById("winBanner");
  if (state.solved) {
    winBanner.classList.add("show");
    const winner = state.guesses.find(g => g.rank === 1);
    document.getElementById("winDetails").textContent =
      `Слово разгадано за ${state.guesses.length} попыток${winner ? " — " + winner.word.toUpperCase() : ""}!`;
    if (animateLatest) launchConfetti();
  } else {
    winBanner.classList.remove("show");
  }

  const latestContainer = document.getElementById("latestContainer");
  const latestSlot = document.getElementById("latestWordSlot");
  const listLabel = document.getElementById("listLabel");
  const listEl = document.getElementById("wordsList");

  latestSlot.innerHTML = "";
  listEl.innerHTML = "";

  if (state.guesses.length === 0) {
    latestContainer.style.display = "none";
    listLabel.style.display = "none";
    return;
  }

  const byTime = [...state.guesses].sort((a, b) => b.ts - a.ts);
  latestContainer.style.display = "block";
  latestSlot.appendChild(createRowElement(byTime[0], true, animateLatest));

  const sorted = [...state.guesses].sort((a, b) => a.rank - b.rank);
  listLabel.style.display = "block";
  sorted.forEach(item => listEl.appendChild(createRowElement(item, false, false)));
}

function launchConfetti() {
  const canvas = document.getElementById("confettiCanvas");
  const ctx = canvas.getContext("2d");
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colors = ["#34d399", "#7dd3fc", "#fbbf24", "#f43f5e", "#a855f7", "#fcd34d"];
  const pieces = Array.from({ length: 90 }, () => ({
    x: Math.random() * canvas.width,
    y: -20 - Math.random() * 200,
    r: 4 + Math.random() * 6,
    c: colors[Math.floor(Math.random() * colors.length)],
    vx: -2 + Math.random() * 4,
    vy: 3 + Math.random() * 5
  }));

  let frames = 0;
  function tick() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    pieces.forEach(p => {
      p.x += p.vx;
      p.y += p.vy;
      ctx.fillStyle = p.c;
      ctx.fillRect(p.x, p.y, p.r, p.r * 1.4);
    });
    if (++frames < 140) requestAnimationFrame(tick);
    else ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  tick();
}

// =========================================================================
// МОДАЛКА СВОЕГО СЛОВА
// =========================================================================
const customModal = document.getElementById("customModal");
document.getElementById("openCustomBtn").addEventListener("click", () => {
  customModal.classList.add("open");
});
document.getElementById("cancelCustomBtn").addEventListener("click", () => {
  customModal.classList.remove("open");
});
document.getElementById("saveCustomBtn").addEventListener("click", async () => {
  const secretRaw = document.getElementById("customSecretInput").value.trim().toLowerCase();
  const closeRaw = document.getElementById("customCloseInput").value;
  if (!secretRaw || secretRaw.length < 2) {
    alert("Введите секретное слово!");
    return;
  }
  const closeWords = closeRaw
    .split(",")
    .map(s => s.trim().toLowerCase())
    .filter(s => s.length >= 2 && normalize(s) !== normalize(secretRaw));

  await ensureRoomExists();
  try {
    await rpc("set_custom", {
      p_room: roomCode,
      p_secret: secretRaw,
      p_close: closeWords
    });
    document.getElementById("customSecretInput").value = "";
    document.getElementById("customCloseInput").value = "";
    customModal.classList.remove("open");
    setStatus("Ваше слово загадано! Отправьте ссылку коллегам.", "success");
    await pollRoomState(false);
  } catch (e) {
    console.error(e);
    setStatus("Ошибка сохранения своего слова: " + (e.message || e), "error");
  }
});

// =========================================================================
// СОБЫТИЯ
// =========================================================================
document.getElementById("submitBtn").addEventListener("click", submitWord);
document.getElementById("wordInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    submitWord();
  }
});
document.getElementById("newGameBtn").addEventListener("click", startNewRound);
document.getElementById("winNextBtn").addEventListener("click", startNewRound);
document.getElementById("hintBtn").addEventListener("click", giveHint);
document.getElementById("changeNameBtn").addEventListener("click", openNameModal);
document.getElementById("copyLinkBtn").addEventListener("click", () => {
  navigator.clipboard.writeText(window.location.href);
  setStatus("Ссылка скопирована!", "success");
});
document.getElementById("joinBtn").addEventListener("click", () => {
  const code = document.getElementById("joinCodeInput").value.trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code) window.location.search = `?room=${code}`;
});

// =========================================================================
// СТАРТ
// =========================================================================
// =========================================================================
// ПРАВИЛА
// =========================================================================
const rulesModal = document.getElementById("rulesModal");
document.getElementById("rulesBtn").addEventListener("click", () => {
  rulesModal.classList.add("open");
});
document.getElementById("closeRulesBtn").addEventListener("click", () => {
  rulesModal.classList.remove("open");
});
rulesModal.addEventListener("click", (e) => {
  if (e.target === rulesModal) rulesModal.classList.remove("open");
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && rulesModal.classList.contains("open")) {
    rulesModal.classList.remove("open");
  }
});

promptNameIfNeeded();
initStorage();
