// === ВСТАВЬТЕ ВАШИ КЛЮЧИ SUPABASE НИЖЕ ===
const SUPABASE_URL = 'https://449e5b66bee71710c53a6cc6aeba4def.supa.tatnet.cloud';
const SUPABASE_ANON_KEY = 'sb_publishable_HM9gEE6ntFGPKALPvottD5iDuJma';
// ==========================================

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let currentRoom = null;
let guesses = [];
let localSecret = { word: 'космос', assoc: ['звезда', 'планета', 'ракета', 'луна', 'небо', 'вселенная', 'галактика'] };

// Элементы DOM
const guessForm = document.getElementById('guessForm');
const wordInput = document.getElementById('wordInput');
const guessesList = document.getElementById('guessesList');
const lastGuessContainer = document.getElementById('lastGuessContainer');
const lastGuessCard = document.getElementById('lastGuessCard');
const attemptCount = document.getElementById('attemptCount');
const winBanner = document.getElementById('winBanner');
const roomCodeDisplay = document.getElementById('roomCodeDisplay');
const modeBadge = document.getElementById('modeBadge');
const copyLinkBtn = document.getElementById('copyLinkBtn');

// Проверка ссылки при загрузке (?room=ABCD)
window.addEventListener('DOMContentLoaded', () => {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) {
        enterRoom(roomParam.toUpperCase());
    }
});

// Отправка слова по Enter / кнопке
guessForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const rawWord = wordInput.value.trim().toLowerCase();
    if (!rawWord) return;
    wordInput.value = '';

    // Проверка на дубликат
    const existing = guesses.find(g => g.word === rawWord);
    if (existing) {
        renderLastGuess(existing);
        return;
    }

    if (currentRoom) {
        // Сетевой режим: проверяем слово безопасно на сервере через RPC
        const { data, error } = await supabaseClient.rpc('check_guess', {
            room_code: currentRoom,
            player_word: rawWord
        });

        if (error || data?.error) {
            alert(data?.error || 'Ошибка соединения с сервером');
            return;
        }
        addGuessResult(data.word, data.rank, data.win);
    } else {
        // Локальный режим
        let rank = 1800;
        let win = false;
        if (rawWord === localSecret.word) {
            rank = 1;
            win = true;
        } else {
            const idx = localSecret.assoc.indexOf(rawWord);
            rank = idx !== -1 ? 15 + idx * 20 : 400 + (rawWord.length * 137) % 1500;
        }
        addGuessResult(rawWord, rank, win);
    }
});

function addGuessResult(word, rank, isWin) {
    const entry = { word, rank };
    guesses.push(entry);
    guesses.sort((a, b) => a.rank - b.rank);

    attemptCount.textContent = guesses.length;
    renderLastGuess(entry);
    renderAllGuesses();

    if (isWin) {
        winBanner.classList.remove('hidden');
    }
}

function getRankClass(rank) {
    if (rank <= 300) return 'hot';
    if (rank <= 1500) return 'warm';
    return 'cold';
}

function renderLastGuess(entry) {
    lastGuessContainer.classList.remove('hidden');
    lastGuessCard.innerHTML = `
        <div class="guess-row ${getRankClass(entry.rank)}">
            <span>${entry.word}</span>
            <span>${entry.rank}</span>
        </div>
    `;
}

function renderAllGuesses() {
    guessesList.innerHTML = guesses.map(g => `
        <div class="guess-row ${getRankClass(g.rank)}">
            <span>${g.word}</span>
            <span>${g.rank}</span>
        </div>
    `).join('');
}

// Создание комнаты с загаданным словом
document.getElementById('openCustomModalBtn').onclick = () => {
    document.getElementById('customModal').classList.remove('hidden');
};

document.getElementById('cancelModalBtn').onclick = () => {
    document.getElementById('customModal').classList.add('hidden');
};

document.getElementById('createRoomBtn').onclick = async () => {
    const secret = document.getElementById('customSecretInput').value.trim().toLowerCase();
    const assocRaw = document.getElementById('customAssocInput').value;
    if (!secret) return alert('Введите секретное слово');

    const associations = assocRaw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    const roomCode = Math.random().toString(36).substring(2, 6).toUpperCase();

    const { error } = await supabaseClient
        .from('rooms')
        .insert([{ id: roomCode, secret_word: secret, associations }]);

    if (error) {
        alert('Не удалось создать комнату. Проверьте ключи Supabase.');
        return;
    }

    document.getElementById('customModal').classList.add('hidden');
    enterRoom(roomCode);
};

// Вход в комнату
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

copyLinkBtn.onclick = () => {
    navigator.clipboard.writeText(window.location.href);
    copyLinkBtn.textContent = 'Скопировано!';
    setTimeout(() => copyLinkBtn.textContent = 'Скопировать ссылку', 2000);
};
