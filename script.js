// =====================================================================
//  ЛОГИКА САЙТА: тест, тренировка, результаты, статистика
// =====================================================================

// ---------- Константы ----------
const TEST_QUESTIONS = 30;      // сколько вопросов в полноценном тесте
const TEST_SECONDS   = 20 * 60; // 20 минут
const PASS_SCORE     = 16;      // проходной балл из 30
const STORAGE_KEY    = 'physics_trainer_v1';
const MAX_HISTORY    = 200;     // ограничение размера истории

// ---------- Текущая сессия ----------
let session = null;
// session = {
//   mode: 'test' | 'training',
//   items: [ { source, options, correctIndex, chosen, answered } ],
//   index: number,
//   timeLeft: number|null,
//   timerId: number|null
// }


// =====================================================================
//  УТИЛИТЫ
// =====================================================================

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sample(arr, n) {
  return shuffle(arr.slice()).slice(0, n);
}

// Рендер LaTeX-формул внутри элемента (если KaTeX загрузился)
function renderMath(el) {
  if (typeof renderMathInElement !== 'function') return;
  try {
    renderMathInElement(el, {
      delimiters: [
        { left: '$$', right: '$$', display: true },
        { left: '$',  right: '$',  display: false }
      ],
      throwOnError: false
    });
  } catch (e) {
    // если KaTeX не смог — просто оставляем текст как есть
  }
}

function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

// Проходной балл. Для стандартных 30 вопросов — 16,
// при меньшем банке пропорционально уменьшается.
function getPassThreshold(total) {
  if (total >= TEST_QUESTIONS) return PASS_SCORE;
  return Math.max(1, Math.round(total * PASS_SCORE / TEST_QUESTIONS));
}

function showScreen(name) {
  ['home', 'quiz', 'results'].forEach(function (s) {
    document.getElementById('screen-' + s).hidden = (s !== name);
  });
  window.scrollTo(0, 0);
}

// Картинка вопроса с увеличением по клику
function createQuestionImage(src) {
  const img = document.createElement('img');
  img.className = 'question-image';
  img.src = src;
  img.alt = 'Изображение к вопросу';
  img.loading = 'lazy';
  img.title = 'Нажмите, чтобы увеличить';
  img.addEventListener('error', function () { img.remove(); }, { once: true });
  img.addEventListener('click', function () { openImageModal(src); });
  return img;
}

function openImageModal(src) {
  const overlay = document.createElement('div');
  overlay.className = 'img-modal';
  const big = document.createElement('img');
  big.src = src;
  big.alt = '';
  overlay.appendChild(big);
  overlay.addEventListener('click', function () { overlay.remove(); });
  document.body.appendChild(overlay);
}


// =====================================================================
//  ХРАНИЛИЩЕ (localStorage)
// =====================================================================

function emptyData() {
  return { tests: [], trainings: [], questionStats: {} };
}

function loadData() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyData();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return emptyData();
    return {
      tests: Array.isArray(parsed.tests) ? parsed.tests : [],
      trainings: Array.isArray(parsed.trainings) ? parsed.trainings : [],
      questionStats: (parsed.questionStats && typeof parsed.questionStats === 'object')
        ? parsed.questionStats
        : {}
    };
  } catch (e) {
    // повреждённый localStorage — начинаем заново
    return emptyData();
  }
}

function saveData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    // например, переполнение или приватный режим — молча игнорируем
  }
}


// =====================================================================
//  ПОДГОТОВКА ВОПРОСОВ (перемешивание без изменения QUESTIONS)
// =====================================================================

// Возвращает копию вопроса с перемешанными вариантами.
// Исходный объект и его options/correct НЕ меняются.
function prepareItem(original) {
  const withFlags = original.options.map(function (text, i) {
    return { text: text, isCorrect: i === original.correct };
  });
  shuffle(withFlags);

  return {
    source: original,
    options: withFlags.map(function (o) { return o.text; }),
    correctIndex: withFlags.findIndex(function (o) { return o.isCorrect; }),
    chosen: null,   // индекс выбранного варианта в перемешанном массиве
    answered: false // только для тренировки
  };
}

function prepareItems(pool, count) {
  return sample(pool, Math.min(count, pool.length)).map(prepareItem);
}


// =====================================================================
//  ГЛАВНЫЙ ЭКРАН
// =====================================================================

