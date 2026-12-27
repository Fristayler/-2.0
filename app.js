// === НАСТРОЙКИ SUPABASE ===
const SUPABASE_URL = 'https://449e5b66bee71710c53a6cc6aeba4def.supa.tatnet.cloud';
const SUPABASE_ANON_KEY = 'sb_publishable_HM9gEE6ntFGPKALPvottD5iDuJma';

// Проверяем, что библиотека загрузилась
let supabaseClient = null;
try {
    if (window.supabase && typeof window.supabase.createClient === 'function') {
        supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    } else {
        console.warn('Supabase JS не загружен — работаем только в локальном режиме');
    }
} catch (e) {
    console.warn('Ошибка инициализации Supabase:', e);
}

// ---------- Глобальное состояние ----------
let currentRoom = null;
let guesses = [];            // [{ word, rank }]
let localSecret = createLocalSecret();

// ---------- DOM ----------
const guessForm = document.getElementById('guessForm');
const wordInput = document.getElementById('wordInput');
const guessesList = document.getElementById('guessesList');
const lastGuessContainer = document.getElementById('lastGuessContainer');
const lastGuessCard = document.getElementById('lastGuessCard');
const attemptCount = document.getElementById('attemptCount');
const winBanner = document.getElementById('winBanner');
const winWordText = document.getElementById('winWordText');
const roomCodeDisplay = document.getElementById('roomCodeDisplay');
const modeBadge = document.getElementById('modeBadge');
const copyLinkBtn = document.getElementById('copyLinkBtn');
const customModal = document.getElementById('customModal');
const customSecretInput = document.getElementById('customSecretInput');
const customAssocInput = document.getElementById('customAssocInput');

// ---------- Локальный режим ----------
function createLocalSecret() {
    const words = [
        { word: 'космос', assoc: ['звезда', 'планета', 'ракета', 'луна', 'небо', 'вселенная', 'галактика', 'спутник', 'орбита', 'астроном'] },
        { word: 'океан', assoc: ['море', 'вода', 'волна', 'пляж', 'глубина', 'рыба', 'корабль', 'берег', 'прилив', 'кит'] },
        { word: 'кот', assoc: ['кошка', 'мурлыка', 'хвост', 'лапа', 'шерсть', 'мяу', 'питомец', 'усы', 'котята', 'мурлыкать'] },
        { word: 'зима', assoc: ['снег', 'мороз', 'холод', 'лёд', 'снежинка', 'шапка', 'сугроб', 'метель', 'ёлка', 'морозить'] },
        { word: 'музыка', assoc: ['песня', 'мелодия', 'ритм', 'гитара', 'пианино', 'нота', 'аккорд', 'концерт', 'петь', 'звук'] }
    ];
    return words[Math.floor(Math.random() * words.length)];
}

function localRank(guess) {
    const g = guess.toLowerCase().trim();
    if (g === localSecret.word) return { rank: 1, win: true };

    const idx = localSecret.assoc.findIndex(a => a === g);
    if (idx !== -1) {
        return { rank: 15 + idx * 25, win: false };
    }

    // Детерминированный "ранг" для прочих слов
    let hash = 0;
    for (let i = 0; i < g.length; i++) {
        hash = ((hash << 5) - hash + g.charCodeAt(i)) | 0;
    }
    const rank = 400 + (Math.abs(hash) % 1800);
    return { rank, win: false };
}

// ---------- Вспомогательные ----------
function getRankClass(rank) {
    if (rank === 1) return 'win';
    if (rank <= 300) return 'hot';
    if (rank <= 1500) return 'warm';
    return 'cold';
}

function escapeHtml(str) {
    return String(str).replace(/[&<>"']/g, (ch) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[ch]));
}

// ---------- Инициализация при загрузке ----------
window.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
        enterRoom(roomParam.toUpperCase());
    }
});

