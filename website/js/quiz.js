/**
 * КИНО-КВИЗ ЦАД — JavaScript для отображения результатов
 * Данные загружаются из Google Sheets (логика загрузки без изменений)
 */

// Конфигурация Google Sheets
const CONFIG = {
    spreadsheetId: '1J0MtysCf-ipbylRTXPf9CNlKz1M1jj6BguFr7_CU7Xc',
    range: 'A1:Z1000',
    questionsRange: 'вопросы!A1:C1000', // Лист с вопросами
    teamsRange: 'команды!A1:A100', // Лист с командами
    apiKey: 'AIzaSyB8eMVab-8cvE997P-gbWlArrWmw4QjtwE',
    autoRefreshInterval: 5000, // 5 секунд
    totalRounds: 6 // Всего раундов
};

// Глобальное состояние
let quizData = [];
let questionsData = {}; // Словарь вопросов: ключ "раунд-номер вопроса" -> описание
let teamsList = []; // Список всех команд
let currentRound = 'all';
let autoRefreshEnabled = true;
let autoRefreshTimer = null;
let progressChart = null;
let distributionChart = null;

// ========================================
// Инициализация
// ========================================
$(document).ready(function() {
    initEventListeners();
    startAutoRefresh();
    loadAllData();
    
    // Принудительное обновление таблицы для правильного определения мобильной версии
    setTimeout(function() {
        updateResultsTable();
    }, 100);
});

// ========================================
// Обработчики событий
// ========================================
function initEventListeners() {
    // Кнопка обновления
    $('#refreshBtn').on('click', function() {
        loadAllData(true);
    });

    // Переключатель автообновления
    $('#autoRefresh').on('change', function() {
        autoRefreshEnabled = this.checked;
        if (autoRefreshEnabled) {
            startAutoRefresh();
        } else {
            stopAutoRefresh();
        }
    });

    // Вкладки раундов
    $('.round-tab').on('click', function() {
        const round = $(this).data('round');
        switchRound(round);
    });

    // Обновление таблицы при изменении размера окна
    let resizeTimer;
    $(window).on('resize', function() {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function() {
            updateResultsTable();
        }, 250);
    });

    // Обработчик клика на вопрос (мобильная версия)
    $(document).on('click', '.question-col.clickable', function() {
        const questionText = $(this).data('question');
        const questionNum = $(this).data('num');
        const round = $(this).data('round');

        if (questionText && questionText !== '') {
            openQuestionModal(round, questionNum, questionText);
        }
    });

    // Закрытие модального окна вопроса
    $(document).on('click', '[data-close-modal]', function() {
        closeQuestionModal();
    });
    $(document).on('keydown', function(e) {
        if (e.key === 'Escape') closeQuestionModal();
    });
}

// ========================================
// Модальное окно вопроса
// ========================================
function openQuestionModal(round, questionNum, questionText) {
    $('#modalQuestionNum').text(`${round}-${questionNum}`);
    $('#modalQuestionText').text(questionText);
    $('#questionModal').addClass('open');
    $('body').css('overflow', 'hidden');
}

function closeQuestionModal() {
    $('#questionModal').removeClass('open');
    $('body').css('overflow', '');
}

// ========================================
// Автообновление
// ========================================
function startAutoRefresh() {
    stopAutoRefresh();
    autoRefreshTimer = setInterval(function() {
        if (autoRefreshEnabled && document.visibilityState === 'visible') {
            loadAllData(false);
        }
    }, CONFIG.autoRefreshInterval);
}

function stopAutoRefresh() {
    if (autoRefreshTimer) {
        clearInterval(autoRefreshTimer);
        autoRefreshTimer = null;
    }
}

