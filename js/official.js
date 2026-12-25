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
 * Посилання на типове питання: …/#o-P9-3, на тему: …/#og-P9.
 *
 * Пошук - спільне поле в шапці сайту: app.js передає запит у renderOfficial(query).
 *
 * Навігація: зліва зміст (теми згортаються, у темі - короткі назви питань), він липкий і позначає,
 * що зараз на екрані. До 980 px зміст згорнуто в кнопку над списком.
 * Згортання: клік на питання ховає/показує відповідь, клік на назву теми - усю тему;
 * перемикач «Лише питання / З відповідями / Згорнути все» - усе разом. Перехід зі змісту розгортає потрібне.
 * «Документ за напрямами» - вибрані теми одним .docx (vendor/pmg-docx.js на ZIP з vendor/pmg-xlsx.js).
 */
import { findAnswers, normalize } from './search.js?v=20261215a';
import { escapeHtml, formatDate } from './util.js?v=20261215a';

const element = (id) => document.getElementById(id);

const STATUS = {
  nszu: 'Відповідь НСЗУ',
  proposed: 'Відповідь НСЗУ',
  open: 'Відповідь готується',
};

// open - розгорнуті теми змісту; folded - згорнуті картки (видно лише питання); foldedGroups - згорнуті теми списку
// found - знайдені питання (Set) або null, коли запиту немає
const state = { query: '', found: null, note: '', open: new Set(), folded: new Set(), foldedGroups: new Set() };
let data = null;
let site = null;

