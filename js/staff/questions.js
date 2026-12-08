/**
 * Вкладка «Питання»: питання закладів, проєкт відповіді, публікація, передача іншому підрозділу.
 *
 * Які питання бачить співробітник, вирішує база: свого підрозділу, адміністратор - усі.
 * Які дії доступні - теж база; тут кнопки лише ховаються або вимикаються для зручності.
 */
import { stemsOf } from '../search.js?v=20261208j';
import { escapeHtml, formatDate, packageLabel } from '../util.js?v=20261208j';
import { element, runAction, showMessage } from './ui.js?v=20261208j';

const STATUS = {
  new: { label: 'Нове', badge: 'is-new' },
  in_work: { label: 'У роботі', badge: 'is-work' },
  answered: { label: 'Відповідь надано', badge: '' },
  duplicate: { label: 'Відповідь уже була', badge: '' },
  rejected: { label: 'Не розглядається', badge: 'is-rejected' },
};

const FILTERS = {
  open: { label: 'Нові й у роботі', statuses: ['new', 'in_work'] },
  done: { label: 'Опрацьовані', statuses: ['answered', 'duplicate', 'rejected'] },
  all: { label: 'Усі', statuses: null },
};

const SIMILAR_SHOWN = 3;   // скільки схожих відповідей із зустрічей показати під питанням

// Поля картки, які співробітник заповнює руками. Їх не можна губити, коли перелік перемальовується.
const EDITABLE = ['question', 'draft', 'note', 'answer', 'answer-ref', 'status'];

