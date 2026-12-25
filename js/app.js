/**
 * Сторінка сайту: пошук, фільтри, вкладки «Відповіді» й «Зустрічі».
 *
 * Як це працює:
 *   - усе, що вибрала людина, лежить в одному об'єкті state;
 *   - кожна дія змінює state і викликає render…() - сторінка перемальовується з нього;
 *   - пошук один, у шапці: шукає у відкритій вкладці «Відповіді» або «Офіційні відповіді»,
 *     з інших вкладок відкриває «Відповіді»; запит спільний для обох вкладок;
 *   - розмітка сторінки - в index.html, тут лише заповнення блоків за їхніми id.
 *
 * Посилання на відповідь: …/#i-4-23 (зустріч 4, питання 23); на пошук: …/#q=підрядники;
 * на офіційну відповідь: …/#o-P9-3, на вкладку офіційних відповідей: …/#official;
 * на форму питання: …/#ask; на стан питання закладу: …/#code=<код>.
 *
 * Форма питань закладів (вкладка «Поставити питання», js/ask.js) видна, коли ASK_ENABLED
 * у config.js, або за адресою з ?ask (справжня база) чи ?demo (демонстрація).
 */
import { checkCode, initAsk } from './ask.js?v=20261215a';
import { IS_DEMO } from './backend.js?v=20261215a';
import { answerCard } from './card.js?v=20261215a';
import { ASK_ENABLED } from './config.js?v=20261215a';
import { loadSiteData } from './data.js?v=20261215a';
import { initOfficial, loadOfficial, openOfficial, renderOfficial } from './official.js?v=20261225a';
import { createRanker, findAnswers, stemsOf } from './search.js?v=20261215a';
import { comparePackages, escapeHtml, formatDate, packageLabel } from './util.js?v=20261215a';

const PAGE_SIZE = 40;          // скільки карток показати одразу й додавати кнопкою «Показати ще»
const TOPICS_SHOWN = 10;       // решта тем і пакетів ховається під «ще N»
const PACKAGES_SHOWN = 16;
const SEARCH_DELAY_MS = 150;   // пауза після останньої літери, перш ніж шукати

const element = (id) => document.getElementById(id);

const ANSWERS_PLACEHOLDER = element('search-text').placeholder;
const OFFICIAL_PLACEHOLDER = 'Пошук в офіційних відповідях';

const state = {
  tab: 'answers',        // 'answers' | 'official' | 'meetings' | 'ask'
  query: '',
  // Фільтри - набори значень: у межах групи «або», між групами «і». Порожній набір - усі.
  package: new Set(),
  topic: new Set(),
  meeting: new Set(),    // номери зустрічей рядками
  limit: PAGE_SIZE,
  expanded: new Set(),   // які переліки фільтрів розгорнуто ('topic', 'package')
  shownMeeting: null,    // зустріч, відкрита на вкладці «Зустрічі»
};

const params = new URLSearchParams(location.search);
const ASK_SHOWN = ASK_ENABLED || params.has('ask') || IS_DEMO;

let site;     // дані сайту (data.js)
let ranker;   // оцінювач схожості питань (search.js)
let hasOfficial = false;   // чи є data/official.json (вкладка «Офіційні відповіді»)

/* ---------- Підрахунки для фільтрів ---------- */

/** Скільки відповідей припадає на кожне значення: [[значення, кількість], …]. */
function countBy(valuesOf) {
  const counts = new Map();
  for (const answer of site.answers) {
    for (const value of valuesOf(answer)) {
      counts.set(value, (counts.get(value) || 0) + 1);
    }
  }
  return [...counts];
}

const topicCounts = () => countBy((answer) => [answer.topic]).sort((a, b) => b[1] - a[1]);
const packageCounts = () => countBy((answer) => answer.packages).sort((a, b) => comparePackages(a[0], b[0]));
const meetingCounts = () => countBy((answer) => [answer.meeting]).sort((a, b) => a[0] - b[0]);

/* ---------- Вкладка «Відповіді» ---------- */

function matchesFilters(answer) {
  if (state.package.size && !answer.packages.some((name) => state.package.has(name))) return false;
  if (state.topic.size && !state.topic.has(answer.topic)) return false;
  if (state.meeting.size && !state.meeting.has(String(answer.meeting))) return false;
  return true;
}

/** Один вибраний пакет - для пошуку за схожістю (там лише один пакет); кілька - ''. */
const singlePackage = () => (state.package.size === 1 ? [...state.package][0] : '');