// ========================================
// Загрузка всех данных (результаты + вопросы + команды)
// ========================================
async function loadAllData(showLoading = false) {
    const $refreshBtn = $('#refreshBtn');
    const $statusDot = $('.status-dot');
    const $statusText = $('.status-text');

    // Показываем анимацию
    $refreshBtn.addClass('spinning');
    $statusDot.removeClass('connected error');
    $statusText.text('Загрузка...');

    try {
        // Загружаем данные из всех листов параллельно
        const [scoresResponse, questionsResponse, teamsResponse] = await Promise.all([
            fetch(
                `https://sheets.googleapis.com/v4/spreadsheets/${CONFIG.spreadsheetId}/values/${CONFIG.range}?key=${CONFIG.apiKey}`
            ),
            fetch(
                `https://sheets.googleapis.com/v4/spreadsheets/${CONFIG.spreadsheetId}/values/${CONFIG.questionsRange}?key=${CONFIG.apiKey}`
            ),
            fetch(
                `https://sheets.googleapis.com/v4/spreadsheets/${CONFIG.spreadsheetId}/values/${CONFIG.teamsRange}?key=${CONFIG.apiKey}`
            )
        ]);

        if (!scoresResponse.ok) {
            throw new Error(`HTTP error! status: ${scoresResponse.status}`);
        }
        if (!questionsResponse.ok) {
            throw new Error(`HTTP error! status: ${questionsResponse.status}`);
        }
        if (!teamsResponse.ok) {
            throw new Error(`HTTP error! status: ${teamsResponse.status}`);
        }

        const scoresData = await scoresResponse.json();
        const questionsDataRaw = await questionsResponse.json();
        const teamsDataRaw = await teamsResponse.json();

        if (!scoresData.values || scoresData.values.length === 0) {
            throw new Error('Данные результатов отсутствуют');
        }

        // Парсим команды
        teamsList = parseTeamsData(teamsDataRaw.values || []);

        // Парсим вопросы
        questionsData = parseQuestionsData(questionsDataRaw.values || []);

        // Парсим результаты и дополняем нулями
        const rawQuizData = parseQuizData(scoresData.values);
        quizData = generateFullData(rawQuizData, teamsList);

        // Обновляем UI
        updateLeadersTable();
        updateResultsTable();
        updateCharts();
        updateLastUpdateTime();

        // Успех
        $statusDot.addClass('connected');
        $statusText.text('Подключено');

    } catch (error) {
        console.error('Ошибка загрузки данных:', error);
        $statusDot.addClass('error');
        $statusText.text('Ошибка подключения');
    } finally {
        $refreshBtn.removeClass('spinning');
    }
}

// ========================================
// Парсинг команд из листа "команды"
// ========================================
function parseTeamsData(rows) {
    const teams = [];
    // Структура: Команда (столбец A)
    for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (!row || !row[0] || row[0].toString().trim() === '') continue;
        
        // Пропускаем заголовок
        if (i === 0 && row[0].toString().toLowerCase().includes('команда')) continue;
        
        teams.push(row[0].toString().trim());
    }
    return teams;
}

// ========================================
// Генерация полных данных с нулями для всех команд и раундов
// ========================================
function generateFullData(rawData, teams) {
    const fullData = [];
    
    // Просто копируем все существующие данные
    // Команды будут отображаться с 0 если нет данных
    rawData.forEach(row => {
        fullData.push(row);
    });
    
    return fullData;
}

// ========================================
// Парсинг вопросов из листа "вопросы"
// ========================================
function parseQuestionsData(rows) {
    const questions = {};
    // Структура: Номер раунда | Номер вопроса | Описание вопроса
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length < 3) continue;

        const round = parseInt(row[0]) || 0;
        const questionNum = parseInt(row[1]) || 0;
        const description = row[2] || '';

        const key = `${round}-${questionNum}`;
        questions[key] = description;
    }
    return questions;
}