export function setupQuestionsTab(context) {
  const { backend, me } = context;
  const canPublish = me.role !== 'expert';

  const state = {
    filter: 'open',
    unitId: '',        // лише для адміністратора: '' - усі підрозділи
    questions: [],
    doneTruncated: false,   // опрацьованих питань у базі більше, ніж показано
  };

  /* ---------- Розмітка картки ---------- */

  /** Схожі відповіді із зустрічей: можливо, на питання вже відповідали. */
  function similarAnswers(question) {
    if (!context.ranker) return '';
    const similar = context.ranker.similar(stemsOf(question.question), {
      package: question.package || '',
      limit: SIMILAR_SHOWN,
    });
    if (!similar.length) return '';

    const rows = similar.map(({ answer, score }) => `
      <li>
        <span>№ ${escapeHtml(answer.meeting)} · ${formatDate(answer.date)} · схожість ${Math.round(score * 100)}%:</span>
        ${escapeHtml(answer.answer)}
        ${canPublish ? `<button type="button" class="link-button" data-duplicate="${escapeHtml(answer.key)}">це та сама відповідь</button>` : ''}
      </li>`);
    return `
      <details class="related" open>
        <summary>Схожі відповіді на зустрічах (${similar.length})</summary>
        <ol>${rows.join('')}</ol>
      </details>`;
  }

  function unitOptions(selectedId, onlyActive = true) {
    return context.units
      .filter((unit) => !onlyActive || unit.isActive || unit.id === selectedId)
      .map((unit) => `<option value="${Number(unit.id)}" ${unit.id === selectedId ? 'selected' : ''}>${escapeHtml(unit.name)}</option>`)
      .join('');
  }

  function questionCard(question) {
    const status = STATUS[question.status] || { label: question.status, badge: '' };
    const isDone = FILTERS.done.statuses.includes(question.status);
    const lock = canPublish ? '' : 'disabled';

    const meta = [
      `№ ${Number(question.id)} · ${formatDate(question.createdAt)}`,
      question.package ? packageLabel(question.package).toLowerCase() : '',
      question.topic || '',
      `ЄДРПОУ ${question.edrpou}`,
      question.contactEmail || '',
    ].filter(Boolean);

    const statusOptions = ['answered', 'duplicate', 'rejected', 'in_work', 'new']
      .map((value) => `<option value="${value}" ${value === question.status ? 'selected' : ''}>${STATUS[value].label}</option>`)
      .join('');

    return `
      <article class="question ${isDone ? 'is-done' : ''}" data-id="${Number(question.id)}">
        <div class="answer-meta">
          <span class="badge ${status.badge}">${escapeHtml(status.label)}</span>
          <span class="facility">${escapeHtml(question.facilityName)}</span>
          ${meta.map((part) => `<span>${escapeHtml(part)}</span>`).join('')}
        </div>

        <label class="field">
          <span>Питання${canPublish ? ' (можна прибрати прізвища; оригінал зберігається в базі)' : ''}</span>
          <textarea data-field="question" ${lock}>${escapeHtml(question.question)}</textarea>
        </label>

        ${similarAnswers(question)}

        <div class="question-work">
          <div>
            <label class="field">
              <span>Проєкт відповіді (заклад не бачить)</span>
              <textarea data-field="draft">${escapeHtml(question.draft)}</textarea>
            </label>
            <label class="field">
              <span>Примітка для колег</span>
              <input data-field="note" value="${escapeHtml(question.note)}">
            </label>
            <button type="button" class="button" data-action="save-draft">Зберегти проєкт</button>
          </div>

          <div>
            <label class="field">
              <span>Відповідь НСЗУ (її побачить заклад)</span>
              <textarea data-field="answer" ${lock}>${escapeHtml(question.answer || '')}</textarea>
            </label>
            <input type="hidden" data-field="answer-ref" value="${escapeHtml(question.answerRef || '')}">
            <label class="field">
              <span>Статус</span>
              <select data-field="status" data-loaded="${escapeHtml(question.status)}" ${lock}>${statusOptions}</select>
            </label>
            <button type="button" class="button is-primary" data-action="publish" ${lock}>Зберегти рішення</button>
            <p class="hint">${canPublish
    ? 'Заклад побачить відповідь за своїм кодом, щойно статус стане «Відповідь надано», «Відповідь уже була» або «Не розглядається».'
    : 'Рішення ухвалює керівник підрозділу.'}</p>
          </div>
        </div>

        <div class="question-reassign">
          Не ваш напрям?
          <select data-field="unit">${unitOptions(question.unitId)}</select>
          <button type="button" class="link-button" data-action="reassign">Передати підрозділу</button>
          ${me.role === 'admin' ? '<button type="button" class="link-button is-danger" data-action="delete">Видалити питання</button>' : ''}
        </div>
        <p class="message" data-field="message" role="status"></p>
      </article>`;
  }

  /* ---------- Дії в картці ---------- */

  function bindCard(card) {
    const questionId = Number(card.dataset.id);
    const question = state.questions.find((item) => item.id === questionId);
    const field = (name) => card.querySelector(`[data-field="${name}"]`);
    const message = field('message');

    card.querySelector('[data-action="save-draft"]').addEventListener('click', async () => {
      const saved = await runAction(message, async () => {
        await backend.saveDraft(questionId, field('draft').value, field('note').value);
        if (question.status === 'new') await backend.takeInWork(questionId);
      }, 'Проєкт збережено');
      if (saved && question.status === 'new') refresh();   // статус змінився на «У роботі»
    });

    card.querySelector('[data-action="delete"]')?.addEventListener('click', async () => {
      const sure = window.confirm(`Видалити питання № ${questionId} назавжди?\n\n`
        + 'Це для спаму або помилково надісланих персональних даних. Повернути питання буде неможливо.');
      if (!sure) return;
      const deleted = await runAction(message, () => backend.deleteQuestion(questionId), 'Видалено');
      if (deleted) refresh({ forget: questionId, notice: 'Видалено' });
    });

    card.querySelector('[data-action="publish"]').addEventListener('click', async () => {
      const status = field('status').value;
      const isFinal = FILTERS.done.statuses.includes(status);
      const done = isFinal ? 'Збережено: заклад бачить відповідь за кодом' : 'Збережено. Заклад відповіді ще не бачить';
      const published = await runAction(message, () => backend.publishAnswer(questionId, {
        question: field('question').value,
        answer: field('answer').value,
        answerRef: field('answer-ref').value,
        status,
        // «Показати всім на сайті» вмикається окремо, коли буде узгоджено порядок публікації (README)
        isPublic: question.isPublic && isFinal,
      }, question.updatedAt), done);
      if (published) refresh({ forget: questionId, notice: done });
    });

    card.querySelector('[data-action="reassign"]').addEventListener('click', async () => {
      const unitId = Number(field('unit').value);
      if (unitId === question.unitId) return;
      const moved = await runAction(message, () => backend.reassignQuestion(questionId, unitId), 'Передано');
      if (moved) refresh({ forget: questionId, notice: 'Передано' });
    });

    // «Це та сама відповідь»: підставляє відповідь із зустрічі й ставить статус «Відповідь уже була»
    card.querySelectorAll('[data-duplicate]').forEach((button) => {
      button.addEventListener('click', () => {
        const answer = context.answersByKey.get(button.dataset.duplicate);
        if (!answer) return;
        field('answer').value = `Відповідь НСЗУ на зустрічі ${formatDate(answer.date)}: ${answer.answer}`;
        field('answer-ref').value = answer.key;
        field('status').value = 'duplicate';
      });
    });
  }

  /* ---------- Перелік ---------- */

  function renderFilter() {
    const container = element('question-filter');
    container.innerHTML = Object.entries(FILTERS).map(([key, filter]) => {
      const count = state.questions.filter((question) => matches(question, key)).length;
      return `<button type="button" class="chip ${key === state.filter ? 'is-active' : ''}" data-filter="${key}">
                ${filter.label}<small>${count}</small>
              </button>`;
    }).join('');
    container.querySelectorAll('button').forEach((button) => {
      button.addEventListener('click', () => {
        state.filter = button.dataset.filter;
        render();
      });
    });
  }

  function matches(question, filterKey) {
    const statuses = FILTERS[filterKey].statuses;
    if (statuses && !statuses.includes(question.status)) return false;
    if (state.unitId && question.unitId !== Number(state.unitId)) return false;
    return true;
  }

  /**
   * Те, що співробітник надрукував і ще не зберіг: номер питання → { поле: значення }.
   * Перелік перемальовується цілком (фільтр, «Оновити», збереження сусідньої картки),
   * і без цього незбережений текст зникав би.
   */
  function unsavedInput() {
    const unsaved = new Map();
    element('question-list').querySelectorAll('.question').forEach((card) => {
      const changed = {};
      for (const name of EDITABLE) {
        const input = card.querySelector(`[data-field="${name}"]`);
        if (!input) continue;
        // значення, з яким поле намальовано: у списку вибору - data-loaded, в інших - defaultValue
        const loaded = input.tagName === 'SELECT' ? input.dataset.loaded : input.defaultValue;
        if (input.value !== loaded) changed[name] = input.value;
      }
      if (Object.keys(changed).length) unsaved.set(Number(card.dataset.id), changed);
    });
    return unsaved;
  }

  function restoreInput(unsaved) {
    element('question-list').querySelectorAll('.question').forEach((card) => {
      const changed = unsaved.get(Number(card.dataset.id));
      if (!changed) return;
      for (const [name, value] of Object.entries(changed)) {
        card.querySelector(`[data-field="${name}"]`).value = value;
      }
      showMessage(card.querySelector('[data-field="message"]'), 'Є незбережені зміни', true);
    });
  }

  /**
   * @param {number} [forget]  номер питання, чиї поля щойно збережено: їх беремо з бази
   * @param {string} [notice]  що сказати про це питання після перемальовування
   */
  function render({ forget, notice } = {}) {
    const unsaved = unsavedInput();
    unsaved.delete(forget);
    // Картка з незбереженим текстом лишається на екрані, навіть якщо фільтр її вже не показує
    const shown = state.questions.filter((question) => matches(question, state.filter) || unsaved.has(question.id));

    renderFilter();
    const list = element('question-list');
    list.innerHTML = (shown.length ? shown.map(questionCard).join('') : '<div class="empty">Питань немає.</div>')
      + (state.doneTruncated && state.filter !== 'open'
        ? '<p class="hint">Показано останні опрацьовані питання. Давніші зберігаються в базі.</p>' : '');
    list.querySelectorAll('.question').forEach(bindCard);
    restoreInput(unsaved);

    // Картку щойно перемальовано, тож повідомлення про збережене пишемо заново:
    // у картці, а якщо питання пішло з цього переліку - над переліком
    if (notice) {
      const card = list.querySelector(`.question[data-id="${Number(forget)}"]`);
      if (card) showMessage(card.querySelector('[data-field="message"]'), notice);
      else showMessage(element('questions-message'), `Питання № ${Number(forget)}: ${notice}`);
    }
  }

  async function refresh(options = {}) {
    try {
      const loaded = await backend.listQuestions();
      state.questions = loaded.questions;
      state.doneTruncated = loaded.doneTruncated;
    } catch (error) {
      // Перелік на екрані не чіпаємо: у ньому може бути незбережений текст
      showMessage(element('questions-message'), `Не вдалося оновити перелік: ${error.message}`, true);
      return;
    }
    showMessage(element('questions-message'), '');
    if (me.role === 'admin') {
      element('unit-filter').innerHTML = `<option value="">усі</option>${unitOptions(Number(state.unitId), false)}`;
      element('unit-filter').value = state.unitId;
    }
    render(options);
  }

  /* ---------- Запуск ---------- */

  if (me.role === 'admin') {
    element('unit-filter-box').hidden = false;
    element('unit-filter').addEventListener('change', () => {
      state.unitId = element('unit-filter').value;
      render();
    });
  }
  element('refresh-questions').addEventListener('click', () => refresh());
  refresh();

  return { refresh };
}