/** Завантажує data/official.json. Немає файла - вкладки немає (null). */
export async function loadOfficial() {
  try {
    const response = await fetch('data/official.json', { cache: 'no-cache' });
    if (!response.ok) return null;
    const file = await response.json();
    let order = 0;
    for (const group of file.groups) {
      for (const issue of group.issues) {
        issue.group = group.code;
        issue.order = order++;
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
  const folded = state.folded.has(issue.id);
  return `
    <article class="answer official ${isOpen ? 'is-open' : ''} ${folded ? 'is-folded' : ''}" id="o-${id}" data-official="${id}">
      <div class="answer-meta"><span class="badge">${STATUS[issue.status] || STATUS.nszu}</span></div>
      <button type="button" class="official-fold answer-question" data-fold="${id}" aria-expanded="${!folded}"
              title="Згорнути або розгорнути відповідь">${escapeHtml(issue.q)}</button>
      <div class="official-body" ${folded ? 'hidden' : ''}>
        <p class="answer-text">${escapeHtml(issue.answer)}</p>
        ${issue.basis ? `<p class="official-basis"><b>Підстава:</b> ${escapeHtml(issue.basis)}</p>` : ''}
        ${askedAt(issue)}
        <div class="answer-actions">
          <button type="button" class="link-button" data-official-copy="${id}">Скопіювати відповідь</button>
          <button type="button" class="link-button" data-official-link="${id}">Посилання</button>
        </div>
      </div>
    </article>`;
}

/** Коротка назва питання для змісту: до ~100 знаків, по межі слова. */
function shortTitle(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= 100) return clean;
  const cut = clean.slice(0, 100);
  return cut.slice(0, cut.lastIndexOf(' ') > 60 ? cut.lastIndexOf(' ') : 100).replace(/[,;:(\s]+$/, '') + '…';
}

/** Зміст: теми (згортаються) і питання в них. Показує лише те, що лишилось після пошуку. */
function renderToc(groups, matches, words) {
  const total = groups.reduce((sum, group) => sum + group.issues.filter(matches).length, 0);
  const items = groups.map((group) => {
    const issues = group.issues.filter(matches);
    if (!issues.length) return '';
    const code = escapeHtml(group.code);
    const isOpen = words.length > 0 || state.open.has(group.code);
    return `
      <li class="toc-group ${isOpen ? 'is-open' : ''}" data-toc-group="${code}">
        <div class="toc-head">
          <button type="button" class="toc-toggle" data-toggle="${code}" aria-expanded="${isOpen}"
                  aria-label="${isOpen ? 'Згорнути' : 'Розгорнути'} тему"></button>
          <a href="#og-${code}" class="toc-title" data-jump-group="${code}">${escapeHtml(group.title)}</a>
          <span class="toc-count">${issues.length}</span>
        </div>
        <ol class="toc-issues" ${isOpen ? '' : 'hidden'}>
          ${issues.map((issue) => `<li><a href="#o-${escapeHtml(issue.id)}" data-jump="${escapeHtml(issue.id)}"
              class="${issue.status === 'open' ? 'is-open-issue' : ''}">${escapeHtml(shortTitle(issue.q))}</a></li>`).join('')}
        </ol>
      </li>`;
  }).join('');
  element('official-toc').innerHTML = `
    <button type="button" class="toc-mobile-toggle" data-toc-mobile aria-expanded="false">
      Зміст: ${total} ${total % 10 === 1 && total % 100 !== 11 ? 'питання' : [2, 3, 4].includes(total % 10) && ![12, 13, 14].includes(total % 100) ? 'питання' : 'питань'} за темами</button>
    <div class="toc-body">
      <div class="toc-tools">
        <button type="button" class="link-button" data-toc-all="open">Розгорнути все</button>
        <button type="button" class="link-button" data-toc-all="close">Згорнути все</button>
      </div>
      <ol class="toc-groups">${items || '<li class="toc-empty">Нічого не знайдено</li>'}</ol>
    </div>`;
}

/**
 * Знаходить питання за запитом: і за частиною слова («гастро»), і за словами в іншому відмінку чи порядку.
 * Схожі варіанти (з приміткою модуля пошуку) - лише коли буквального збігу немає.
 */
function setQuery(query) {
  state.query = query.trim();
  state.note = '';
  const words = wordsOf(state.query);
  if (!words.length) {
    state.found = null;
    return;
  }
  // Пошук щойно почався: згортаємо панель Word, щоб знайдене було одразу під полем
  if (!state.found) element('official-export').open = false;
  const issues = data.groups.flatMap((group) => group.issues);
  const literal = issues.filter((issue) => words.every((word) => issue.searchText.includes(word)));
  const { found, note } = findAnswers(issues, state.query, { similar: () => [] }, '');
  if (literal.length && note) {
    state.found = new Set(literal);
  } else {
    state.found = new Set([...literal, ...found]);
    state.note = note;
  }
}

const wordsOf = (query) => normalize(query).split(/\s+/).filter((word) => word.length > 1);
const matches = (issue) => !state.found || state.found.has(issue);

function renderFound() {
  element('official-found').hidden = !state.found;
  if (!state.found) return;
  element('official-found-count').textContent = `За запитом «${state.query}» знайдено питань: ${state.found.size}`;
  element('official-found-note').textContent = state.note;
}

function render() {
  const groups = data.groups;
  const words = state.found ? wordsOf(state.query) : [];

  renderFound();
  renderToc(groups, matches, words);

  const blocks = groups.map((group) => {
    const issues = group.issues.filter(matches);
    if (!issues.length) return '';
    const code = escapeHtml(group.code);
    return `
      <section class="official-group ${state.foldedGroups.has(group.code) ? 'is-group-folded' : ''}" id="og-${code}" data-group-section="${code}">
        <h3><button type="button" class="official-group-fold" data-fold-group="${code}"
                    aria-expanded="${!state.foldedGroups.has(group.code)}">${escapeHtml(group.title)}</button> <small>${issues.length}</small>
          <button type="button" class="official-dl" data-dl-group="${code}" title="Завантажити цю тему документом Word">⬇ .docx</button>
          <button type="button" class="link-button official-to-toc" data-to-toc>↑ Зміст</button></h3>
        ${group.summary && !words.length && !state.foldedGroups.has(group.code) ? `<p class="official-summary">${escapeHtml(group.summary)}</p>` : ''}
        <div class="official-group-body" ${state.foldedGroups.has(group.code) ? 'hidden' : ''}>
          ${issues.map(issueCard).join('')}
        </div>
      </section>`;
  }).join('');
  element('official-list').innerHTML = blocks || '<div class="empty">Нічого не знайдено. Спробуйте інші слова.</div>';
  observeCurrent();
}

/* ---------- Навігація: перехід, поточне місце, мобільний зміст ---------- */

let observer = null;

/** Позначає в змісті тему й питання, які зараз на екрані. */
function markCurrent(id) {
  const toc = element('official-toc');
  toc.querySelectorAll('.is-current').forEach((node) => node.classList.remove('is-current'));
  const card = element(`o-${id}`);
  if (!card) return;
  const groupCode = card.closest('[data-group-section]').dataset.groupSection;
  const group = toc.querySelector(`[data-toc-group="${CSS.escape(groupCode)}"]`);
  if (group) group.classList.add('is-current');
  const link = toc.querySelector(`[data-jump="${CSS.escape(id)}"]`);
  if (link && !link.closest('[hidden]')) {
    link.classList.add('is-current');
    // тримати поточне питання видимим у змісті, не рухаючи сторінку
    const body = toc.querySelector('.toc-body');
    const top = link.offsetTop - body.offsetTop;
    if (top < body.scrollTop || top > body.scrollTop + body.clientHeight - 40) body.scrollTop = top - body.clientHeight / 3;
  }
}

function observeCurrent() {
  if (observer) observer.disconnect();
  if (!('IntersectionObserver' in window)) return;
  const visible = new Map();
  observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.set(entry.target.dataset.official, entry.boundingClientRect.top);
      else visible.delete(entry.target.dataset.official);
    }
    const first = [...visible.entries()].sort((a, b) => a[1] - b[1])[0];
    if (first) markCurrent(first[0]);
  }, { rootMargin: '-20% 0px -60% 0px' });
  element('official-list').querySelectorAll('[data-official]').forEach((card) => observer.observe(card));
}