// ---------- Отправка слова ----------
guessForm.addEventListener('submit', async (e) => {
    e.preventDefault(); // КРИТИЧНО: первая строка!

    const rawWord = wordInput.value.trim().toLowerCase();
    if (!rawWord) return;

    // Проверка на дубликат
    if (guesses.some(g => g.word === rawWord)) {
        renderLastGuess({ word: rawWord, rank: 0 }, true);
        wordInput.value = '';
        return;
    }

    wordInput.value = '';
    wordInput.disabled = true;
    const submitBtn = guessForm.querySelector('button[type="submit"]');
    if (submitBtn) submitBtn.disabled = true;

    try {
        if (currentRoom && supabaseClient) {
            const { data, error } = await supabaseClient.rpc('check_guess', {
                room_code: currentRoom,
                player_word: rawWord
            });

            if (error) {
                console.error('RPC error:', error);
                alert('Ошибка соединения с сервером: ' + (error.message || 'неизвестно'));
                return;
            }

            if (data && data.error) {
                alert(data.error);
                return;
            }

            if (data) {
                addGuessResult(data.word, data.rank, data.win);
            }
        } else {
            const { rank, win } = localRank(rawWord);
            addGuessResult(rawWord, rank, win);
        }
    } catch (err) {
        console.error(err);
        alert('Произошла ошибка: ' + err.message);
    } finally {
        wordInput.disabled = false;
        if (submitBtn) submitBtn.disabled = false;
        wordInput.focus();
    }
});

// ---------- Добавление результата ----------
function addGuessResult(word, rank, isWin) {
    const entry = { word, rank };
    guesses.push(entry);
    guesses.sort((a, b) => a.rank - b.rank);

    attemptCount.textContent = guesses.length;
    renderLastGuess(entry);
    renderAllGuesses();

    if (isWin) {
        winBanner.classList.remove('hidden');
        winWordText.textContent = `Загаданное слово: «${word}»`;
        launchConfetti();
    }
}

// ---------- Отрисовка ----------
function renderLastGuess(entry, isDuplicate = false) {
    lastGuessContainer.classList.remove('hidden');
    const cls = isDuplicate ? 'cold' : getRankClass(entry.rank);
    const label = isDuplicate
        ? 'Уже было'
        : (entry.rank === 1 ? '🎯' : entry.rank);

    lastGuessCard.innerHTML = `
        <div class="guess-row ${cls}">
            <span>${escapeHtml(entry.word)}</span>
            <span>${label}</span>
        </div>
    `;
}

function renderAllGuesses() {
    guessesList.innerHTML = guesses.map(g => {
        const cls = getRankClass(g.rank);
        const label = g.rank === 1 ? '🎯 1' : g.rank;
        return `
            <div class="guess-row ${cls}">
                <span>${escapeHtml(g.word)}</span>
                <span>${label}</span>
            </div>
        `;
    }).join('');
}

// ---------- Модальное окно: создание комнаты ----------
document.getElementById('openCustomModalBtn').onclick = () => {
    customModal.classList.remove('hidden');
    customSecretInput.focus();
};

document.getElementById('cancelModalBtn').onclick = () => {
    customModal.classList.add('hidden');
    customSecretInput.value = '';
    customAssocInput.value = '';
};

document.getElementById('createRoomBtn').onclick = async () => {
    const secret = customSecretInput.value.trim().toLowerCase();
    const assocRaw = customAssocInput.value;
    if (!secret) {
        alert('Введите секретное слово');
        return;
    }

    if (!supabaseClient) {
        alert('Сетевая игра недоступна: библиотека Supabase не загружена');
        return;
    }

    const associations = assocRaw.split(',')
        .map(s => s.trim().toLowerCase())
        .filter(Boolean);

    const roomCode = Math.random().toString(36).substring(2, 6).toUpperCase();

    const { error } = await supabaseClient
        .from('rooms')
        .insert([{ id: roomCode, secret_word: secret, associations }]);

    if (error) {
        console.error('Insert error:', error);
        alert('Не удалось создать комнату: ' + (error.message || 'неизвестно'));
        return;
    }

    customModal.classList.add('hidden');
    customSecretInput.value = '';
    customAssocInput.value = '';
    enterRoom(roomCode);
};

