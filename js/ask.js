/**
 * Вкладка «Поставити питання»: форма для закладу без облікового запису і перевірка відповіді за кодом.
 *
 * Як це працює:
 *   - заклад пише питання; поки він пише, під полем з'являються схожі відповіді, які вже є на сайті
 *     (часто питання вже ставили - тоді й надсилати не треба);
 *   - після надсилання заклад отримує код питання. За кодом він бачить стан і відповідь
 *     (функція бази question_status); коди зберігаються ще й у цьому браузері (localStorage);
 *   - бекенд (база чи демо) вантажиться лише тоді, коли людина відкрила вкладку: решта сайту
 *     працює без бази.
 *
 * Розмітка вкладки - в index.html (#tab-ask), тут лише поведінка.
 */
import { loadBackend } from './backend.js?v=20261208j';
import { highlight, stemsOf } from './search.js?v=20261208j';
import { escapeHtml, formatDate, packageLabel } from './util.js?v=20261208j';

const HINT_DELAY_MS = 400;     // пауза після останньої літери, перш ніж шукати схожі відповіді
const HINT_LIMIT = 3;
const HINT_MIN_SCORE = 0.3;
const HINT_TEXT_MAX = 220;     // довге питання в підказці обрізаємо: повне - у картці відповіді
const MY_CODES_KEY = 'zustrichi-my-questions';
const MY_CODES_MAX = 20;
const CODE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Стан питання - людською мовою. */
const STATUS_TEXT = {
  new: 'Отримано, чекає на розгляд',
  in_work: 'Опрацьовується',
  answered: 'Є відповідь',
  duplicate: 'Відповідь уже є на сайті',
  rejected: 'Не розглядається',
};

const element = (id) => document.getElementById(id);

let site;
let ranker;
let backendPromise = null;

const backend = () => {
  if (!backendPromise) backendPromise = loadBackend();
  return backendPromise;
};

/* ---------- Коди, збережені в цьому браузері ---------- */

/** Читає перелік із localStorage. Вміст сховища не вважаємо надійним: беремо лише записи очікуваного вигляду. */
function myCodes() {
  try {
    const list = JSON.parse(localStorage.getItem(MY_CODES_KEY));
    if (!Array.isArray(list)) return [];
    return list
      .filter((item) => item && CODE.test(item.code) && typeof item.text === 'string' && typeof item.date === 'string')
      .slice(0, MY_CODES_MAX);
  } catch (error) {
    return [];
  }
}

function rememberCode(code, question) {
  const list = [{ code, date: new Date().toISOString(), text: question.slice(0, 120) }, ...myCodes()];
  try {
    localStorage.setItem(MY_CODES_KEY, JSON.stringify(list.slice(0, MY_CODES_MAX)));
  } catch (error) {
    // приватний режим браузера: код лишається лише на екрані - тому й просимо його зберегти
  }
}

function renderMyCodes() {
  const list = myCodes();
  const box = element('ask-my-codes');
  box.hidden = !list.length;
  box.innerHTML = list.length ? `
    <h4>Ваші питання з цього браузера</h4>
    <ul>${list.map((item) => `
      <li><button type="button" class="link-button" data-check-code="${escapeHtml(item.code)}">
        ${formatDate(item.date)} · ${escapeHtml(item.text)}${item.text.length >= 120 ? '…' : ''}
      </button></li>`).join('')}
    </ul>` : '';
}

/* ---------- Підказка «відповідь уже є» ---------- */

const shorten = (text) => (text.length > HINT_TEXT_MAX ? `${text.slice(0, HINT_TEXT_MAX).replace(/\s+\S*$/, '')}…` : text);

function renderHint() {
  const text = element('ask-question').value;
  const stems = stemsOf(text);
  const box = element('ask-hint');
  if (stems.length < 3) {
    box.hidden = true;
    return;
  }
  const found = ranker.similar(stems, {
    minScore: HINT_MIN_SCORE,
    limit: HINT_LIMIT,
    package: element('ask-package').value,
  }).map((result) => result.answer);

  box.hidden = !found.length;
  if (!found.length) return;
  box.innerHTML = `
    <b>Можливо, відповідь уже є:</b>
    <ul>${found.map((answer) => `
      <li>
        <span>${highlight(shorten(answer.question), new Set(stems))}</span>
        <button type="button" class="link-button" data-open="${escapeHtml(answer.key)}">відкрити відповідь</button>
      </li>`).join('')}
    </ul>
    <small>Якщо це не те, що ви питаєте, надсилайте питання.</small>`;
}

/* ---------- Надсилання ---------- */

function readForm() {
  return {
    facilityName: element('ask-facility').value.trim(),
    edrpou: element('ask-edrpou').value.replace(/\D/g, ''),
    contactEmail: element('ask-email').value.trim(),
    package: element('ask-package').value,
    topic: element('ask-topic').value,
    question: element('ask-question').value.trim(),
    website: element('ask-website').value,   // поле-пастка: людина його не бачить і не заповнює
  };
}

/** Перевірка до надсилання - щоб людина не чекала відповіді бази на очевидну помилку. */
function validate(q) {
  if (q.facilityName.length < 3) return 'Вкажіть назву закладу';
  if (!/^\d{8}(\d{2})?$/.test(q.edrpou)) return 'Код ЄДРПОУ - 8 цифр (для ФОП - 10)';
  if (q.contactEmail && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(q.contactEmail)) return 'Перевірте адресу пошти';
  if (q.question.length < 10) return 'Питання надто коротке';
  if (q.question.length > 2000) return 'Питання задовге: до 2000 знаків';
  if (!element('ask-consent').checked) return 'Потрібна згода на обробку даних';
  return '';
}

