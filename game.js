// ---- Stałe ----
const MODE_LEARNING = 'learning';
const MODE_TEST = 'test';
const DEFAULT_TEST_QUESTION_LIMIT = 10;
const STORAGE_KEY = 'multiplicationGameHistory';
const STORAGE_KEY_EQ = 'multiplicationGameEquations';
const RECENT_EQUATIONS_LIMIT = 20;

// ---- Zmienne gry ----
let score = 0;
let streak = 0;
let maxNumber = 5; // Domyślnie łatwy poziom
let firstNumber, secondNumber;

let mode = MODE_LEARNING;
let testQuestionLimit = DEFAULT_TEST_QUESTION_LIMIT;
let questionCount = 0;
let correctAnswers = 0;
let questionStartTime = null;
let totalTimeMs = 0;
let bestStreakSession = 0;
let history = [];
let recentEquations = [];
let equationStats = {}; // adaptacyjne powtórki

// ---- Elementy DOM ----
const gameSetup = document.getElementById('gameSetup');
const gamePlay = document.getElementById('gamePlay');
const easyBtn = document.getElementById('easyBtn');
const mediumBtn = document.getElementById('mediumBtn');
const hardBtn = document.getElementById('hardBtn');
const startBtn = document.getElementById('startBtn');
const endBtn = document.getElementById('endBtn');
const checkBtn = document.getElementById('checkBtn');
const firstNumberEl = document.getElementById('firstNumber');
const secondNumberEl = document.getElementById('secondNumber');
const answerInput = document.getElementById('answerInput');
const scoreValue = document.getElementById('scoreValue');
const streakValue = document.getElementById('streakValue');
const feedback = document.getElementById('feedback');

const modeRadios = document.querySelectorAll('input[name="mode"]');
const testQuestionCountInput = document.getElementById('testQuestionCount');

const lastTestSummary = document.getElementById('lastTestSummary');
const statsBox = document.getElementById('statsBox');
const historyBox = document.getElementById('historyBox');
const historyBody = document.getElementById('historyBody');

const totalTestsEl = document.getElementById('totalTests');
const bestScoreEl = document.getElementById('bestScore');
const avgScoreEl = document.getElementById('avgScore');
const easyTestsEl = document.getElementById('easyTests');
const easyAvgEl = document.getElementById('easyAvg');
const mediumTestsEl = document.getElementById('mediumTests');
const mediumAvgEl = document.getElementById('mediumAvg');
const hardTestsEl = document.getElementById('hardTests');
const hardAvgEl = document.getElementById('hardAvg');

const remainingBox = document.getElementById('remainingBox');
const remainingValue = document.getElementById('remainingValue');

const tableCheckboxes = document.querySelectorAll('.table-checkbox');
const tablesSelectAllBtn = document.getElementById('tablesSelectAll');
const tablesClearBtn = document.getElementById('tablesClear');
const tablesDefaultForLevelBtn = document.getElementById('tablesDefaultForLevel');

// ---- localStorage ----
function safeLoadHistory() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (e) {
        return [];
    }
}

function safeSaveHistory() {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(history));
    } catch (e) {
        // np. tryb prywatny – ignorujemy
    }
}

function safeLoadEquationStats() {
    try {
        const raw = localStorage.getItem(STORAGE_KEY_EQ);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return (parsed && typeof parsed === 'object') ? parsed : {};
    } catch (e) {
        return {};
    }
}

function safeSaveEquationStats() {
    try {
        localStorage.setItem(STORAGE_KEY_EQ, JSON.stringify(equationStats));
    } catch (e) {
        // ignorujemy
    }
}

// ---- Helpery ----
function difficultyText(max) {
    if (max === 5) return 'Łatwy';
    if (max === 10) return 'Średni';
    if (max === 12) return 'Trudny';
    return 'Inny';
}

function equationKey(a, b) {
    const x = Math.min(a, b);
    const y = Math.max(a, b);
    return x + 'x' + y;
}

function getSelectedTables() {
    const selected = [];
    tableCheckboxes.forEach(function (cb) {
        if (cb.checked) {
            const n = Number(cb.value);
            if (Number.isFinite(n) && n >= 1) {
                selected.push(n);
            }
        }
    });
    if (!selected.length) {
        for (let i = 1; i <= maxNumber; i++) {
            selected.push(i);
        }
    }
    return selected;
}

function selectAllTables() {
    tableCheckboxes.forEach(function (cb) {
        cb.checked = true;
    });
}

function clearTablesSelection() {
    tableCheckboxes.forEach(function (cb) {
        cb.checked = false;
    });
}