// ========================================
// Парсинг данных из Google Sheets
// ========================================
function parseQuizData(rows) {
    // Структура столбцов:
    // A: Команда, B: Номер раунда, C: Название раунда, D: Номер вопроса в раунде, E: Текст вопроса, F: Полученные баллы
    const data = [];
    for (let i = 1; i < rows.length; i++) {
        const row = rows[i];
        if (!row || row.length === 0 || !row[0]) continue;

        const team = row[0] || '';                    // Команда
        const round = parseInt(row[1]) || 0;          // Номер раунда
        const roundName = row[2] || '';               // Название раунда
        const questionNum = parseInt(row[3]) || 0;    // Номер вопроса в раунде
        const question = row[4] || '';                // Текст вопроса
        // Столбец F: если клетка с баллами ПУСТАЯ — вопрос ещё не разыгран,
        // его текст показывать нельзя (см. updateResultsTable).
        const rawScore = (row[5] === undefined || row[5] === null) ? '' : String(row[5]).trim();
        const scored = rawScore !== '';
        const score = scored ? (parseFloat(rawScore) || 0) : 0;

        data.push({
            team,
            round,
            roundName,
            questionNum,
            question,
            score,
            scored
        });
    }

    return data;
}

// ========================================
// Обновление таблицы лидеров
// ========================================
// Плавное появление только для действительно новых элементов
function playEnter($el, delay) {
    $el.addClass('row-enter');
    $el.css('animation-delay', (delay || 0) + 's');
    $el.one('animationend', function() {
        $(this).removeClass('row-enter').css('animation-delay', '');
    });
}

function rankLabel(rank) {
    const medals = ['🥇', '🥈', '🥉'];
    return rank >= 1 && rank <= 3 ? medals[rank - 1] : String(rank);
}

function updateLeadersTable() {
    const $tbody = $('#leadersTable tbody');
    const $podium = $('#podium');

    // Считаем общий счёт по командам из quizData
    const teamScores = {};
    quizData.forEach(row => {
        teamScores[row.team] = (teamScores[row.team] || 0) + row.score;
    });

    // Команды из списка без результатов — с нулём
    teamsList.forEach(team => {
        if (!(team in teamScores)) teamScores[team] = 0;
    });

    // Сортируем по счёту; при равенстве — по алфавиту, чтобы порядок не прыгал.
    // Места: одинаковое число баллов — одинаковое место (1, 2, 3, 3, 5, ...).
    const sortedTeams = Object.entries(teamScores)
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ru'));

    let prevScore = null;
    let prevRank = 0;
    const rankedTeams = sortedTeams.map(([team, score], index) => {
        let rank;
        if (prevScore !== null && score === prevScore) {
            rank = prevRank;
        } else {
            rank = index + 1;
            prevScore = score;
            prevRank = rank;
        }
        return { rank, team, score };
    });

    // ---- Подиум: 3 позиции, место берём из общего рейтинга (с учётом ничьих) ----
    const top = rankedTeams.slice(0, 3);
    $podium.children('.podium-card').each(function() {
        const pos = parseInt($(this).attr('data-pos'), 10);
        if (pos > top.length) $(this).remove();
    });

    top.forEach((item, index) => {
        const pos = index + 1;
        let $card = $podium.children(`.podium-card[data-pos="${pos}"]`);
        if (!$card.length) {
            $card = $(`
                <article class="podium-card" data-pos="${pos}">
                    <span class="podium-rank"></span>
                    <span class="podium-medal"></span>
                    <h3 class="podium-team"></h3>
                    <p class="podium-score"><b></b><span></span></p>
                </article>
            `);
            $podium.append($card);
            playEnter($card, index * 0.12);
        }
        // Класс места (цвет карточки) и подписи
        $card.removeClass('podium-card--1 podium-card--2 podium-card--3')
             .addClass('podium-card--' + Math.min(item.rank, 3));
        const $rank = $card.find('.podium-rank');
        if ($rank.text() !== String(item.rank)) $rank.text(item.rank);
        const $medal = $card.find('.podium-medal');
        if ($medal.text() !== rankLabel(item.rank)) $medal.text(rankLabel(item.rank));
        const $team = $card.find('.podium-team');
        if ($team.text() !== item.team) $team.text(item.team);
        $card.find('.podium-score b').text(item.score);
        $card.find('.podium-score span').text(pluralPoints(item.score));
    });

    // ---- Полная таблица лидеров: строки keyed by team ----
    const existing = new Map();
    $tbody.children('tr').each(function() {
        const key = $(this).attr('data-team');
        if (key !== undefined) existing.set(key, $(this));
    });

    const seen = new Set();
    let newIndex = 0;

    rankedTeams.forEach((item, index) => {
        seen.add(item.team);
        const rankHtml = rankLabel(item.rank);
        let $tr = existing.get(item.team);

        if (!$tr) {
            $tr = $(`
                <tr data-team="">
                    <td class="rank-col"></td>
                    <td class="team-col"></td>
                    <td class="score-col"></td>
                </tr>
            `);
            $tr.attr('data-team', item.team);
            $tr.find('.team-col').text(item.team);
            $tr.find('.rank-col').text(rankHtml);
            $tr.find('.score-col').text(item.score);
            $tr.toggleClass('leader-row', item.rank === 1);
            $tbody.append($tr);
            playEnter($tr, newIndex * 0.06);
            newIndex++;
        } else {
            const $rank = $tr.find('.rank-col');
            if ($rank.text() !== rankHtml) $rank.text(rankHtml);
            const $score = $tr.find('.score-col');
            if ($score.text() !== String(item.score)) $score.text(item.score);
            $tr.toggleClass('leader-row', item.rank === 1);
        }

        // Аккуратно ставим строку на нужное место (без пересоздания)
        const $atIndex = $tbody.children('tr').eq(index);
        if ($atIndex.length && $atIndex[0] !== $tr[0]) {
            $tr.insertBefore($atIndex);
        } else if (!$atIndex.length) {
            $tbody.append($tr);
        }
    });

    // Удаляем строки команд, которых больше нет
    $tbody.children('tr').each(function() {
        if (!seen.has($(this).attr('data-team'))) $(this).remove();
    });
}