function setMobileToc(open) {
  const toc = element('official-toc');
  toc.classList.toggle('is-mobile-open', open);
  const toggle = toc.querySelector('[data-toc-mobile]');
  if (toggle) toggle.setAttribute('aria-expanded', String(open));
}

function jumpTo(target, flash) {
  if (!target) return;
  setMobileToc(false);
  target.scrollIntoView({ block: 'start' });   // без анімації: стрибок через десятки тисяч пікселів
  if (flash) {
    target.classList.add('is-flash');
    setTimeout(() => target.classList.remove('is-flash'), 2000);
  }
}

/* ---------- Згортання: картка, тема, усе ---------- */

function setCardFolded(id, folded) {
  if (folded) state.folded.add(id); else state.folded.delete(id);
  const card = element(`o-${id}`);
  if (!card) return;
  card.classList.toggle('is-folded', folded);
  card.querySelector('.official-body').hidden = folded;
  card.querySelector('[data-fold]').setAttribute('aria-expanded', String(!folded));
}

function setGroupFolded(code, folded) {
  if (folded) state.foldedGroups.add(code); else state.foldedGroups.delete(code);
  const section = element(`og-${code}`);
  if (!section) return;
  section.classList.toggle('is-group-folded', folded);
  section.querySelector('.official-group-body').hidden = folded;
  const summary = section.querySelector('.official-summary');
  if (summary) summary.hidden = folded;
  section.querySelector('[data-fold-group]').setAttribute('aria-expanded', String(!folded));
}

/** answers - розгорнути все; questions - лише питання; all - «Згорнути все»: лише назви тем, зміст теж згорнуто. */
function foldAll(mode) {
  state.folded = new Set(mode === 'answers' ? [] : data.groups.flatMap((group) => group.issues.map((issue) => issue.id)));
  state.foldedGroups = new Set(mode === 'all' ? data.groups.map((group) => group.code) : []);
  if (mode === 'all') state.open = new Set();
  render();
  element('official-fold-all').querySelectorAll('[data-fold-all]').forEach((button) =>
    button.setAttribute('aria-pressed', String(button.dataset.foldAll === mode)));
  if (mode === 'all') element('tab-official').scrollIntoView({ block: 'start' });
}

/* ---------- Документ за вибраними напрямами (.docx, vendor/pmg-docx.js) ---------- */
const exportState = { groups: new Set() };

function exportIssues() {
  const onlyNow = element('official-exp-filter').checked;
  return data.groups.filter((group) => exportState.groups.has(group.code))
    .flatMap((group) => group.issues)
    .filter((issue) => !onlyNow || matches(issue));
}

function renderExport() {
  element('official-exp-groups').innerHTML = data.groups.map((group) =>
    `<label><input type="checkbox" data-exp-group="${escapeHtml(group.code)}"${exportState.groups.has(group.code) ? ' checked' : ''}>
      <span>${escapeHtml(group.title)} <small>${group.issues.length}</small></span></label>`).join('');
  updateExportInfo();
}

function updateExportInfo() {
  const count = exportIssues().length;
  element('official-exp-info').textContent = exportState.groups.size
    ? `Напрямів: ${exportState.groups.size}, питань у документі: ${count}`
    : 'Позначте хоча б один напрям';
  element('official-exp-go').disabled = !count;
  element('official-exp-basis').disabled = !element('official-exp-answers').checked;
}