function applyDefaultTablesForCurrentLevel() {
    tableCheckboxes.forEach(function (cb) {
        const n = Number(cb.value);
        if (!Number.isFinite(n)) return;
        cb.checked = (n >= 1 && n <= maxNumber);
    });
}

// ---- Adaptacyjne statystyki równań ----
function updateEquationStatsForCurrent(isCorrect) {
    const key = equationKey(firstNumber, secondNumber);
    if (!equationStats[key]) {
        equationStats[key] = {
            correct: 0,
            wrong: 0,
            lastSeen: 0
        };
    }
    if (isCorrect) {
        equationStats[key].correct++;
    } else {
        equationStats[key].wrong++;
    }
    equationStats[key].lastSeen = Date.now();
    safeSaveEquationStats();
}

// priorytet równań - im wyższy, tym częściej pokazujemy
function computePriorityForKey(key) {
    const stats = equationStats[key];
    if (!stats) {
        // nowość – wysoki priorytet
        return 1.2 + Math.random() * 0.2;
    }
    const correct = stats.correct || 0;
    const wrong = stats.wrong || 0;
    const attempts = correct + wrong;

    let errorRate = attempts > 0 ? wrong / attempts : 0;
    let difficultyBoost = errorRate;

    let practicePenalty = 0;
    if (attempts >= 5) {
        practicePenalty = Math.min((attempts - 4) * 0.05, 0.3);
    }

    let lowAttemptsBoost = attempts < 3 ? 0.2 : 0;

    const randomNoise = Math.random() * 0.15;

    let base = 0.4 * difficultyBoost + 0.3 * lowAttemptsBoost - 0.3 * practicePenalty + 0.5;
    return base + randomNoise;
}

// ---- Statystyki / historia ----
function renderStatsAndHistory() {
    try {
        if (!history.length) {
            statsBox.classList.add('hidden');
            historyBox.classList.add('hidden');
            lastTestSummary.classList.add('hidden');
            return;
        }

        const totalTests = history.length;
        let best = -Infinity;
        let sum = 0;

        const buckets = {
            easy: {count: 0, sum: 0},
            medium: {count: 0, sum: 0},
            hard: {count: 0, sum: 0}
        };

        for (let i = 0; i < history.length; i++) {
            const h = history[i];
            const p = h.percent;
            if (p > best) best = p;
            sum += p;

            if (h.difficultyMax === 5) {
                buckets.easy.count++;
                buckets.easy.sum += p;
            } else if (h.difficultyMax === 10) {
                buckets.medium.count++;
                buckets.medium.sum += p;
            } else if (h.difficultyMax === 12) {
                buckets.hard.count++;
                buckets.hard.sum += p;
            }
        }

        const avg = sum / totalTests;

        totalTestsEl.textContent = totalTests;
        bestScoreEl.textContent = best.toFixed(0) + '%';
        avgScoreEl.textContent = avg.toFixed(1) + '%';
        statsBox.classList.remove('hidden');

        if (buckets.easy.count > 0) {
            easyTestsEl.textContent = buckets.easy.count;
            easyAvgEl.textContent = (buckets.easy.sum / buckets.easy.count).toFixed(1) + '%';
        } else {
            easyTestsEl.textContent = '0';
            easyAvgEl.textContent = '-';
        }

        if (buckets.medium.count > 0) {
            mediumTestsEl.textContent = buckets.medium.count;
            mediumAvgEl.textContent = (buckets.medium.sum / buckets.medium.count).toFixed(1) + '%';
        } else {
            mediumTestsEl.textContent = '0';
            mediumAvgEl.textContent = '-';
        }

        if (buckets.hard.count > 0) {
            hardTestsEl.textContent = buckets.hard.count;
            hardAvgEl.textContent = (buckets.hard.sum / buckets.hard.count).toFixed(1) + '%';
        } else {
            hardTestsEl.textContent = '0';
            hardAvgEl.textContent = '-';
        }

        const sorted = history.slice().sort(function (a, b) {
            return b.timestamp - a.timestamp;
        });
        const latest = sorted[0];
        const lastPercent = latest.percent.toFixed(0);

        lastTestSummary.textContent =
            'Ostatni sprawdzian (' + difficultyText(latest.difficultyMax) + '): ' +
            latest.correct + '/' + latest.total + ' (' + lastPercent + '%), ' +
            'najlepsza seria: ' + latest.bestStreak + ', ' +
            'śr. czas: ' + latest.avgTimeSec.toFixed(1) + ' s/pyt.';
        lastTestSummary.classList.remove('hidden');

        historyBody.innerHTML = '';
        const maxRows = 10;
        const rows = sorted.slice(0, maxRows);
        for (let i = 0; i < rows.length; i++) {
            const entry = rows[i];
            const tr = document.createElement('tr');

            const date = new Date(entry.timestamp);
            const dateStr = date.toLocaleString('pl-PL', {
                day: '2-digit',
                month: '2-digit',
                hour: '2-digit',
                minute: '2-digit'
            });
            const diffLabel = difficultyText(entry.difficultyMax);
            const resultStr = entry.correct + '/' + entry.total + ' (' + entry.percent.toFixed(0) + '%)';
            const avgTimeStr = entry.avgTimeSec.toFixed(1) + ' s';

            tr.innerHTML =
                '<td>' + dateStr + '</td>' +
                '<td>' + diffLabel + '</td>' +
                '<td>' + resultStr + '</td>' +
                '<td>' + avgTimeStr + '</td>';

            historyBody.appendChild(tr);
        }
        historyBox.classList.remove('hidden');
    } catch (e) {
        statsBox.classList.add('hidden');
        historyBox.classList.add('hidden');
        lastTestSummary.classList.add('hidden');
    }
}