/** Схожі питання з інших зустрічей - для згорнутого блоку внизу картки. */
const relatedCache = new Map();
function relatedTo(answer) {
  if (!relatedCache.has(answer.key)) {
    const related = ranker
      .similar([...answer.questionStems], {
        questionOnly: true,
        minScore: 0.5,
        limit: 4,
        skip: (other) => other.meeting === answer.meeting,
      })
      .map((result) => result.answer)
      .sort((a, b) => a.order - b.order);
    relatedCache.set(answer.key, related);
  }
  return relatedCache.get(answer.key);
}

/**
 * Малює ряд кнопок-фільтрів.
 * @param {string} containerId
 * @param {string} stateKey   поле state, яке перемикає фільтр
 * @param {Array}  options    [[значення, підпис, кількість], …]
 * @param {number} visible    скільки кнопок показати до «ще N» (0 - усі)
 */
function renderChips(containerId, stateKey, options, visible = 0) {
  const isExpanded = state.expanded.has(stateKey);
  const buttons = options.map(([value, label, count], index) => {
    const isActive = state[stateKey].has(String(value));
    const isHidden = visible && !isExpanded && index >= visible && !isActive;
    if (isHidden) return '';
    return `<button type="button" class="chip ${isActive ? 'is-active' : ''}" aria-pressed="${isActive}" data-value="${escapeHtml(value)}">
              ${escapeHtml(label)}<small title="Відповідей: ${count}">${count}</small>
            </button>`;
  });
  if (visible && options.length > visible) {
    const label = isExpanded ? 'згорнути' : `ще ${options.length - visible}`;
    buttons.push(`<button type="button" class="link-button" data-toggle>${label}</button>`);
  }

  const container = element(containerId);
  container.innerHTML = buttons.join('');

  container.querySelectorAll('[data-value]').forEach((button) => {
    button.addEventListener('click', () => {
      const value = button.dataset.value;
      // Клік додає значення до вибраних, повторний - знімає; можна вибрати кілька
      if (state[stateKey].has(value)) state[stateKey].delete(value); else state[stateKey].add(value);
      state.limit = PAGE_SIZE;
      renderAnswers();
    });
  });
  const toggle = container.querySelector('[data-toggle]');
  if (toggle) {
    toggle.addEventListener('click', () => {
      if (isExpanded) state.expanded.delete(stateKey);
      else state.expanded.add(stateKey);
      renderAnswers();
    });
  }
}

function renderFilters() {
  renderChips('filter-topic', 'topic', topicCounts().map(([topic, count]) => [topic, topic, count]), TOPICS_SHOWN);
  renderChips('filter-meeting', 'meeting', meetingCounts().map(([number, count]) => {
    const meeting = site.meetings.find((item) => item.n === number);
    return [number, `№ ${number} · ${formatDate(meeting.date).slice(0, 5)}`, count];
  }));
  renderChips('filter-package', 'package',
    packageCounts().map(([name, count]) => [name, packageLabel(name), count]), PACKAGES_SHOWN);
  element('search-package').value = singlePackage();
}

function renderAnswers() {
  renderFilters();

  let list = site.answers.filter(matchesFilters);
  let note = '';
  let stems = null;
  const query = state.query.trim();
  if (query) {
    let result = findAnswers(list, query, ranker, singlePackage());
    // Вибрані тема, зустріч чи пакет могли сховати відповідь: тоді шукаємо в усіх і кажемо про це
    const filtered = list.length !== site.answers.length;
    if (!result.found.length && filtered) {
      const everywhere = findAnswers(site.answers, query, ranker, '');
      if (everywhere.found.length) {
        result = everywhere;
        result.note = 'у вибраних фільтрах нічого - показано з усіх відповідей';
      }
    }
    list = result.found;
    note = result.note;
    stems = result.stems;
  }

  reportList = list;
  updateReportBar();
  const shown = list.slice(0, state.limit);
  const hasMore = list.length > shown.length;

  element('result-count').textContent = hasMore
    ? `Знайдено ${list.length}, показано ${shown.length}`
    : `Знайдено ${list.length}`;
  element('result-note').textContent = note ? `· ${note}` : '';

  const listElement = element('answer-list');
  if (!shown.length) {
    listElement.innerHTML = '<div class="empty">Нічого не знайдено. Спробуйте інші слова.</div>';
    return;
  }
  listElement.innerHTML = shown.map((answer) => answerCard(answer, stems, relatedTo(answer))).join('')
    + (hasMore ? '<button type="button" class="button" id="show-more">Показати ще</button>' : '');

  const showMore = element('show-more');
  if (showMore) {
    showMore.addEventListener('click', () => {
      state.limit += PAGE_SIZE;
      renderAnswers();
    });
  }
}

