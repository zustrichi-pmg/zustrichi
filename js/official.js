/**
 * Вкладка «Офіційні відповіді»: зведені відповіді НСЗУ на типові питання зустрічей.
 *
 * Дані - data/official.json (збирає publish.py з ../official.json):
 *   { updated, draft, groups: [{ code, title, summary, issues: [{ id, q, answer, basis, status, keys }] }] }
 * status: nszu - НСЗУ вже відповідала на зустрічах; proposed - відповідь за текстом норми;
 *         open - відповідь готується (на сайт іде лише позначка й «що відомо зараз»).
 * keys - питання зустрічей, з яких зведено типове питання. Кнопка біля ключа відкриває
 * відповідь у вкладці «Відповіді» (якщо вона там є: проєкти відділу на сайт не йдуть).
 *
 * Посилання на типове питання: …/#o-P9-3.
 */
import { normalize } from './search.js?v=20261215a';
import { escapeHtml, formatDate } from './util.js?v=20261215a';

const element = (id) => document.getElementById(id);

const STATUS = {
  nszu: 'Відповідь НСЗУ',
  proposed: 'Відповідь НСЗУ',
  open: 'Відповідь готується',
};

const state = { group: '', query: '' };
let data = null;
let site = null;

/** Завантажує data/official.json. Немає файла - вкладки немає (null). */
export async function loadOfficial() {
  try {
    const response = await fetch('data/official.json', { cache: 'no-cache' });
    if (!response.ok) return null;
    const file = await response.json();
    for (const group of file.groups) {
      for (const issue of group.issues) {
        issue.group = group.code;
        issue.searchText = normalize([issue.q, issue.answer, issue.basis || '', group.title].join(' '));
      }
    }
    return file;
  } catch (error) {
    console.error('Не вдалося завантажити data/official.json', error);
    return null;
  }
}

/** Де питали: кнопки на відповіді зустрічей, які є на сайті. */
function askedAt(issue) {
  const meetings = new Map();   // номер зустрічі -> ключ першої відповіді на ній
  for (const key of issue.keys || []) {
    const answer = site.byKey.get(site.resolveKey(key));
    if (answer && !meetings.has(answer.meeting)) meetings.set(answer.meeting, answer);
  }
  const count = (issue.keys || []).length;
  const asked = `Питали ${count} ${count % 10 === 1 && count % 100 !== 11 ? 'раз'
    : [2, 3, 4].includes(count % 10) && ![12, 13, 14].includes(count % 100) ? 'рази' : 'разів'}`;
  if (!meetings.size) return `<div class="official-asked">${asked}.</div>`;
  const links = [...meetings.values()]
    .sort((a, b) => a.meeting - b.meeting)
    .map((answer) => `<button type="button" class="link-button" data-open="${escapeHtml(answer.key)}">№ ${answer.meeting}, ${formatDate(answer.date).slice(0, 5)}</button>`);
  return `<div class="official-asked">${asked}. Відповіді на зустрічах: ${links.join(', ')}</div>`;
}

function issueCard(issue) {
  const id = escapeHtml(issue.id);
  const isOpen = issue.status === 'open';
  return `
    <article class="answer official ${isOpen ? 'is-open' : ''}" id="o-${id}" data-official="${id}">
      <div class="answer-meta"><span class="badge">${STATUS[issue.status] || STATUS.nszu}</span></div>
      <p class="answer-question">${escapeHtml(issue.q)}</p>
      <p class="answer-text">${escapeHtml(issue.answer)}</p>
      ${issue.basis ? `<p class="official-basis"><b>Підстава:</b> ${escapeHtml(issue.basis)}</p>` : ''}
      ${askedAt(issue)}
      <div class="answer-actions">
        <button type="button" class="link-button" data-official-copy="${id}">Скопіювати відповідь</button>
        <button type="button" class="link-button" data-official-link="${id}">Посилання</button>
      </div>
    </article>`;
}

function render() {
  const groups = data.groups;
  const words = normalize(state.query).split(/\s+/).filter((word) => word.length > 1);
  const matches = (issue) => (!state.group || issue.group === state.group)
    && words.every((word) => issue.searchText.includes(word));

  element('official-groups').innerHTML = groups.map((group) => {
    const isActive = state.group === group.code;
    return `<button type="button" class="chip ${isActive ? 'is-active' : ''}" aria-pressed="${isActive}" data-group="${escapeHtml(group.code)}">
              ${escapeHtml(group.title)}<small>${group.issues.length}</small></button>`;
  }).join('');

  const blocks = groups.map((group) => {
    const issues = group.issues.filter(matches);
    if (!issues.length) return '';
    return `
      <section class="official-group">
        <h3>${escapeHtml(group.title)}</h3>
        ${group.summary && !words.length ? `<p class="official-summary">${escapeHtml(group.summary)}</p>` : ''}
        ${issues.map(issueCard).join('')}
      </section>`;
  }).join('');
  element('official-list').innerHTML = blocks || '<div class="empty">Нічого не знайдено. Спробуйте інші слова.</div>';
}

function findIssue(id) {
  for (const group of data.groups) {
    const issue = group.issues.find((item) => item.id === id);
    if (issue) return issue;
  }
  return null;
}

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

/** Відкриває типове питання за id (з адреси #o-…): скидає фільтри й прокручує до нього. */
export function openOfficial(id) {
  if (!data || !findIssue(id)) return false;
  state.group = '';
  state.query = '';
  element('official-search').value = '';
  render();
  const card = element(`o-${id}`);
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    card.classList.add('is-flash');
    setTimeout(() => card.classList.remove('is-flash'), 2500);
  }
  return true;
}

export function renderOfficial() {
  if (data) render();
}

/**
 * @param {object} officialData  результат loadOfficial()
 * @param {object} siteData      дані сайту (data.js) - щоб вести на відповіді зустрічей
 */
export function initOfficial(officialData, siteData) {
  data = officialData;
  site = siteData;
  const total = data.groups.reduce((sum, group) => sum + group.issues.length, 0);
  const word = total % 10 === 1 && total % 100 !== 11 ? 'типове питання'
    : [2, 3, 4].includes(total % 10) && ![12, 13, 14].includes(total % 100) ? 'типові питання' : 'типових питань';
  element('official-lead').textContent = `Зведені відповіді НСЗУ на ${total} ${word} закладів із зустрічей `
    + `щодо укладення договорів на 2027 рік, за темами. Стан на ${formatDate(data.updated)}.`;
  element('official-draft').hidden = !data.draft;

  element('official-groups').addEventListener('click', (event) => {
    const button = event.target.closest('[data-group]');
    if (!button) return;
    state.group = state.group === button.dataset.group ? '' : button.dataset.group;
    render();
  });
  let timer = null;
  element('official-search').addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.query = element('official-search').value; render(); }, 150);
  });
  element('official-list').addEventListener('click', (event) => {
    const copy = event.target.closest('[data-official-copy]');
    const link = event.target.closest('[data-official-link]');
    if (copy) copyWithFeedback(copy, findIssue(copy.dataset.officialCopy).answer);
    if (link) copyWithFeedback(link, `${location.href.split('#')[0]}#o-${link.dataset.officialLink}`);
  });
}