function saveCurrentTestToHistory(percent) {
    const totalQuestions = questionCount || testQuestionLimit;
    const avgTimeSec = totalQuestions > 0 ? (totalTimeMs / totalQuestions) / 1000 : 0;

    const entry = {
        timestamp: Date.now(),
        difficultyMax: maxNumber,
        correct: correctAnswers,
        total: totalQuestions,
        percent: percent,
        bestStreak: bestStreakSession,
        avgTimeSec: avgTimeSec
    };

    history.push(entry);
    safeSaveHistory();
    renderStatsAndHistory();
}

// ---- Tryb i poziom ----
modeRadios.forEach(function (radio) {
    radio.addEventListener('change', function (e) {
        mode = e.target.value === 'test' ? MODE_TEST : MODE_LEARNING;
    });
});

function setDifficulty(level) {
    easyBtn.className = 'btn-inactive';
    mediumBtn.className = 'btn-inactive';
    hardBtn.className = 'btn-inactive';

    if (level === 'easy') {
        easyBtn.className = 'btn-easy';
        maxNumber = 5;
    } else if (level === 'medium') {
        mediumBtn.className = 'btn-medium';
        maxNumber = 10;
    } else if (level === 'hard') {
        hardBtn.className = 'btn-hard';
        maxNumber = 12;
    }
    recentEquations = [];
    applyDefaultTablesForCurrentLevel();
}

// ---- Generowanie równań (adaptacyjne) ----
function generateNewEquation() {
    const factors = getSelectedTables();
    if (!factors.length) {
        for (let i = 1; i <= maxNumber; i++) factors.push(i);
    }

    let bestCandidate = null;
    let bestPriority = -Infinity;

    // generujemy kilka kandydatów i bierzemy ten o najwyższym priorytecie
    for (let i = 0; i < 30; i++) {
        const a = factors[Math.floor(Math.random() * factors.length)];
        const b = factors[Math.floor(Math.random() * factors.length)];
        const key = equationKey(a, b);

        if (recentEquations.includes(key)) {
            continue;
        }

        const priority = computePriorityForKey(key);
        if (priority > bestPriority) {
            bestPriority = priority;
            bestCandidate = { a, b, key };
        }
    }

    if (!bestCandidate) {
        const a = factors[Math.floor(Math.random() * factors.length)];
        const b = factors[Math.floor(Math.random() * factors.length)];
        bestCandidate = { a, b, key: equationKey(a, b) };
    }

    firstNumber = bestCandidate.a;
    secondNumber = bestCandidate.b;

    recentEquations.push(bestCandidate.key);
    if (recentEquations.length > RECENT_EQUATIONS_LIMIT) {
        recentEquations.shift();
    }

    firstNumberEl.textContent = firstNumber;
    secondNumberEl.textContent = secondNumber;
    answerInput.value = '';
    feedback.className = 'feedback hidden';
    answerInput.focus();
    questionStartTime = Date.now();
}

// ---- Start / koniec gry ----
function startGame() {
    score = 0;
    streak = 0;
    questionCount = 0;
    correctAnswers = 0;
    totalTimeMs = 0;
    bestStreakSession = 0;
    recentEquations = [];

    scoreValue.textContent = score;
    streakValue.textContent = streak;

    if (mode === MODE_TEST) {
        let val = Number(testQuestionCountInput.value);
        if (!isFinite(val)) val = DEFAULT_TEST_QUESTION_LIMIT;
        if (val < 5) val = 5;
        if (val > 50) val = 50;
        testQuestionLimit = Math.round(val);
        testQuestionCountInput.value = testQuestionLimit;
        remainingValue.textContent = testQuestionLimit;
        remainingBox.classList.remove('hidden');
    } else {
        testQuestionLimit = DEFAULT_TEST_QUESTION_LIMIT;
        remainingBox.classList.add('hidden');
    }

    gameSetup.classList.add('hidden');
    gamePlay.classList.remove('hidden');
    generateNewEquation();
}

