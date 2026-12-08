/**
 * Вкладка «Питання»: питання закладів, проєкт відповіді, публікація, передача іншому підрозділу.
 *
 * Які питання бачить співробітник, вирішує база: свого підрозділу, адміністратор - усі.
 * Які дії доступні - теж база; тут кнопки лише ховаються або вимикаються для зручності.
 */
import { stemsOf } from '../search.js?v=20261208g';
import { escapeHtml, formatDate, packageLabel } from '../util.js?v=20261208g';
import { element, runAction } from './ui.js?v=20261208g';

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

export function setupQuestionsTab(context) {
  const { backend, me } = context;
  const canPublish = me.role !== 'expert';

  const state = {
    filter: 'open',
    unitId: '',        // лише для адміністратора: '' - усі підрозділи
    questions: [],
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
        <span>№ ${answer.meeting} · ${formatDate(answer.date)} · схожість ${Math.round(score * 100)}%:</span>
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
      .map((unit) => `<option value="${unit.id}" ${unit.id === selectedId ? 'selected' : ''}>${escapeHtml(unit.name)}</option>`)
      .join('');
  }

  function questionCard(question) {
    const status = STATUS[question.status];
    const isDone = FILTERS.done.statuses.includes(question.status);
    const lock = canPublish ? '' : 'disabled';

    const meta = [
      `№ ${question.id} · ${formatDate(question.createdAt)}`,
      question.package ? packageLabel(question.package).toLowerCase() : '',
      question.topic || '',
      `ЄДРПОУ ${question.edrpou}`,
      question.contactEmail || '',
    ].filter(Boolean);

    const statusOptions = ['answered', 'duplicate', 'rejected', 'in_work', 'new']
      .map((value) => `<option value="${value}" ${value === question.status ? 'selected' : ''}>${STATUS[value].label}</option>`)
      .join('');

    return `
      <article class="question ${isDone ? 'is-done' : ''}" data-id="${question.id}">
        <div class="answer-meta">
          <span class="badge ${status.badge}">${status.label}</span>
          <span class="facility">${escapeHtml(question.facilityName)}</span>
          ${meta.map((part) => `<span>${escapeHtml(part)}</span>`).join('')}
        </div>

        <label class="field">
          <span>Питання${canPublish ? ' (перед публікацією для всіх приберіть прізвища)' : ''}</span>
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
              <select data-field="status" ${lock}>${statusOptions}</select>
            </label>
            <label class="checkbox">
              <input type="checkbox" data-field="is-public" ${question.isPublic ? 'checked' : ''} ${lock}>
              Показати відповідь усім (без назви закладу)
            </label>
            <button type="button" class="button is-primary" data-action="publish" ${lock}>Опублікувати</button>
            ${canPublish ? '' : '<p class="hint">Публікує керівник підрозділу.</p>'}
          </div>
        </div>

        <div class="question-reassign">
          Не ваш напрям?
          <select data-field="unit">${unitOptions(question.unitId)}</select>
          <button type="button" class="link-button" data-action="reassign">Передати підрозділу</button>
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

    card.querySelector('[data-action="publish"]').addEventListener('click', async () => {
      const published = await runAction(message, () => backend.publishAnswer(questionId, {
        question: field('question').value,
        answer: field('answer').value,
        answerRef: field('answer-ref').value,
        status: field('status').value,
        isPublic: field('is-public').checked,
      }), 'Опубліковано');
      if (published) refresh();
    });

    card.querySelector('[data-action="reassign"]').addEventListener('click', async () => {
      const unitId = Number(field('unit').value);
      if (unitId === question.unitId) return;
      const moved = await runAction(message, () => backend.reassignQuestion(questionId, unitId), 'Передано');
      if (moved) refresh();
    });

    // «Це та сама відповідь»: підставляє відповідь із зустрічі й ставить статус «Відповідь уже була»
    card.querySelectorAll('[data-duplicate]').forEach((button) => {
      button.addEventListener('click', () => {
        const answer = context.answersByKey.get(button.dataset.duplicate);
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

  function render() {
    renderFilter();
    const shown = state.questions.filter((question) => matches(question, state.filter));
    const list = element('question-list');
    list.innerHTML = shown.length
      ? shown.map(questionCard).join('')
      : '<div class="empty">Питань немає.</div>';
    list.querySelectorAll('.question').forEach(bindCard);
  }

  async function refresh() {
    try {
      state.questions = await backend.listQuestions();
    } catch (error) {
      element('question-list').innerHTML = `<div class="empty">Не вдалося завантажити питання: ${escapeHtml(error.message)}</div>`;
      return;
    }
    if (me.role === 'admin') {
      element('unit-filter').innerHTML = `<option value="">усі</option>${unitOptions(Number(state.unitId), false)}`;
      element('unit-filter').value = state.unitId;
    }
    render();
  }

  /* ---------- Запуск ---------- */

  if (me.role === 'admin') {
    element('unit-filter-box').hidden = false;
    element('unit-filter').addEventListener('change', () => {
      state.unitId = element('unit-filter').value;
      render();
    });
  }
  element('refresh-questions').addEventListener('click', refresh);
  refresh();

  return { refresh };
}
