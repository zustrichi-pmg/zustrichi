/**
 * Дані сайту: завантаження й підготовка до пошуку.
 *
 * Джерела (статичні файли поруч із сайтом):
 *   data/meetings.json  - зустрічі та питання з відповідями;
 *   data/redirects.json - ключі відповідей, які НСЗУ пізніше уточнила: { "старий ключ": "чинний ключ" }.
 *
 * Сайт показує лише чинні відповіді НСЗУ. Тому тут відсіюються:
 *   - питання без відповіді НСЗУ (відповідь готується, передано за належністю);
 *   - відповіді, які згодом уточнено (є в redirects.json). Старе посилання на таку
 *     відповідь відкриває чинну - див. resolveKey().
 *
 * Ключ відповіді - «номер зустрічі-номер питання», наприклад «4-23». Ним позначено
 * посилання (#i-4-23), роз'яснення й перенаправлення.
 */
import { normalize, stemsOf } from './search.js?v=20261208c';
import { splitPackages, timeToMinutes } from './util.js?v=20261208c';

/** Статуси питання, з якими воно потрапляє на сайт, і підпис до них. */
export const ANSWER_STATUS = {
  voice: 'Відповідь НСЗУ на зустрічі',
  chat: 'Відповідь НСЗУ в чаті зустрічі',
};

async function fetchJson(path, fallback) {
  try {
    // no-cache: браузер щоразу питає сервер, чи файл не змінився (після нової зустрічі - одразу свіжі дані)
    const response = await fetch(path, { cache: 'no-cache' });
    if (response.ok) return await response.json();
  } catch (error) {
    console.error(`Не вдалося завантажити ${path}`, error);
  }
  if (fallback !== undefined) return fallback;
  throw new Error(`Не вдалося завантажити ${path}`);
}

/** Перетворює запис із meetings.json на об'єкт, з яким працює сайт. */
function toAnswer(meeting, item) {
  const packages = splitPackages(item.pkg);
  const packageWords = packages.map((name) => `пакет ${name}`).join(' ');

  return {
    key: `${meeting.n}-${item.id}`,
    meeting: meeting.n,
    date: meeting.date,
    time: item.time || '',
    askedInChat: item.src === 'чат',
    facility: item.zoz || '',
    topic: item.topic || 'Інше',
    packages,
    status: item.status,

    question: item.q,
    // Дослівний текст питання (з чату або субтитрів); є не для всіх питань
    originalQuestion: item.q_orig || '',
    originalFromVoice: item.q_src === 'voice',
    originalIsOneOfSeveral: Boolean(item.q_part),

    answer: item.a,
    explanation: item.explain || null,

    // Службові поля для впорядкування й пошуку
    order: meeting.n * 10000 + timeToMinutes(item.time),
    searchText: normalize(
      [item.q, item.q_orig || '', item.a, item.topic, item.zoz, packageWords].join(' '),
    ),
    questionStems: new Set(stemsOf([item.q, item.topic, packageWords].join(' '))),
    answerStems: new Set(stemsOf(item.a)),
  };
}

/**
 * Завантажує дані сайту.
 *
 * @returns {Promise<{
 *   meetings: object[],            зустрічі, як у файлі (без питань)
 *   answers: object[],             чинні відповіді НСЗУ, найновіші першими
 *   byKey: Map<string, object>,    відповідь за ключем
 *   resolveKey: (key: string) => string   чинний ключ для будь-якого (у т. ч. застарілого)
 * }>}
 */
export async function loadSiteData() {
  const [file, redirects] = await Promise.all([
    fetchJson('data/meetings.json'),
    fetchJson('data/redirects.json', {}),
  ]);

  const answers = [];
  for (const meeting of file.meetings) {
    for (const item of meeting.items) {
      const key = `${meeting.n}-${item.id}`;
      const isAnswered = item.status in ANSWER_STATUS && Boolean(item.a);
      const isSuperseded = key in redirects;
      if (isAnswered && !isSuperseded) answers.push(toAnswer(meeting, item));
    }
  }
  answers.sort((a, b) => b.order - a.order);

  const meetings = file.meetings.map(({ items, ...meeting }) => meeting);
  const byKey = new Map(answers.map((answer) => [answer.key, answer]));
  const resolveKey = (key) => redirects[key] || key;

  return { meetings, answers, byKey, resolveKey };
}