function endGame() {
    gamePlay.classList.add('hidden');
    gameSetup.classList.remove('hidden');
}

function updateBestStreak() {
    if (streak > bestStreakSession) {
        bestStreakSession = streak;
    }
}

function finishTest() {
    setTimeout(function () {
        try {
            showTestSummary();
        } catch (e) {}
        endGame();
    }, 1500);
}

// ---- Obsługa odpowiedzi ----
function handleLearningAnswer(isCorrect, correctAnswer) {
    updateEquationStatsForCurrent(isCorrect);

    if (isCorrect) {
        feedback.textContent = 'Brawo! Poprawna odpowiedź!';
        feedback.className = 'feedback feedback-correct';
        score++;
        streak++;
        updateBestStreak();
        scoreValue.textContent = score;
        streakValue.textContent = streak;

        if (streak >= 3) {
            createConfetti();
        }

        setTimeout(generateNewEquation, 1000);
    } else {
        feedback.textContent = 'Niestety, poprawna odpowiedź to ' + correctAnswer;
        feedback.className = 'feedback feedback-incorrect';
        streak = 0;
        streakValue.textContent = streak;

        setTimeout(generateNewEquation, 1500);
    }
}

function handleTestAnswer(isCorrect, correctAnswer) {
    if (questionStartTime !== null) {
        totalTimeMs += Date.now() - questionStartTime;
        questionStartTime = null;
    }

    questionCount++;
    updateEquationStatsForCurrent(isCorrect);

    if (isCorrect) {
        feedback.textContent = 'Dobrze!';
        feedback.className = 'feedback feedback-correct';
        score++;
        correctAnswers++;
        streak++;
        updateBestStreak();
    } else {
        feedback.textContent = 'Źle. Poprawna odpowiedź to ' + correctAnswer;
        feedback.className = 'feedback feedback-incorrect';
        streak = 0;
    }

    scoreValue.textContent = score;
    streakValue.textContent = streak;

    const remaining = Math.max(testQuestionLimit - questionCount, 0);
    remainingValue.textContent = remaining;

    if (streak >= 3) {
        createConfetti();
    }

    if (questionCount >= testQuestionLimit) {
        finishTest();
    } else {
        setTimeout(generateNewEquation, 1500);
    }
}

function showTestSummary() {
    if (!questionCount) return;
    const percent = Math.round((correctAnswers / questionCount) * 100);
    saveCurrentTestToHistory(percent);
}

function checkAnswer() {
    if (answerInput.value === '') return;

    const userAnswer = Number(answerInput.value);
    if (!isFinite(userAnswer)) return;

    const correctAnswer = firstNumber * secondNumber;
    const isCorrect = userAnswer === correctAnswer;

    if (mode === MODE_TEST) {
        handleTestAnswer(isCorrect, correctAnswer);
    } else {
        handleLearningAnswer(isCorrect, correctAnswer);
    }
}

// ---- Konfetti ----
function createConfetti() {
    const colors = ['#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#03a9f4', '#00bcd4'];

    for (let i = 0; i < 50; i++) {
        const confetti = document.createElement('div');
        confetti.className = 'confetti';
        confetti.style.left = Math.random() * 100 + 'vw';
        confetti.style.top = '-10px';
        confetti.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
        document.body.appendChild(confetti);

        setTimeout(function () {
            confetti.remove();
        }, 3000);
    }
}

// ---- Eventy ----
easyBtn.addEventListener('click', function () { setDifficulty('easy'); });
mediumBtn.addEventListener('click', function () { setDifficulty('medium'); });
hardBtn.addEventListener('click', function () { setDifficulty('hard'); });
startBtn.addEventListener('click', startGame);
endBtn.addEventListener('click', endGame);
checkBtn.addEventListener('click', checkAnswer);
answerInput.addEventListener('keypress', function (e) {
    if (e.key === 'Enter') {
        checkAnswer();
    }
});

tablesSelectAllBtn.addEventListener('click', selectAllTables);
tablesClearBtn.addEventListener('click', clearTablesSelection);
tablesDefaultForLevelBtn.addEventListener('click', applyDefaultTablesForCurrentLevel);

// ---- Inicjalizacja ----
history = safeLoadHistory();
equationStats = safeLoadEquationStats();
renderStatsAndHistory();
applyDefaultTablesForCurrentLevel();

// ---- Rejestracja service workera (PWA) ----
if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
        navigator.serviceWorker.register('/service-worker.js')
            .catch(function (err) {
                console.log('ServiceWorker registration failed: ', err);
            });
    });
}