async function submit(event) {
  event.preventDefault();
  const q = readForm();
  const message = element('ask-message');
  const problem = validate(q);
  if (problem) {
    message.textContent = problem;
    message.className = 'ask-message is-error';
    return;
  }

  const button = element('ask-submit');
  button.disabled = true;
  message.textContent = 'Надсилаємо…';
  message.className = 'ask-message';
  try {
    const code = await (await backend()).submitQuestion(q);
    rememberCode(code, q.question);
    element('ask-form').reset();
    element('ask-hint').hidden = true;
    updateCounter();
    message.textContent = '';
    showReceipt(code);
    renderMyCodes();
  } catch (error) {
    message.textContent = error.message || 'Не вдалося надіслати. Спробуйте ще раз';
    message.className = 'ask-message is-error';
  } finally {
    button.disabled = false;
  }
}

function showReceipt(code) {
  const box = element('ask-receipt');
  box.hidden = false;
  box.innerHTML = `
    <b>Питання надіслано.</b>
    <p>Код вашого питання - збережіть його, за ним ви побачите відповідь:</p>
    <div class="ask-code">
      <code>${escapeHtml(code)}</code>
      <button type="button" class="link-button" data-copy-text="${escapeHtml(code)}">скопіювати</button>
      <button type="button" class="link-button" data-check-code="${escapeHtml(code)}">перевірити стан</button>
    </div>
    <small>Код збережено й у цьому браузері. Відповідь з'явиться тут, за кодом; пошту, якщо ви її вказали,
      співробітники НСЗУ використають, щоб уточнити питання.</small>`;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/* ---------- Перевірка за кодом ---------- */

async function checkCode(rawCode) {
  const code = String(rawCode || '').trim();
  element('ask-code').value = code;
  const box = element('ask-status');
  box.hidden = false;
  if (!CODE.test(code)) {
    box.innerHTML = '<p class="is-error">Код має вигляд 8-4-4-4-12 знаків, наприклад 1a2b3c4d-…</p>';
    return;
  }
  box.innerHTML = '<p>Шукаємо…</p>';
  try {
    const status = await (await backend()).questionStatus(code);
    if (!status) {
      box.innerHTML = '<p class="is-error">Питання з таким кодом не знайдено.</p>';
      return;
    }
    const answer = status.answer
      ? `<div class="ask-answer"><b>Відповідь НСЗУ</b>${status.answeredAt ? ` · ${formatDate(status.answeredAt)}` : ''}
           <p>${escapeHtml(status.answer)}</p></div>`
      : '';
    const sameAs = status.answerRef && site.byKey.has(site.resolveKey(status.answerRef))
      ? `<button type="button" class="link-button" data-open="${escapeHtml(status.answerRef)}">відкрити відповідь на сайті</button>`
      : '';
    const about = [status.package ? packageLabel(status.package) : '', status.topic || ''].filter(Boolean).join(' · ');
    box.innerHTML = `
      <div class="ask-status-head">
        <span class="badge">${escapeHtml(STATUS_TEXT[status.status] || status.status)}</span>
        <small>надіслано ${formatDate(status.createdAt)}${about ? ` · ${escapeHtml(about)}` : ''}</small>
      </div>
      <p class="answer-question">${escapeHtml(status.question)}</p>
      ${answer}${sameAs}`;
    history.replaceState(null, '', `#code=${code}`);
  } catch (error) {
    box.innerHTML = `<p class="is-error">${escapeHtml(error.message || 'Не вдалося перевірити')}</p>`;
  }
}

/* ---------- Запуск ---------- */

function updateCounter() {
  element('ask-counter').textContent = `${element('ask-question').value.length} / 2000`;
}

function fillSelect(id, options) {
  element(id).insertAdjacentHTML('beforeend', options
    .map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`)
    .join(''));
}

/**
 * @param data      дані сайту (data.js)
 * @param answerRanker  оцінювач схожості (search.js)
 * @param packages  [[назва, кількість], …] - пакети, про які вже питали
 * @param topics    [[тема, кількість], …]
 */
export function initAsk(data, answerRanker, packages, topics) {
  site = data;
  ranker = answerRanker;

  fillSelect('ask-package', packages.map(([name]) => [name, packageLabel(name)]));
  fillSelect('ask-topic', topics.map(([topic]) => [topic, topic]));

  let hintTimer = null;
  element('ask-question').addEventListener('input', () => {
    updateCounter();
    clearTimeout(hintTimer);
    hintTimer = setTimeout(renderHint, HINT_DELAY_MS);
  });
  element('ask-package').addEventListener('change', renderHint);
  element('ask-form').addEventListener('submit', submit);
  element('ask-check').addEventListener('submit', (event) => {
    event.preventDefault();
    checkCode(element('ask-code').value);
  });

  // Кнопки, що з'являються в згенерованих блоках (data-open обробляє app.js)
  element('tab-ask').addEventListener('click', async (event) => {
    const check = event.target.closest('[data-check-code]');
    const copy = event.target.closest('[data-copy-text]');
    if (check) {
      checkCode(check.dataset.checkCode);
      element('ask-check').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else if (copy) {
      try {
        await navigator.clipboard.writeText(copy.dataset.copyText);
        copy.textContent = 'скопійовано';
      } catch (error) {
        copy.textContent = 'виділіть код і скопіюйте вручну';
      }
    }
  });

  updateCounter();
  renderMyCodes();
}

export { checkCode };