function buildTopicSelect() {
  const sel = document.getElementById('training-topic');
  const topics = [];
  QUESTIONS.forEach(function (q) {
    if (topics.indexOf(q.topic) === -1) topics.push(q.topic);
  });
  topics.sort();

  sel.innerHTML = '';
  const all = document.createElement('option');
  all.value = '__all__';
  all.textContent = 'Все темы';
  sel.appendChild(all);

  topics.forEach(function (t) {
    const o = document.createElement('option');
    o.value = t;
    o.textContent = t;
    sel.appendChild(o);
  });
}

function getTrainingPool() {
  const topic = document.getElementById('training-topic').value;
  return QUESTIONS.filter(function (q) {
    return topic === '__all__' || q.topic === topic;
  });
}

function updateTrainingHint() {
  const pool = getTrainingPool();
  const input = document.getElementById('training-count');
  const requested = parseInt(input.value, 10) || 0;
  const warn = document.getElementById('training-warning');

  if (requested > pool.length) {
    warn.textContent = 'По выбранной теме доступно только ' + pool.length +
      ' вопрос(ов) — будет использовано ' + pool.length + '.';
    warn.hidden = false;
  } else {
    warn.hidden = true;
  }
}

function renderHomeStats() {
  const data = loadData();
  const box = document.getElementById('stats-content');
  box.innerHTML = '';

  const tests = data.tests;
  const trainings = data.trainings;

  const rows = [];
  rows.push(['Пройдено тестов', tests.length]);

  if (tests.length > 0) {
    let best = tests[0];
    let sumPercent = 0;
    let passedCount = 0;

    tests.forEach(function (t) {
      const p = t.correct / t.total;
      if (p > best.correct / best.total) best = t;
      sumPercent += p * 100;
      if (t.passed) passedCount++;
    });

    rows.push(['Лучший результат', best.correct + ' / ' + best.total]);
    rows.push(['Средний результат', Math.round(sumPercent / tests.length) + '%']);
    rows.push(['Зачётов', passedCount]);
  } else {
    rows.push(['Лучший результат', '—']);
    rows.push(['Средний результат', '—']);
    rows.push(['Зачётов', '0']);
  }

  rows.push(['Пройдено тренировок', trainings.length]);

  const grid = document.createElement('div');
  grid.className = 'stats-grid';
  rows.forEach(function (row) {
    const cell = document.createElement('div');
    cell.className = 'stat-cell';

    const value = document.createElement('div');
    value.className = 'stat-value';
    value.textContent = row[1];

    const label = document.createElement('div');
    label.className = 'stat-label';
    label.textContent = row[0];

    cell.appendChild(value);
    cell.appendChild(label);
    grid.appendChild(cell);
  });
  box.appendChild(grid);

  // Проблемные вопросы (где чаще всего ошибались)
  const weak = Object.keys(data.questionStats)
    .map(function (key) { return { key: key, s: data.questionStats[key] }; })
    .filter(function (x) { return x.s && x.s.incorrect > 0; })
    .sort(function (a, b) { return b.s.incorrect - a.s.incorrect; })
    .slice(0, 5);

  if (weak.length > 0) {
    const title = document.createElement('div');
    title.className = 'muted small';
    title.textContent = 'Чаще всего ошибки:';
    box.appendChild(title);

    const list = document.createElement('div');
    list.className = 'weak-list';
    weak.forEach(function (x) {
      const row = document.createElement('div');
      row.className = 'weak-item';

      const text = document.createElement('span');
      text.className = 'weak-text';
      text.textContent = x.key;
      text.title = x.key;

      const count = document.createElement('span');
      count.className = 'weak-count';
      count.textContent = '✗ ' + x.s.incorrect;

      row.appendChild(text);
      row.appendChild(count);
      list.appendChild(row);
    });
    box.appendChild(list);
  }
}

function clearStats() {
  if (!confirm('Удалить всю статистику? Это действие необратимо.')) return;
  try { localStorage.removeItem(STORAGE_KEY); } catch (e) {}
  renderHomeStats();
}


// =====================================================================
//  ЗАПУСК РЕЖИМОВ
// =====================================================================

function startTest() {
  if (QUESTIONS.length === 0) {
    alert('Банк вопросов пуст. Добавьте вопросы в questions.js.');
    return;
  }

  const total = Math.min(TEST_QUESTIONS, QUESTIONS.length);

  session = {
    mode: 'test',
    items: prepareItems(QUESTIONS, total),
    index: 0,
    timeLeft: TEST_SECONDS,
    timerId: null
  };

  document.getElementById('quiz-mode-title').textContent = 'Полноценный тест';
  const timer = document.getElementById('quiz-timer');
  timer.hidden = false;
  timer.classList.remove('warning');

  showScreen('quiz');
  startTimer();
  renderQuiz();
}