/* ---------- Звіт .docx за відібраним (vendor/pmg-docx.js) ---------- */

let reportList = [];   // усе, що відібрано фільтрами й пошуком (не лише показане на сторінці)

function filterSummary() {
  const parts = [];
  if (state.topic.size) parts.push(`теми: ${[...state.topic].join('; ')}`);
  if (state.meeting.size) {
    parts.push('зустрічі: ' + [...state.meeting].sort((a, b) => a - b).map((n) => {
      const meeting = site.meetings.find((item) => String(item.n) === n);
      return `№ ${n}${meeting ? ` (${formatDate(meeting.date)})` : ''}`;
    }).join(', '));
  }
  if (state.package.size) parts.push('пакети: ' + [...state.package].sort(comparePackages).map(packageLabel).join(', '));
  if (state.query.trim()) parts.push(`пошук: «${state.query.trim()}»`);
  return parts.length ? `Відібрано - ${parts.join('; ')}.` : 'Усі відповіді, без фільтрів.';
}

function updateReportBar() {
  const n = reportList.length;
  const button = element('report-go');
  button.disabled = !n;
  button.textContent = `⬇ Звіт .docx: ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'відповідь'
    : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'відповіді' : 'відповідей'}`;
}

function reportBlocks(list) {
  const withFacility = element('report-facility').checked;
  const withExplain = element('report-explain').checked;
  const byTopic = element('report-topics').checked;
  const sorted = [...list].sort((a, b) => a.order - b.order);
  const blocks = [
    { style: 'title', text: 'Питання закладів охорони здоров\'я і відповіді НСЗУ на зустрічах' },
    { style: 'note', text: `Зустрічі щодо укладення договорів на 2027 рік. ${filterSummary()} Відповідей: ${list.length}. `
      + `Сформовано ${formatDate(new Date().toISOString().slice(0, 10))}.` },
  ];
  const item = (answer, number) => {
    const meta = [`Зустріч № ${answer.meeting}, ${formatDate(answer.date)}${answer.time ? `, ${answer.time}` : ''}`,
      answer.askedInChat ? 'чат' : 'голосом'];
    if (withFacility && answer.facility) meta.push(answer.facility);
    if (answer.packages.length) meta.push(answer.packages.map(packageLabel).join(', '));
    blocks.push({ style: 'h2', text: `${number}. ${answer.question}` });
    blocks.push({ style: 'note', text: meta.join(' · ') });
    blocks.push({ style: 'p', indent: true, text: answer.answer });
    const explain = answer.explanation;
    if (withExplain && explain && (explain.text || (explain.refs || []).length)) {
      const refs = (explain.refs || []).map((ref) => ref.t).filter(Boolean);
      blocks.push({ style: 'p', indent: true, runs: [{ text: 'Роз\'яснення. ', bold: true },
        { text: [explain.text, refs.length ? `Джерела: ${refs.join('; ')}.` : ''].filter(Boolean).join(' ') }] });
    }
  };
  const topics = [...new Set(sorted.map((answer) => answer.topic))];
  if (byTopic && topics.length > 1) {
    topics.sort((a, b) => a.localeCompare(b, 'uk')).forEach((topic, ti) => {
      const inTopic = sorted.filter((answer) => answer.topic === topic);
      blocks.push({ style: 'h1', text: `${ti + 1}. ${topic} (${inTopic.length})` });
      inTopic.forEach((answer, i) => item(answer, `${ti + 1}.${i + 1}`));
    });
  } else {
    sorted.forEach((answer, i) => item(answer, i + 1));
  }
  blocks.push({ style: 'note', text: `Джерело: ${location.href.split('#')[0]}` });
  return blocks;
}

function downloadReport() {
  if (!reportList.length || !window.PMG_DOCX) return;
  const tag = [...state.package].sort(comparePackages).map((name) => `p${name}`)
    .concat([...state.meeting].map((n) => `z${n}`)).join('-').replace(/[^0-9A-Za-zА-Яа-яІіЇїЄєҐґ-]+/g, '');
  const name = window.PMG_DOCX.download({
    filename: 'vidpovidi_zustrichi_2027' + (tag ? `_${tag.slice(0, 60)}` : ''),
    blocks: reportBlocks(reportList),
  });
  const button = element('report-go');
  button.textContent = `Збережено: ${name}`;
  setTimeout(updateReportBar, 3000);
}