// ---------- Вход в комнату ----------
document.getElementById('joinRoomBtn').onclick = () => {
    const code = document.getElementById('joinCodeInput').value.trim().toUpperCase();
    if (code) enterRoom(code);
};

function enterRoom(code) {
    currentRoom = code;
    guesses = [];
    attemptCount.textContent = '0';
    guessesList.innerHTML = '';
    lastGuessContainer.classList.add('hidden');
    winBanner.classList.add('hidden');

    roomCodeDisplay.textContent = code;
    modeBadge.textContent = 'Сетевая комната';
    copyLinkBtn.classList.remove('hidden');

    const newUrl = `${window.location.pathname}?room=${code}`;
    window.history.pushState({}, '', newUrl);
}

// ---------- Копирование ссылки ----------
copyLinkBtn.onclick = async () => {
    try {
        await navigator.clipboard.writeText(window.location.href);
        copyLinkBtn.textContent = 'Скопировано!';
        setTimeout(() => copyLinkBtn.textContent = 'Скопировать ссылку', 2000);
    } catch {
        copyLinkBtn.textContent = 'Не удалось';
        setTimeout(() => copyLinkBtn.textContent = 'Скопировать ссылку', 2000);
    }
};

// ---------- Новая локальная игра ----------
document.getElementById('newLocalGameBtn').onclick = () => {
    localSecret = createLocalSecret();
    guesses = [];
    currentRoom = null;
    attemptCount.textContent = '0';
    guessesList.innerHTML = '';
    lastGuessContainer.classList.add('hidden');
    winBanner.classList.add('hidden');
    roomCodeDisplay.textContent = '----';
    modeBadge.textContent = 'Локальный режим';
    copyLinkBtn.classList.add('hidden');
    window.history.pushState({}, '', window.location.pathname);
    wordInput.focus();
};

// ---------- Сыграть ещё раз (после победы) ----------
document.getElementById('playAgainBtn').onclick = async () => {
    winBanner.classList.add('hidden');
    if (currentRoom) {
        // В сетевой комнате просто перезаходим с новой комнатой
        guesses = [];
        attemptCount.textContent = '0';
        guessesList.innerHTML = '';
        lastGuessContainer.classList.add('hidden');
    } else {
        document.getElementById('newLocalGameBtn').click();
    }
};

// ---------- Конфетти при победе ----------
function launchConfetti() {
    const canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:200;';
    document.body.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;

    const colors = ['#ffd93d', '#ff4d6d', '#5b8cff', '#4ecdc4', '#ff9f43', '#ffffff'];
    const particles = [];

    for (let i = 0; i < 150; i++) {
        particles.push({
            x: canvas.width / 2 + (Math.random() - 0.5) * 200,
            y: canvas.height / 2 + (Math.random() - 0.5) * 100,
            vx: (Math.random() - 0.5) * 14,
            vy: (Math.random() - 0.5) * 14 - 4,
            size: Math.random() * 6 + 3,
            color: colors[Math.floor(Math.random() * colors.length)],
            life: 1,
            decay: 0.012 + Math.random() * 0.01
        });
    }

    let rafId;
    function animate() {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        let alive = false;

        particles.forEach(p => {
            if (p.life <= 0) return;
            alive = true;

            p.x += p.vx;
            p.y += p.vy;
            p.vy += 0.15;
            p.vx *= 0.99;
            p.life -= p.decay;

            ctx.globalAlpha = Math.max(0, p.life);
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
            ctx.fill();
        });

        ctx.globalAlpha = 1;

        if (alive) {
            rafId = requestAnimationFrame(animate);
        }
    }

    animate();

    setTimeout(() => {
        cancelAnimationFrame(rafId);
        canvas.remove();
    }, 3500);
}
