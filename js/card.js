/**
 * Картка «питання - відповідь». Повертає HTML-рядок.
 *
 * Кнопки картки не мають власних обробників: вони позначені атрибутами
 * data-open / data-copy / data-link, а клік ловить один обробник на сторінці (app.js).
 */
import { ANSWER_STATUS } from './data.js?v=20261208a';
import { highlight } from './search.js?v=20261208a';
import { escapeHtml, formatDate, packageLabel } from './util.js?v=20261208a';

/** Рядок під позначкою: де й коли прозвучало питання. */
function whereAsked(answer) {
  const parts = [`Зустріч № ${answer.meeting}`, formatDate(answer.date)];
  if (answer.time) parts.push(answer.time);
  parts.push(answer.askedInChat ? 'чат' : 'голосом');
  return parts.join(' · ');
}

/** Згорнутий дослівний текст питання. */
function originalQuestion(answer, stems) {
  if (!answer.originalQuestion) return '';

  let source = answer.originalFromVoice
    ? 'Дослівно з автоматичних субтитрів Teams - можливі помилки розпізнавання мови.'
    : 'Дослівно з чату зустрічі.';
  if (answer.originalIsOneOfSeveral) {
    source += ' Запис зводить однакові питання кількох закладів; наведено одне з повідомлень.';
  }

  return `
    <details class="original">
      <summary>Оригінал питання</summary>
      <p>${highlight(answer.originalQuestion, stems)}</p>
      <small>${source} Імена людей прибрано.</small>
    </details>`;
}

/** Роз'яснення до відповіді: текст і посилання на норми. Посилання - лише https. */
function explanation(data) {
  if (!data) return '';
  const references = (data.refs || []).map((reference) => {
    const title = escapeHtml(reference.t);
    const isSafeUrl = /^https:\/\//.test(reference.url || '');
    return isSafeUrl
      ? `<li><a href="${escapeHtml(reference.url)}" target="_blank" rel="noopener">${title}</a></li>`
      : `<li>${title}</li>`;
  });
  if (!data.text && !references.length) return '';

  return `
    <div class="explanation">
      <b>Роз'яснення</b>
      ${data.text ? `<p>${escapeHtml(data.text)}</p>` : ''}
      ${references.length ? `<ul>${references.join('')}</ul>` : ''}
    </div>`;
}

/** Згорнутий перелік схожих питань з інших зустрічей. */
function relatedQuestions(related) {
  if (!related.length) return '';
  const rows = related.map((other) => `
      <li>
        <span>№ ${other.meeting} · ${formatDate(other.date)}:</span>
        ${escapeHtml(other.answer)}
        <button type="button" class="link-button" data-open="${escapeHtml(other.key)}">відкрити</button>
      </li>`);

  return `
    <details class="related">
      <summary>Схожі питання на інших зустрічах (${related.length})</summary>
      <ol>${rows.join('')}</ol>
    </details>`;
}

/**
 * @param {object}      answer   відповідь (див. data.js, toAnswer)
 * @param {Set<string>} stems    основи слів запиту для підсвічення; null - без підсвічення
 * @param {object[]}    related  схожі питання з інших зустрічей
 */
export function answerCard(answer, stems = null, related = []) {
  const key = escapeHtml(answer.key);
  const packages = answer.packages.map((name) => packageLabel(name).toLowerCase()).join(', ');
  const topic = escapeHtml(answer.topic) + (packages ? ` · ${escapeHtml(packages)}` : '');

  return `
    <article class="answer" data-key="${key}">
      <div class="answer-meta">
        <span class="badge">${ANSWER_STATUS[answer.status]}</span>
        <span>${escapeHtml(whereAsked(answer))}</span>
        ${answer.facility ? `<span class="facility">${highlight(answer.facility, stems)}</span>` : ''}
        <span>${topic}</span>
      </div>
      <p class="answer-question">${highlight(answer.question, stems)}</p>
      ${originalQuestion(answer, stems)}
      <p class="answer-text">${highlight(answer.answer, stems)}</p>
      ${explanation(answer.explanation)}
      <div class="answer-actions">
        <button type="button" class="link-button" data-copy="${key}">Скопіювати відповідь</button>
        <button type="button" class="link-button" data-link="${key}">Посилання</button>
      </div>
      ${relatedQuestions(related)}
    </article>`;
}