/* ---------- Вкладка «Зустрічі» ---------- */

function renderMeeting() {
  const meetings = site.meetings;
  const meeting = meetings.find((item) => item.n === state.shownMeeting) || meetings[meetings.length - 1];
  state.shownMeeting = meeting.n;

  const picker = element('meeting-picker');
  picker.innerHTML = meetings.map((item) => `
    <button type="button" data-meeting="${item.n}" class="${item === meeting ? 'is-active' : ''}">
      № ${item.n} · ${formatDate(item.date)}
    </button>`).join('');
  picker.querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => {
      state.shownMeeting = Number(button.dataset.meeting);
      renderMeeting();
    });
  });

  element('meeting-info').innerHTML = `
    <div><b>Формат</b>${escapeHtml(meeting.format)}</div>
    <div><b>Далі</b>${escapeHtml(meeting.next)}</div>
    <div><b>Запис і презентація</b>${escapeHtml(meeting.record)}</div>`;

  const announcements = meeting.key_points.map((point) => `
    <li><b>${escapeHtml(point.t)}.</b> ${escapeHtml(point.d)}</li>`);
  element('meeting-announcements').innerHTML = `
    <h3>Що оголосила НСЗУ ${formatDate(meeting.date)}</h3>
    <ol>${announcements.join('')}</ol>
    <p class="caveat">${escapeHtml(meeting.caveat)}.</p>`;

  const answers = site.answers
    .filter((answer) => answer.meeting === meeting.n)
    .sort((a, b) => a.order - b.order);
  element('meeting-questions-title').textContent = `Відповіді НСЗУ на зустрічі № ${meeting.n}: ${answers.length}`;
  element('meeting-answers').innerHTML = answers
    .map((answer) => answerCard(answer, null, relatedTo(answer)))
    .join('');
}

/* ---------- Спільне ---------- */

function renderStats() {
  const facilities = new Set(site.answers.map((answer) => answer.facility).filter(Boolean));
  const stats = [
    [site.meetings.length, 'зустрічей НСЗУ із закладами'],
    [site.answers.length, 'відповідей НСЗУ'],
    [facilities.size, 'закладів поставили питання'],
    [packageCounts().length, 'пакетів і напрямів у питаннях'],
  ];
  element('stats').innerHTML = stats
    .map(([value, label]) => `<div><strong>${value}</strong><span>${label}</span></div>`)
    .join('');
}

function showTab(tab) {
  state.tab = tab;
  element('tab-answers').hidden = tab !== 'answers';
  element('tab-official').hidden = tab !== 'official';
  element('tab-meetings').hidden = tab !== 'meetings';
  element('tab-ask').hidden = tab !== 'ask';
  element('tabs').querySelectorAll('button').forEach((button) => {
    const isActive = button.dataset.tab === tab;
    button.classList.toggle('is-active', isActive);
    button.setAttribute('aria-selected', String(isActive));
  });
  const inOfficial = tab === 'official';
  element('search-package').hidden = inOfficial;   // офіційні відповіді за пакетами не поділено
  element('search-text').placeholder = inOfficial ? OFFICIAL_PLACEHOLDER : ANSWERS_PLACEHOLDER;
  if (tab === 'answers') renderAnswers();
  else if (inOfficial) renderOfficial(state.query);
  else if (tab === 'meetings') renderMeeting();
}

function resetFilters() {
  Object.assign(state, { query: '', package: new Set(), topic: new Set(), meeting: new Set(), limit: PAGE_SIZE });
  element('search-text').value = '';
}

/**
 * Відкриває відповідь за ключем: скидає фільтри, прокручує до картки й підсвічує її.
 * Якщо відповідь згодом уточнено, відкриває чинну.
 */
function openAnswer(requestedKey, stems = null) {
  const answer = site.byKey.get(site.resolveKey(requestedKey));
  if (!answer) return;

  resetFilters();
  state.limit = Math.max(PAGE_SIZE, site.answers.indexOf(answer) + 10);   // щоб картка точно була на сторінці
  showTab('answers');

  let card = element('answer-list').querySelector(`[data-key="${CSS.escape(answer.key)}"]`);
  if (card && stems && stems.size) {
    // Відкрито з форми питання: у картці підсвічуємо слова, що збіглися з питанням закладу
    card.outerHTML = answerCard(answer, stems, relatedTo(answer));
    card = element('answer-list').querySelector(`[data-key="${CSS.escape(answer.key)}"]`);
  }
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('is-flash');
    setTimeout(() => card.classList.remove('is-flash'), 2500);
  }
  history.replaceState(null, '', `#i-${answer.key}`);
}