function startTraining() {
  const pool = getTrainingPool();
  if (pool.length === 0) {
    alert('По выбранной теме нет вопросов.');
    return;
  }

  let requested = parseInt(document.getElementById('training-count').value, 10);
  if (!requested || requested < 1) requested = 1;
  const total = Math.min(requested, pool.length);

  session = {
    mode: 'training',
    items: prepareItems(pool, total),
    index: 0,
    timeLeft: null,
    timerId: null
  };

  document.getElementById('quiz-mode-title').textContent = 'Тренировка';
  document.getElementById('quiz-timer').hidden = true;

  showScreen('quiz');
  renderQuiz();
}


// =====================================================================
//  ТАЙМЕР
// =====================================================================

function startTimer() {
  updateTimerLabel();
  session.timerId = setInterval(function () {
    session.timeLeft--;
    updateTimerLabel();
    if (session.timeLeft <= 0) {
      clearInterval(session.timerId);
      session.timerId = null;
      finishQuiz(true);
    }
  }, 1000);
}

function updateTimerLabel() {
  const el = document.getElementById('quiz-timer');
  el.textContent = formatTime(Math.max(0, session.timeLeft));
  el.classList.toggle('warning', session.timeLeft <= 60);
}


// =====================================================================
//  ЭКРАН ПРОХОЖДЕНИЯ
// =====================================================================

function renderQuiz() {
  if (!session) return;

  const item = session.items[session.index];
  const total = session.items.length;
  const isLast = session.index === total - 1;

  // Счётчик и прогресс
  document.getElementById('quiz-counter').textContent =
    'Вопрос ' + (session.index + 1) + ' из ' + total;
  document.getElementById('quiz-progress-bar').style.width =
    (((session.index + 1) / total) * 100) + '%';

  // Тело вопроса
  const body = document.getElementById('quiz-body');
  body.innerHTML = '';

  const qText = document.createElement('div');
  qText.className = 'question-text';
  qText.textContent = item.source.question;
  body.appendChild(qText);
  renderMath(qText);

  if (item.source.image) {
    body.appendChild(createQuestionImage(item.source.image));
  }

  const showFeedback = session.mode === 'training' && item.answered;

  const optionsWrap = document.createElement('div');
  optionsWrap.className = 'options';

  item.options.forEach(function (text, i) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'option';
    btn.textContent = text;

    if (session.mode === 'test') {
      if (item.chosen === i) btn.classList.add('selected');
      btn.addEventListener('click', function () {
        item.chosen = i;
        // Обновляем выделение без полной перерисовки
        Array.prototype.forEach.call(
          optionsWrap.querySelectorAll('.option'),
          function (b, bi) { b.classList.toggle('selected', bi === i); }
        );
      });
    } else {
      // Тренировка
      if (showFeedback) {
        if (i === item.correctIndex) btn.classList.add('correct');
        else if (i === item.chosen) btn.classList.add('wrong');
        btn.disabled = true;
      } else {
        if (item.chosen === i) btn.classList.add('selected');
        btn.addEventListener('click', function () {
          item.chosen = i;
          item.answered = true;
          renderQuiz(); // показываем обратную связь
        });
      }
    }

    optionsWrap.appendChild(btn);
    renderMath(btn);
  });

  body.appendChild(optionsWrap);

  // Пояснение в тренировке — сразу после ответа
  if (showFeedback && item.source.explanation) {
    const exp = document.createElement('div');
    exp.className = 'explanation';
    exp.textContent = item.source.explanation;
    body.appendChild(exp);
    renderMath(exp);
  }

  // Кнопки навигации
  const btnPrev = document.getElementById('btn-prev');
  const btnSkip = document.getElementById('btn-skip');
  const btnNext = document.getElementById('btn-next');

  btnPrev.disabled = session.index === 0;
  btnSkip.hidden = isLast;

  if (isLast) {
    btnNext.textContent = session.mode === 'test' ? 'Завершить тест' : 'Завершить тренировку';
  } else {
    btnNext.textContent = 'Далее →';
  }
}

function moveTo(delta) {
  if (!session) return;
  const next = session.index + delta;
  if (next < 0 || next >= session.items.length) return;
  session.index = next;
  renderQuiz();
}

