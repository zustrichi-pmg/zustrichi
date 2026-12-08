/**
 * Пошук відповідей.
 *
 * Два способи шукати:
 *   1. findAnswers()  - людина ввела запит у поле пошуку;
 *   2. createRanker() - знайти питання, схожі за змістом на інше питання
 *                       (блок «Схожі питання на інших зустрічах»).
 *
 * Обидва спираються на «основу слова»: слово без закінчення, щоб «договору», «договорі»
 * й «договір» вважались одним словом. Основу й нормалізацію тексту дають модулі з теки
 * vendor/ (PMG_SEARCH, PMG_FIND). Якщо вони не завантажились, пошук працює простіше:
 * за точним збігом підрядка.
 */
import { escapeHtml } from './util.js?v=20261208j';

const WORD = /[0-9a-zа-яґєії']+/g;
const MIN_WORD_LENGTH = 3;   // коротші слова («на», «до») для пошуку нічого не важать

// Службові слова: у пошуку беруть участь, але жовтим їх не підсвічуємо - інакше в довгому
// питанні закладу підсвітилось би пів тексту.
const NOT_HIGHLIGHTED = new Set(('або але для без при про під над між щодо якщо коли тоді також тому того цей ця це ці '
  + 'він вона воно вони його її їх який яка яке які що щоб так ні ще вже лише тільки дуже '
  + 'буде були було бути має мають можна може треба потрібно').split(' '));

/** Зводить текст до одного вигляду: малі літери, один апостроф, без латинських двійників. */
export function normalize(text) {
  if (window.PMG_SEARCH) return window.PMG_SEARCH.text(text);
  return String(text || '').toLowerCase();
}

/** Основа слова. Число лишається числом, коротке слово основи не має (null). */
function stemOf(word) {
  if (/^\d+$/.test(word)) return word;
  if (word.length < MIN_WORD_LENGTH) return null;
  return window.PMG_FIND ? window.PMG_FIND.stem(word) : word;
}

/** Основи всіх значущих слів тексту. */
export function stemsOf(text) {
  const words = normalize(text).match(WORD) || [];
  return words.map(stemOf).filter(Boolean);
}

/** Чи підсвічувати слово: його основа є серед основ запиту або слово починається з однієї з них. */
function matches(word, stems, prefixes) {
  if (NOT_HIGHLIGHTED.has(word)) return false;
  const stem = stemOf(word);
  if (stem && stems.has(stem)) return true;
  return !/^\d+$/.test(word) && prefixes.some((prefix) => word.startsWith(prefix));
}

/**
 * Обгортає в <mark> слова тексту, основи яких є в наборі stems.
 * Повертає готовий безпечний HTML.
 */
export function highlight(text, stems) {
  const source = String(text || '');
  if (!stems || !stems.size) return escapeHtml(source);

  // normalize() зберігає довжину рядка, тому позиції слів у нормалізованому
  // тексті збігаються з позиціями в оригіналі.
  const normalized = normalize(source);
  // Частина слова («невр» → «невролог»): слово підсвічується, якщо починається з основи запиту.
  // Числа - лише точний збіг, щоб «3» не підсвічувало «35».
  const prefixes = [...stems].filter((stem) => stem.length >= MIN_WORD_LENGTH && !/^\d+$/.test(stem));
  const wordPattern = new RegExp(WORD.source, 'g');
  let html = '';
  let copiedUpTo = 0;
  let match;

  while ((match = wordPattern.exec(normalized))) {
    if (!matches(match[0], stems, prefixes)) continue;

    const start = match.index;
    const end = start + match[0].length;
    html += escapeHtml(source.slice(copiedUpTo, start));
    html += `<mark>${escapeHtml(source.slice(start, end))}</mark>`;
    copiedUpTo = end;
  }
  return html + escapeHtml(source.slice(copiedUpTo));
}

/**
 * Оцінювач схожості для набору відповідей.
 *
 * Схожість - частка слів запиту, знайдених у питанні, з вагами: рідкісне слово
 * («ангіограф») важить більше за часте («договір»). Вага слова - логарифм від
 * «у скількох відповідях воно трапляється» (IDF).
 */
export function createRanker(answers) {
  const total = answers.length || 1;

  // У скількох відповідях трапляється кожна основа
  const documentCount = new Map();
  for (const answer of answers) {
    const stems = new Set([...answer.questionStems, ...answer.answerStems]);
    for (const stem of stems) {
      documentCount.set(stem, (documentCount.get(stem) || 0) + 1);
    }
  }
  const weightOf = (stem) => Math.log(1 + total / (documentCount.get(stem) || 1));

  /**
   * @param {string[]} queryStems     основи слів запиту
   * @param {object}   options
   * @param {boolean}  options.questionOnly  зважати лише на текст питання (не відповіді)
   * @param {number}   options.minScore      нижче цієї схожості результат відкидається
   * @param {number}   options.limit         скільки результатів повернути
   * @param {function} options.skip          (answer) => true, якщо відповідь не розглядати
   * @param {string}   options.package       відповіді цього пакета отримують невелику перевагу
   * @returns {{answer: object, score: number}[]} від найсхожішої
   */
  function similar(queryStems, options = {}) {
    const { questionOnly = false, minScore = 0.3, limit = 5, skip = null } = options;
    const unique = [...new Set(queryStems)];
    if (unique.length < 2) return [];   // за одним словом схожість нічого не каже

    const results = [];
    for (const answer of answers) {
      if (skip && skip(answer)) continue;

      let possible = 0;
      let matched = 0;
      for (const stem of unique) {
        const weight = weightOf(stem);
        possible += weight;
        if (answer.questionStems.has(stem)) matched += weight;
        else if (!questionOnly && answer.answerStems.has(stem)) matched += weight * 0.5;
      }

      let score = possible ? matched / possible : 0;
      if (options.package && answer.packages.includes(options.package)) score += 0.12;
      if (score >= minScore) results.push({ answer, score });
    }

    results.sort((a, b) => b.score - a.score || b.answer.order - a.answer.order);
    return results.slice(0, limit);
  }

  return { similar };
}

/**
 * Пошук за запитом людини серед списку відповідей.
 *
 * Спершу точний пошук (усі слова запиту є в тексті, у будь-якому відмінку й порядку).
 * Якщо він нічого не дав - показуємо схожі за змістом і кажемо про це в примітці.
 *
 * @returns {{found: object[], note: string, stems: Set<string>}}
 */
export function findAnswers(answers, query, ranker, packageName) {
  const stems = new Set(stemsOf(query));
  let found = [];
  let note = '';

  if (window.PMG_FIND) {
    try {
      const result = window.PMG_FIND.search(answers, query, {
        text: (answer) => answer.searchText,
        scope: 'zustrichi',
      });
      found = result.items
        .sort((a, b) => b.score - a.score || b.e.order - a.e.order)
        .map((item) => item.e);
      note = result.note || '';
    } catch (error) {
      // Модуль пошуку не впорався з запитом - не лишаємо людину з нулем, шукаємо простіше нижче
      found = [];
    }
  }

  // Частина слова («невр», «лаб»): кожне слово запиту має трапитись у тексті як підрядок
  if (!found.length) {
    const parts = normalize(query).match(WORD) || [];
    if (parts.length) {
      found = answers.filter((answer) => parts.every((part) => answer.searchText.includes(part)));
      if (found.length && window.PMG_FIND) note = 'за частиною слова';
    }
  }

  if (!found.length) {
    const allowed = new Set(answers);
    found = ranker
      .similar([...stems], {
        minScore: 0.34,
        limit: 30,
        skip: (answer) => !allowed.has(answer),
        package: packageName,
      })
      .map((result) => result.answer);
    if (found.length) note = 'усі слова разом ніде не трапляються - показано схожі за змістом';
  }

  return { found, note, stems };
}