function pluralPoints(n) {
    const abs = Math.abs(n) % 100;
    const d = abs % 10;
    if (abs > 10 && abs < 20) return 'баллов';
    if (d === 1) return 'балл';
    if (d >= 2 && d <= 4) return 'балла';
    return 'баллов';
}

// ========================================
// Обновление таблицы результатов
// ========================================
function updateResultsTable() {
    const $tbody = $('#resultsTable tbody');
    const isMobile = $(window).width() <= 768;

    // Собираем строки-дескрипторы: key + содержимое ячеек
    const items = [];

    const pushRow = (key, team, round, questionNum, fullQuestion, questionText, scoreDisplay) => {
        items.push({
            key: key,
            team: team,
            round: round,
            questionNum: questionNum,
            fullQuestion: fullQuestion,
            questionText: questionText,
            scoreDisplay: scoreDisplay
        });
    };

    const dupCounter = {};
    const keyFor = (base) => {
        dupCounter[base] = (dupCounter[base] || 0) + 1;
        return dupCounter[base] === 1 ? base : `${base}#${dupCounter[base]}`;
    };

    if (currentRound !== 'all') {
        const roundNum = parseInt(currentRound);
        const filteredData = quizData.filter(row => row.round === roundNum);

        teamsList.forEach(team => {
            const teamData = filteredData.filter(row => row.team === team);

            if (teamData.length === 0) {
                pushRow(`${team}|${roundNum}|-`, team, roundNum, '-', '', isMobile ? '-' : 'Нет данных', 0);
            } else {
                teamData.forEach(row => {
                    const questionKey = `${row.round}-${row.questionNum}`;
                    // баллы ещё не выставлены → вопрос скрыт до конца раунда
                    const visible = row.scored;
                    const fullQuestion = visible ? (questionsData[questionKey] || row.question || `Вопрос ${row.questionNum}`) : '';
                    const questionText = visible ? (isMobile ? String(row.questionNum) : fullQuestion) : '—';
                    const scoreDisplay = row.score > 0 ? '+' + row.score : row.score;
                    pushRow(keyFor(`${row.team}|${row.round}|${row.questionNum}`), row.team, row.round, row.questionNum, fullQuestion, questionText, scoreDisplay);
                });
            }
        });
    } else {
        quizData.forEach(row => {
            const questionKey = `${row.round}-${row.questionNum}`;
            const visible = row.scored;
            const fullQuestion = visible ? (questionsData[questionKey] || row.question || `Вопрос ${row.questionNum}`) : '';
            const questionText = visible ? (isMobile ? String(row.questionNum) : fullQuestion) : '—';
            const scoreDisplay = row.score > 0 ? '+' + row.score : row.score;
            pushRow(keyFor(`${row.team}|${row.round}|${row.questionNum}`), row.team, row.round, row.questionNum, fullQuestion, questionText, scoreDisplay);
        });
    }

    // Пустое состояние
    if (items.length === 0) {
        if ($tbody.children('tr.empty-row').length === 0) {
            $tbody.empty().append(`
                <tr class="empty-row">
                    <td colspan="4">Нет данных для отображения</td>
                </tr>
            `);
        }
        return;
    }
    $tbody.children('tr.empty-row').remove();

    // Имеющиеся строки по ключу
    const existing = new Map();
    $tbody.children('tr').each(function() {
        const key = $(this).attr('data-key');
        if (key !== undefined) existing.set(key, $(this));
    });

    const seen = new Set();
    let newIndex = 0;

    items.forEach((item, index) => {
        seen.add(item.key);
        let $tr = existing.get(item.key);

        if (!$tr) {
            $tr = $(`
                <tr data-key="">
                    <td class="team-col"></td>
                    <td class="round-col"></td>
                    <td class="question-col"></td>
                    <td class="score-col"></td>
                </tr>
            `);
            $tr.attr('data-key', item.key);
            $tbody.append($tr);
            playEnter($tr, newIndex * 0.03);
            newIndex++;
        }

        // Обновляем только изменившиеся ячейки
        const $team = $tr.children().eq(0);
        if ($team.text() !== item.team) $team.text(item.team);

        const $round = $tr.children().eq(1);
        if ($round.text() !== String(item.round)) $round.text(item.round);

        const $q = $tr.children().eq(2);
        if ($q.text() !== item.questionText) $q.text(item.questionText);
        const hiddenQ = item.fullQuestion === '';
        $q.toggleClass('q-hidden', hiddenQ);
        if (hiddenQ) $q.attr('title', 'Вопрос откроется после выставления баллов за раунд');
        else $q.removeAttr('title');
        $q.toggleClass('clickable', isMobile && item.fullQuestion !== '');
        if (isMobile && item.fullQuestion !== '') {
            $q.attr('data-question', item.fullQuestion);
            $q.attr('data-round', item.round);
            $q.attr('data-num', item.questionNum);
        } else {
            $q.removeAttr('data-question').removeAttr('data-round').removeAttr('data-num');
        }

        const $score = $tr.children().eq(3);
        if ($score.text() !== String(item.scoreDisplay)) $score.text(item.scoreDisplay);

        // Порядок строк
        const $atIndex = $tbody.children('tr').eq(index);
        if ($atIndex.length && $atIndex[0] !== $tr[0]) {
            $tr.insertBefore($atIndex);
        } else if (!$atIndex.length) {
            $tbody.append($tr);
        }
    });

    // Удаляем устаревшие строки
    $tbody.children('tr').each(function() {
        const key = $(this).attr('data-key');
        if (key !== undefined && !seen.has(key)) $(this).remove();
    });
}