function onNextClick() {
  if (!session) return;
  if (session.index < session.items.length - 1) {
    session.index++;
    renderQuiz();
  } else {
    finishQuiz(false);
  }
}

function onQuitClick() {
  if (!session) return;
  const msg = session.mode === 'test'
    ? 'Завершить тест досрочно? Ответы, данные к этому моменту, будут учтены.'
    : 'Завершить тренировку?';
  if (confirm(msg)) finishQuiz(false);
}


// =====================================================================
//  ЗАВЕРШЕНИЕ И СОХРАНЕНИЕ
// =====================================================================

function finishQuiz(byTimer) {
  if (!session) return;

  if (session.timerId) {
    clearInterval(session.timerId);
    session.timerId = null;
  }

  const items = session.items;
  const mode = session.mode;

  let correct = 0;
  let incorrect = 0;
  let skipped = 0;

  items.forEach(function (item) {
    if (item.chosen === null) skipped++;
    else if (item.chosen === item.correctIndex) correct++;
    else incorrect++;
  });

  const result = {
    mode: mode,
    total: items.length,
    correct: correct,
    incorrect: incorrect,
    skipped: skipped,
    byTimer: !!byTimer,
    date: new Date().toISOString(),
    items: items
  };

  saveResult(result);
  session = null;

  showResults(result);
}

function saveResult(result) {
  const data = loadData();

  const entry = {
    date: result.date,
    total: result.total,
    correct: result.correct,
    incorrect: result.incorrect,
    skipped: result.skipped
  };

  if (result.mode === 'test') {
    entry.passed = result.correct >= getPassThreshold(result.total);
    data.tests.push(entry);
    if (data.tests.length > MAX_HISTORY) {
      data.tests = data.tests.slice(-MAX_HISTORY);
    }
  } else {
    data.trainings.push(entry);
    if (data.trainings.length > MAX_HISTORY) {
      data.trainings = data.trainings.slice(-MAX_HISTORY);
    }
  }

  // Статистика по каждому вопросу (ключ — текст вопроса)
  result.items.forEach(function (item) {
    const key = item.source.question;
    if (!data.questionStats[key]) {
      data.questionStats[key] = { correct: 0, incorrect: 0, skipped: 0 };
    }
    const s = data.questionStats[key];
    if (item.chosen === null) s.skipped++;
    else if (item.chosen === item.correctIndex) s.correct++;
    else s.incorrect++;
  });

  saveData(data);
}


// =====================================================================
//  ЭКРАН РЕЗУЛЬТАТОВ
// =====================================================================

function showResults(result) {
  showScreen('results');

  document.getElementById('results-title').textContent =
    result.mode === 'test' ? 'Результат теста' : 'Результат тренировки';

  // ---- Сводка ----
  const summary = document.getElementById('results-summary');
  summary.innerHTML = '';

  const scoreLine = document.createElement('div');
  scoreLine.className = 'score-line';
  scoreLine.textContent = result.correct + ' / ' + result.total;
  summary.appendChild(scoreLine);

  const details = document.createElement('div');
  details.className = 'result-details';

  const lines = [
    ['Всего вопросов', result.total, ''],
    ['Правильных', result.correct, 'ok'],
    ['Неправильных', result.incorrect, 'bad'],
    ['Пропущенных', result.skipped, 'muted']
  ];
  lines.forEach(function (line) {
    const row = document.createElement('div');
    const l = document.createElement('span');
    l.textContent = line[0];
    const v = document.createElement('b');
    if (line[2]) v.className = line[2];
    v.textContent = line[1];
    row.appendChild(l);
    row.appendChild(v);
    details.appendChild(row);
  });
  summary.appendChild(details);

  if (result.mode === 'test') {
    const threshold = getPassThreshold(result.total);
    const passed = result.correct >= threshold;

    const badge = document.createElement('div');
    badge.className = 'verdict ' + (passed ? 'pass' : 'fail');
    badge.textContent = passed ? 'ЗАЧЁТ' : 'НЕЗАЧЁТ';
    summary.appendChild(badge);

    const hint = document.createElement('div');
    hint.className = 'muted small';
    hint.textContent = 'Проходной балл: ' + threshold + ' из ' + result.total +
      (result.byTimer ? ' · Тест завершён по времени' : '');
    summary.appendChild(hint);
  } else {
    const hint = document.createElement('div');
    hint.className = 'muted small';
    hint.textContent = 'В тренировке зачёт/незачёт не выставляется.';
    summary.appendChild(hint);
  }

  // ---- Просмотр вопросов (строится по кнопке) ----
  const review = document.getElementById('results-review');
  review.innerHTML = '';
  review.hidden = true;

  const toggleBtn = document.getElementById('btn-toggle-review');
  toggleBtn.textContent = 'Показать вопросы';

  let reviewBuilt = false;
  toggleBtn.onclick = function () {
    review.hidden = !review.hidden;
    toggleBtn.textContent = review.hidden ? 'Показать вопросы' : 'Скрыть вопросы';
    if (!review.hidden && !reviewBuilt) {
      buildReview(review, result);
      reviewBuilt = true;
    }
  };
}