function exportBlocks(list) {
  const withAnswers = element('official-exp-answers').checked;
  const withBasis = withAnswers && element('official-exp-basis').checked;
  const groups = data.groups.filter((group) => list.some((issue) => issue.group === group.code));
  const blocks = [
    { style: 'title', text: withAnswers ? 'Відповіді НСЗУ на типові питання закладів охорони здоров\'я' : 'Типові питання закладів охорони здоров\'я' },
    { style: 'note', text: `Зустрічі щодо укладення договорів на 2027 рік. Стан на ${formatDate(data.updated)}. `
      + `Напрямів: ${groups.length}, питань: ${list.length}.${data.draft ? ' Проєкт: відповіді ще не погоджені й можуть змінитися.' : ''}` },
  ];
  if (groups.length > 1) {
    blocks.push({ style: 'h2', text: 'Напрями' });
    groups.forEach((group, gi) => blocks.push({ style: 'p', text: `${gi + 1}. ${group.title}` }));
  }
  groups.forEach((group, gi) => {
    blocks.push({ style: 'h1', text: `${gi + 1}. ${group.title}` });
    list.filter((issue) => issue.group === group.code).forEach((issue, qi) => {
      blocks.push({ style: 'h2', text: `${gi + 1}.${qi + 1}. ${issue.q}` });
      if (!withAnswers) return;
      if (issue.status === 'open') blocks.push({ style: 'note', text: STATUS.open });
      blocks.push({ style: 'p', indent: true, text: issue.answer });
      if (withBasis && issue.basis) blocks.push({ style: 'p', indent: true, runs: [{ text: 'Підстава. ', bold: true }, { text: issue.basis }] });
    });
  });
  blocks.push({ style: 'note', text: `Джерело: ${location.href.split('#')[0]}#official` });
  return blocks;
}

function downloadDocx(list, codes) {
  if (!list.length || !window.PMG_DOCX) return '';
  return window.PMG_DOCX.download({
    filename: 'vidpovidi_NSZU_2027_' + (codes.length === data.groups.length ? 'usi' : codes.join('-')),
    blocks: exportBlocks(list),
  });
}

function initExport() {
  const box = element('official-export');
  box.addEventListener('change', (event) => {
    const input = event.target.closest('[data-exp-group]');
    if (input) {
      if (input.checked) exportState.groups.add(input.dataset.expGroup);
      else exportState.groups.delete(input.dataset.expGroup);
    }
    updateExportInfo();
  });
  box.addEventListener('click', (event) => {
    const all = event.target.closest('[data-exp-all]');
    if (all) {
      exportState.groups = new Set(all.dataset.expAll === '1' ? data.groups.map((group) => group.code) : []);
      renderExport();
    }
  });
  element('official-exp-go').addEventListener('click', () => {
    const codes = data.groups.filter((group) => exportState.groups.has(group.code)).map((group) => group.code);
    const name = downloadDocx(exportIssues(), codes);
    if (!name) return;
    element('official-exp-info').textContent = `Збережено: ${name}`;
    setTimeout(updateExportInfo, 4000);
  });
  // Кнопка «⬇ .docx» у темі: одна тема, параметри панелі (відповіді, підстави, пошук)
  element('official-list').addEventListener('click', (event) => {
    const button = event.target.closest('[data-dl-group]');
    if (!button) return;
    const keep = exportState.groups;
    exportState.groups = new Set([button.dataset.dlGroup]);
    const name = downloadDocx(exportIssues(), [button.dataset.dlGroup]);
    exportState.groups = keep;
    if (name) { button.textContent = '✓ Збережено'; setTimeout(() => { button.textContent = '⬇ .docx'; }, 2500); }
  });
  renderExport();
}

/** Перед переходом: тема й картка мають бути розгорнуті. */
function unfoldFor(id) {
  const card = element(`o-${id}`);
  if (!card) return;
  setGroupFolded(card.closest('[data-group-section]').dataset.groupSection, false);
  setCardFolded(id, false);
}