// ========================================
// Переключение раундов
// ========================================
function switchRound(round) {
    currentRound = round;

    // Обновляем активную вкладку
    $('.round-tab').removeClass('active');
    $(`.round-tab[data-round="${round}"]`).addClass('active');

    // Обновляем таблицу
    updateResultsTable();
}

// ========================================
// Обновление графиков
// ========================================
const TEAM_COLORS = [
    '#e8b34b', '#e05a63', '#4fc3c7', '#a78bfa',
    '#f08a4b', '#5aa9e6', '#f472b6', '#7ed957',
    '#ffd166', '#c084fc', '#2dd4bf', '#fb7185'
];

// Перенос длинных названий команд на несколько строк (для горизонтальных баров на мобильном)
function wrapChartLabel(text, maxChars) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    words.forEach(word => {
        if (!line) {
            line = word;
        } else if ((line + ' ' + word).length <= maxChars) {
            line += ' ' + word;
        } else {
            lines.push(line);
            line = word;
        }
    });
    if (line) lines.push(line);
    return lines;
}

function applyChartTheme() {
    if (typeof Chart === 'undefined') return;
    Chart.defaults.color = '#9a9286';
    Chart.defaults.font.family = "'Manrope', system-ui, sans-serif";
    Chart.defaults.font.size = 11;
    Chart.defaults.borderColor = 'rgba(255, 255, 255, 0.07)';
}