/** Копіює текст у буфер і на мить міняє підпис кнопки. */
async function copyWithFeedback(button, text) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = 'Скопійовано';
  } catch (error) {
    button.textContent = 'Не вдалося';
  }
  setTimeout(() => { button.textContent = label; }, 1400);
}

/** Один обробник на всі кнопки карток (data-open, data-copy, data-link). */
function onCardButtonClick(event) {
  const button = event.target.closest('[data-open], [data-copy], [data-link]');
  if (!button) return;

  if (button.dataset.open) {
    // Кнопка з підказки форми питання: передаємо слова питання, щоб підсвітити їх у картці
    const fromAsk = button.closest('#tab-ask');
    const stems = fromAsk ? new Set(stemsOf(element('ask-question').value)) : null;
    openAnswer(button.dataset.open, stems);
  } else if (button.dataset.copy) {
    copyWithFeedback(button, site.byKey.get(button.dataset.copy).answer);
  } else {
    const address = `${location.href.split('#')[0]}#i-${button.dataset.link}`;
    copyWithFeedback(button, address);
  }
}

function bindEvents() {
  element('tabs').querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });

  // Пошук: шукаємо під час набору, але не на кожну літеру
  let searchTimer = null;
  const search = () => {
    state.query = element('search-text').value;
    state.limit = PAGE_SIZE;
    showTab(state.tab === 'official' ? 'official' : 'answers');
  };
  element('search-text').addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(search, SEARCH_DELAY_MS);
  });
  element('search-form').addEventListener('submit', (event) => {
    event.preventDefault();
    clearTimeout(searchTimer);
    search();
  });
  element('search-package').addEventListener('change', () => {
    const value = element('search-package').value;
    state.package = new Set(value ? [value] : []);
    state.limit = PAGE_SIZE;
    showTab('answers');
  });
  document.querySelectorAll('[data-example]').forEach((button) => {
    button.addEventListener('click', () => {
      element('search-text').value = button.dataset.example;
      search();
    });
  });

  element('official-found-reset').addEventListener('click', () => {
    element('search-text').value = '';
    search();
  });
  element('report-go').addEventListener('click', downloadReport);
  element('report-bar').addEventListener('change', updateReportBar);
  element('reset-filters').addEventListener('click', () => {
    resetFilters();
    renderAnswers();
  });
  document.addEventListener('click', onCardButtonClick);
  window.addEventListener('hashchange', applyAddress);   // людина вставила в рядок адреси інше посилання
}

/** Адреса сторінки може вести на відповідь (#i-4-23) або на пошук (#q=…). */
function applyAddress() {
  let hash = '';
  try {
    hash = decodeURIComponent(location.hash.slice(1));
  } catch (error) {
    return;   // зіпсована адреса (обірваний %-код): показуємо сторінку як звичайно
  }
  if (hash.startsWith('i-')) {
    openAnswer(hash.slice(2));
  } else if (hash.startsWith('o-') && hasOfficial) {
    resetFilters();
    showTab('official');
    openOfficial(hash.slice(2));
  } else if (hash === 'official' && hasOfficial) {
    showTab('official');
  } else if (ASK_SHOWN && hash === 'ask') {
    showTab('ask');
  } else if (ASK_SHOWN && hash.startsWith('code=')) {
    showTab('ask');
    checkCode(hash.slice(5));
  } else if (hash.startsWith('q=')) {
    state.query = hash.slice(2);
    element('search-text').value = state.query;
    showTab('answers');
  }
}

async function start() {
  try {
    site = await loadSiteData();
  } catch (error) {
    element('answer-list').innerHTML = '<div class="empty">Не вдалося завантажити дані. Оновіть сторінку.</div>';
    return;
  }
  ranker = createRanker(site.answers);

  const official = await loadOfficial();
  if (official && official.groups.length) {
    hasOfficial = true;
    initOfficial(official, site);
    element('tab-official-button').hidden = false;
  }

  element('search-package').insertAdjacentHTML('beforeend', packageCounts()
    .map(([name, count]) => `<option value="${escapeHtml(name)}">${escapeHtml(packageLabel(name))} (${count})</option>`)
    .join(''));

  renderStats();
  if (ASK_SHOWN) {
    element('tab-ask-button').hidden = false;
    element('ask-demo').hidden = !IS_DEMO;
    initAsk(site, ranker, packageCounts(), topicCounts());
  }
  bindEvents();
  renderAnswers();
  applyAddress();
}

start();