function onTocClick(event) {
  const toggle = event.target.closest('[data-toggle]');
  const jump = event.target.closest('[data-jump]');
  const jumpGroup = event.target.closest('[data-jump-group]');
  const all = event.target.closest('[data-toc-all]');
  const mobile = event.target.closest('[data-toc-mobile]');
  if (mobile) {
    setMobileToc(!element('official-toc').classList.contains('is-mobile-open'));
  } else if (toggle) {
    const code = toggle.dataset.toggle;
    if (state.open.has(code)) state.open.delete(code); else state.open.add(code);
    const group = toggle.closest('[data-toc-group]');
    const isOpen = state.open.has(code);
    group.classList.toggle('is-open', isOpen);
    group.querySelector('.toc-issues').hidden = !isOpen;
    toggle.setAttribute('aria-expanded', String(isOpen));
  } else if (all) {
    const open = all.dataset.tocAll === 'open';
    state.open = new Set(open ? data.groups.map((group) => group.code) : []);
    element('official-toc').querySelectorAll('[data-toc-group]').forEach((group) => {
      group.classList.toggle('is-open', open);
      group.querySelector('.toc-issues').hidden = !open;
      group.querySelector('[data-toggle]').setAttribute('aria-expanded', String(open));
    });
  } else if (jump) {
    event.preventDefault();
    history.replaceState(null, '', `#o-${jump.dataset.jump}`);
    unfoldFor(jump.dataset.jump);
    jumpTo(element(`o-${jump.dataset.jump}`), true);
  } else if (jumpGroup) {
    event.preventDefault();
    const code = jumpGroup.dataset.jumpGroup;
    // тема в змісті розгортається, щоб було видно її питання
    if (!state.open.has(code)) onTocClick({ target: jumpGroup.closest('[data-toc-group]').querySelector('[data-toggle]') });
    setGroupFolded(code, false);
    jumpTo(element(`og-${code}`), false);
  }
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
  setQuery('');
  const group = data.groups.find((item) => item.issues.some((issue) => issue.id === id));
  state.open.add(group.code);
  state.folded.delete(id);
  state.foldedGroups.delete(group.code);
  render();
  jumpTo(element(`o-${id}`), true);
  return true;
}

/** Показує вкладку; query - запит зі спільного поля пошуку. */
export function renderOfficial(query) {
  if (!data) return;
  setQuery(query);
  render();
  updateExportInfo();
}

/**
 * @param {object} officialData  результат loadOfficial()
 * @param {object} siteData      дані сайту (data.js) - щоб вести на відповіді зустрічей
 */
export function initOfficial(officialData, siteData) {
  data = officialData;
  site = siteData;
  // За замовчуванням видно лише питання: відповідь розгортає клік на питання
  state.folded = new Set(data.groups.flatMap((group) => group.issues.map((issue) => issue.id)));
  const total = data.groups.reduce((sum, group) => sum + group.issues.length, 0);
  const word = total % 10 === 1 && total % 100 !== 11 ? 'типове питання'
    : [2, 3, 4].includes(total % 10) && ![12, 13, 14].includes(total % 100) ? 'типові питання' : 'типових питань';
  element('official-lead').textContent = `Зведені відповіді НСЗУ на ${total} ${word} закладів із зустрічей `
    + `щодо укладення договорів на 2027 рік, за темами. Стан на ${formatDate(data.updated)}.`;
  element('official-draft').hidden = !data.draft;

  element('official-toc').addEventListener('click', onTocClick);
  initExport();
  element('official-fold-all').addEventListener('click', (event) => {
    const button = event.target.closest('[data-fold-all]');
    if (button) foldAll(button.dataset.foldAll);
  });
  element('official-list').addEventListener('click', (event) => {
    const copy = event.target.closest('[data-official-copy]');
    const link = event.target.closest('[data-official-link]');
    if (copy) copyWithFeedback(copy, findIssue(copy.dataset.officialCopy).answer);
    if (link) copyWithFeedback(link, `${location.href.split('#')[0]}#o-${link.dataset.officialLink}`);
    const fold = event.target.closest('[data-fold]');
    const foldGroup = event.target.closest('[data-fold-group]');
    if (fold) setCardFolded(fold.dataset.fold, !state.folded.has(fold.dataset.fold));
    if (foldGroup) {
      setGroupFolded(foldGroup.dataset.foldGroup, !state.foldedGroups.has(foldGroup.dataset.foldGroup));
      element('official-fold-all').querySelector('[data-fold-all="all"]').setAttribute('aria-pressed', 'false');
    }
    if (event.target.closest('[data-to-toc]')) {
      setMobileToc(true);
      element('official-toc').scrollIntoView({ block: 'start' });
    }
  });
}