function updateCharts() {
    applyChartTheme();
    updateProgressChart();
    updateDistributionChart();
}

function updateProgressChart() {
    const ctx = document.getElementById('progressChart');
    if (!ctx) return;

    // Используем команды из списка
    const teams = teamsList.length > 0 ? teamsList : [...new Set(quizData.map(row => row.team))];
    const rounds = [1, 2, 3, 4, 5, 6];

    const datasets = teams.map((team, index) => {
        const teamData = quizData.filter(row => row.team === team);
        const cumulativeScores = [];
        let cumulative = 0;

        rounds.forEach(round => {
            const roundRows = teamData.filter(row => row.round === round);
            const roundScore = roundRows.reduce((sum, row) => sum + row.score, 0);

            // Проверяем, сыгран ли этот раунд (есть ли данные)
            const hasData = roundRows.length > 0;

            if (hasData) {
                cumulative += roundScore;
                cumulativeScores.push(cumulative);
            } else {
                // Нет данных - ставим null, чтобы линия прерывалась
                cumulativeScores.push(null);
            }
        });

        const color = TEAM_COLORS[index % TEAM_COLORS.length];

        return {
            label: team,
            data: cumulativeScores,
            borderColor: color,
            backgroundColor: color + '22',
            pointBackgroundColor: color,
            pointBorderColor: '#111118',
            pointBorderWidth: 1.5,
            pointRadius: 3,
            pointHoverRadius: 5,
            borderWidth: 2.4,
            tension: 0.35,
            fill: false,
            spanGaps: false // Не соединять точки через null
        };
    });

    const labels = rounds.map(r => `Часть ${r}`);

    // Обновляем существующий график без перерисовки-анимации
    if (progressChart) {
        progressChart.data.labels = labels;
        progressChart.data.datasets = datasets;
        progressChart.update('none');
        return;
    }

    progressChart = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            devicePixelRatio: 2,
            interaction: { mode: 'nearest', intersect: false },
            plugins: {
                legend: {
                    position: 'bottom',
                    labels: {
                        boxWidth: 10,
                        boxHeight: 10,
                        usePointStyle: true,
                        pointStyle: 'circle',
                        padding: 14,
                        color: '#cfc7b8',
                        font: { size: 11, weight: '600' }
                    }
                },
                tooltip: {
                    backgroundColor: '#1b1b26',
                    borderColor: 'rgba(232, 179, 75, 0.35)',
                    borderWidth: 1,
                    titleColor: '#f4eee2',
                    bodyColor: '#d6cfc2',
                    padding: 10,
                    cornerRadius: 8,
                    displayColors: true
                }
            },
            scales: {
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(255, 255, 255, 0.06)' },
                    ticks: { color: '#8b8478', font: { size: 10 } }
                },
                x: {
                    grid: { color: 'rgba(255, 255, 255, 0.04)' },
                    ticks: { color: '#8b8478', font: { size: 10 } }
                }
            }
        }
    });
}