function buildReview(container, result) {
  container.innerHTML = '';

  result.items.forEach(function (item, idx) {
    const card = document.createElement('div');
    card.className = 'review-item';

    // Заголовок: номер и статус
    const head = document.createElement('div');
    head.className = 'review-head';

    const num = document.createElement('span');
    num.textContent = 'Вопрос ' + (idx + 1);

    const status = document.createElement('span');
    if (item.chosen === null) {
      status.textContent = 'Пропущен';
      status.className = 'muted';
    } else if (item.chosen === item.correctIndex) {
      status.textContent = 'Верно';
      status.className = 'ok';
    } else {
      status.textContent = 'Ошибка';
      status.className = 'bad';
    }

    head.appendChild(num);
    head.appendChild(status);
    card.appendChild(head);

    // Текст вопроса
    const qText = document.createElement('div');
    qText.className = 'question-text';
    qText.textContent = item.source.question;
    card.appendChild(qText);
    renderMath(qText);

    // Картинка
    if (item.source.image) {
      card.appendChild(createQuestionImage(item.source.image));
    }

    // Варианты
    const list = document.createElement('div');
    list.className = 'options review-options';

    item.options.forEach(function (text, i) {
      const row = document.createElement('div');
      row.className = 'option review-option';
      row.textContent = text;

      const isCorrect = i === item.correctIndex;
      const isChosen = i === item.chosen;

      if (isCorrect) row.classList.add('correct');
      else if (isChosen) row.classList.add('chosen');

      let markText = '';
      if (isCorrect && isChosen) markText = 'ваш ответ ✓';
      else if (isCorrect) markText = 'правильный';
      else if (isChosen) markText = 'ваш ответ';

      if (markText) {
        const mark = document.createElement('span');
        mark.className = 'mark';
        mark.textContent = '— ' + markText;
        row.appendChild(mark);
      }

      list.appendChild(row);
      renderMath(row);
    });

    card.appendChild(list);

    // Пояснение
    if (item.source.explanation) {
      const exp = document.createElement('div');
      exp.className = 'explanation';
      exp.textContent = item.source.explanation;
      card.appendChild(exp);
      renderMath(exp);
    }

    container.appendChild(card);
  });
}

function goHome() {
  renderHomeStats();
  showScreen('home');
}


// =====================================================================
//  ИНИЦИАЛИЗАЦИЯ
// =====================================================================

function init() {
  buildTopicSelect();
  renderHomeStats();
  updateTrainingHint();

  // Главный экран
  document.getElementById('btn-start-test').addEventListener('click', startTest);
  document.getElementById('btn-start-training').addEventListener('click', startTraining);
  document.getElementById('btn-clear-stats').addEventListener('click', clearStats);

  document.getElementById('training-topic').addEventListener('change', updateTrainingHint);
  document.getElementById('training-count').addEventListener('input', updateTrainingHint);

  // Экран прохождения
  document.getElementById('btn-prev').addEventListener('click', function () { moveTo(-1); });
  document.getElementById('btn-skip').addEventListener('click', function () { moveTo(1); });
  document.getElementById('btn-next').addEventListener('click', onNextClick);
  document.getElementById('btn-quit').addEventListener('click', onQuitClick);

  // Результаты
  document.getElementById('btn-home').addEventListener('click', goHome);

  // Предупреждение о размере банка
  const warn = document.getElementById('test-bank-warning');
  if (QUESTIONS.length < TEST_QUESTIONS) {
    warn.textContent = 'В банке сейчас ' + QUESTIONS.length + ' вопрос(ов). ' +
      'Полноценный тест будет содержать столько же (нужно ' + TEST_QUESTIONS + ').';
    warn.hidden = false;
  }
}

// defer-скрипты выполняются до DOMContentLoaded,
// поэтому этот обработчик сработает всегда.
document.addEventListener('DOMContentLoaded', init);