function updateDistributionChart() {
    const ctx = document.getElementById('distributionChart');
    if (!ctx) return;

    // Используем команды из списка
    const teams = teamsList.length > 0 ? teamsList : [...new Set(quizData.map(row => row.team))];

    // Считаем общие баллы по командам
    const teamScores = {};
    teams.forEach(team => {
        teamScores[team] = 0;
    });
    quizData.forEach(row => {
        if (teamScores[row.team] !== undefined) {
            teamScores[row.team] += row.score;
        }
    });

    const labels = teams;
    const data = teams.map(team => teamScores[team] || 0);
    const colors = teams.map((_, i) => TEAM_COLORS[i % TEAM_COLORS.length]);
    const horizontal = $(window).width() <= 700;

    // Смена ориентации (мобильный/десктоп) — пересоздаём график
    if (distributionChart && (distributionChart.options.indexAxis === 'y') !== horizontal) {
        distributionChart.destroy();
        distributionChart = null;
    }

    const dataset = [{
        label: 'Общий счёт',
        data,
        backgroundColor: colors.map(c => c + 'cc'),
        borderColor: colors,
        borderWidth: 1.5,
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 46
    }];

    // Обновляем существующий график без перерисовки-анимации
    if (distributionChart) {
        distributionChart.data.labels = labels;
        distributionChart.data.datasets = dataset;
        distributionChart.update('none');
        return;
    }

    distributionChart = new Chart(ctx, {
        type: 'bar',
        data: {
            labels,
            datasets: dataset
        },
        options: {
            indexAxis: horizontal ? 'y' : 'x',
            responsive: true,
            maintainAspectRatio: false,
            devicePixelRatio: 2,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#1b1b26',
                    borderColor: 'rgba(232, 179, 75, 0.35)',
                    borderWidth: 1,
                    titleColor: '#f4eee2',
                    bodyColor: '#d6cfc2',
                    padding: 10,
                    cornerRadius: 8
                }
            },
            scales: horizontal ? {
                x: {
                    beginAtZero: true,
                    grid: { color: 'rgba(255, 255, 255, 0.06)' },
                    ticks: { color: '#8b8478', font: { size: 10 }, precision: 0 }
                },
                y: {
                    grid: { display: false },
                    ticks: {
                        color: '#cfc7b8',
                        font: { size: 10, weight: '600' },
                        autoSkip: false,
                        callback: function(value) {
                            return wrapChartLabel(this.getLabelForValue(value), 16);
                        }
                    }
                }
            } : {
                y: {
                    beginAtZero: true,
                    grid: { color: 'rgba(255, 255, 255, 0.06)' },
                    ticks: { color: '#8b8478', font: { size: 10 } }
                },
                x: {
                    grid: { display: false },
                    ticks: { color: '#8b8478', font: { size: 10 } }
                }
            }
        }
    });
}

// ========================================
// Обновление времени
// ========================================
function updateLastUpdateTime() {
    const now = new Date();
    const timeStr = now.toLocaleTimeString('ru-RU');
    $('#lastUpdate').text(`Последнее обновление: ${timeStr}`);
}

// ========================================
// Утилиты
// ========================================
function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// Экспорт функций для отладки
window.quizApp = {
    loadAllData,
    switchRound,
    startAutoRefresh,
    stopAutoRefresh,
    get data() { return quizData; },
    get questions() { return questionsData; },
    get teams() { return teamsList; }
};
