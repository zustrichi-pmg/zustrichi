/**
 * Демонстраційний бекенд: staff.html?demo.
 *
 * Усі дані вигадані й живуть у пам'яті сторінки: після оновлення сторінки все
 * повертається до початкового стану, у базу нічого не надсилається.
 * Вхід: пошта admin, head або expert і будь-який пароль.
 * Форма закладів (index.html?demo) теж пише сюди: питання видно лише до оновлення сторінки.
 *
 * Набір функцій - той самий, що в backend-supabase.js. Правила «хто що бачить і може»
 * тут повторено спрощено; справжні правила - у базі (backend/migrations).
 */

const units = [
  { id: 1, name: 'Відділ договорів (демо)', isDefault: true, isActive: true },
  { id: 2, name: 'Відділ стаціонарної допомоги (демо)', isDefault: false, isActive: true },
  { id: 3, name: 'Відділ первинної допомоги (демо)', isDefault: false, isActive: true },
];

const rules = [
  { id: 1, package: '3', topic: null, unitId: 2 },
  { id: 2, package: '4', topic: null, unitId: 2 },
  { id: 3, package: '1', topic: null, unitId: 3 },
];

const staff = [
  { userId: 'demo-admin', email: 'admin', fullName: 'Адміністратор (демо)', unitId: null, role: 'admin' },
  { userId: 'demo-head', email: 'head', fullName: 'Керівник підрозділу (демо)', unitId: 2, role: 'publisher' },
  { userId: 'demo-expert', email: 'expert', fullName: 'Експерт (демо)', unitId: 2, role: 'expert' },
];

const daysAgo = (days) => new Date(Date.now() - days * 24 * 3600 * 1000).toISOString();

const questions = [
  {
    id: 4, createdAt: daysAgo(0), facilityName: 'КНП «Вигадана міська лікарня № 1»', edrpou: '00000001',
    contactEmail: 'priklad@example.org', package: '3', topic: 'Кадри',
    question: 'Хірург працює за сумісництвом у двох закладах. Чи можна вказати його в пропозиції обох закладів за пакетом 3?',
    unitId: 2, status: 'new', answer: null, answerRef: null, isPublic: false, answeredAt: null, draft: '', note: '',
  },
  {
    id: 3, createdAt: daysAgo(1), facilityName: 'КНП «Вигадана центральна районна лікарня»', edrpou: '00000002',
    contactEmail: null, package: '4', topic: 'Обладнання в ЕСОЗ',
    question: 'Апарат УЗД внесено в ЕСОЗ учора, а в пропозиції система його не бачить. Скільки чекати оновлення?',
    unitId: 2, status: 'in_work', answer: null, answerRef: null, isPublic: false, answeredAt: null,
    draft: 'Дані оновлюються протягом доби. Якщо обладнання не з’явилось - звернутись до підтримки ЕСОЗ.', note: 'Звірити строк з ІТ',
  },
  {
    id: 2, createdAt: daysAgo(2), facilityName: 'КНП «Вигаданий центр первинної допомоги»', edrpou: '00000003',
    contactEmail: null, package: '1', topic: 'Строки й порядок',
    question: 'До якої дати можна подати пропозицію за пакетом первинної допомоги?',
    unitId: 3, status: 'new', answer: null, answerRef: null, isPublic: false, answeredAt: null, draft: '', note: '',
  },
  {
    id: 1, createdAt: daysAgo(3), facilityName: 'КНП «Вигадана обласна лікарня»', edrpou: '00000004',
    contactEmail: null, package: '3', topic: 'Підрядники',
    question: 'Чи можна залучити лабораторію-підрядника, якщо договір з нею укладено на рік?',
    unitId: 2, status: 'answered', answer: 'Так. Договір з підрядником має діяти на момент подання пропозиції.',
    answerRef: null, isPublic: true, answeredAt: daysAgo(2), draft: '', note: '',
  },
];

// Коди питань у демо: 00000000-0000-4000-8000-00000000000N (N - номер питання).
// Код 00000000-0000-4000-8000-000000000001 показує питання з відповіддю.
questions.forEach((item) => {
  item.trackCode = `00000000-0000-4000-8000-${String(item.id).padStart(12, '0')}`;
  item.updatedAt = item.createdAt;
});

const PUBLISHED = ['answered', 'duplicate', 'rejected'];   // статуси, з якими заклад бачить відповідь

let signedIn = null;   // запис зі staff або null
let nextId = 100;

function requireStaff() {
  if (!signedIn) throw new Error('Спершу увійдіть');
  return signedIn;
}

function requireAdmin() {
  if (requireStaff().role !== 'admin') throw new Error('Лише для адміністратора');
}

function visibleQuestion(questionId) {
  const me = requireStaff();
  const question = questions.find((item) => item.id === questionId);
  if (!question || (me.role !== 'admin' && question.unitId !== me.unitId)) {
    throw new Error('Питання не знайдено або воно не вашого підрозділу');
  }
  return question;
}

const copy = (value) => JSON.parse(JSON.stringify(value));

/** Останнього адміністратора не можна ні видалити, ні понизити: інакше нікому буде керувати. */
function lastAdminStays(member, newRole) {
  const admins = staff.filter((item) => item.role === 'admin');
  if (member.role === 'admin' && newRole !== 'admin' && admins.length === 1) {
    throw new Error('Це єдиний адміністратор. Спершу призначте іншого');
  }
}

/** Код питання в демо: вигаданий, такого самого вигляду, як у базі (uuid). */
const newCode = () => (crypto.randomUUID ? crypto.randomUUID()
  : '00000000-0000-4000-8000-' + String(Date.now()).padStart(12, '0').slice(-12));

export const backend = {
  /* Заклад: те саме, що робить функція бази submit_question, спрощено */
  async submitQuestion(q) {
    if (q.website) return newCode();   // поле-пастка: «прийнято», нічого не зберігаємо
    const edrpou = String(q.edrpou || '').replace(/\D/g, '');
    const text = String(q.question || '').trim();
    if (!/^\d{8}(\d{2})?$/.test(edrpou)) throw new Error('Код ЄДРПОУ - 8 цифр (для ФОП - 10)');
    if (text.length < 10 || text.length > 2000) throw new Error('Питання має бути від 10 до 2000 знаків');
    if (questions.some((item) => item.edrpou === edrpou && item.question === text)) {
      throw new Error('Таке питання від закладу вже надіслано');
    }
    // Обмеження частоти за адресою відправника є лише в справжній базі
    const rule = rules.find((item) => item.package === (q.package || null)) || null;
    const item = {
      id: nextId++, trackCode: newCode(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      facilityName: q.facilityName.trim(), edrpou, contactEmail: q.contactEmail.trim() || null,
      package: q.package || null, topic: q.topic || null, question: text,
      unitId: rule ? rule.unitId : units.find((unit) => unit.isDefault).id,
      status: 'new', answer: null, answerRef: null, isPublic: false, answeredAt: null, draft: '', note: '',
    };
    questions.unshift(item);
    return item.trackCode;
  },

  async questionStatus(code) {
    const item = questions.find((question) => question.trackCode === code.trim());
    if (!item) return null;
    const shown = PUBLISHED.includes(item.status);   // до публікації заклад відповіді не бачить
    return {
      question: item.question, package: item.package, topic: item.topic, status: item.status,
      answer: shown ? item.answer : null,
      answerRef: item.status === 'duplicate' ? item.answerRef : null,
      createdAt: item.createdAt,
      answeredAt: shown ? item.answeredAt : null,
    };
  },

  async signIn(email) {
    const member = staff.find((item) => item.email === email.trim().toLowerCase());
    if (!member) throw new Error('Демо: введіть як пошту admin, head або expert');
    signedIn = member;
  },

  async signOut() {
    signedIn = null;
  },

  async currentStaff() {
    return signedIn ? { isStaff: true, ...signedIn } : null;
  },

  async listUnits() {
    requireStaff();
    return copy(units);
  },

  async listRules() {
    requireStaff();
    return copy(rules);
  },

  async listQuestions() {
    const me = requireStaff();
    const visible = questions.filter((item) => me.role === 'admin' || item.unitId === me.unitId);
    // Код питання - секрет закладу: співробітникові його не віддаємо, як і база
    return { questions: copy(visible).map(({ trackCode, ...rest }) => rest), doneTruncated: false };
  },

  async saveDraft(questionId, draft, note) {
    Object.assign(visibleQuestion(questionId), { draft, note });
  },

  async takeInWork(questionId) {
    const question = visibleQuestion(questionId);
    if (question.status !== 'new') return;
    Object.assign(question, { status: 'in_work', updatedAt: new Date().toISOString() });
  },

  async publishAnswer(questionId, fields, knownUpdatedAt) {
    const question = visibleQuestion(questionId);
    if (signedIn.role === 'expert') throw new Error('Опублікувати відповідь може керівник підрозділу');
    if (question.updatedAt !== knownUpdatedAt) {
      throw new Error('Питання тим часом змінив інший співробітник. Скопіюйте свій текст, натисніть «Оновити» і повторіть');
    }
    const isAnswer = ['answered', 'duplicate'].includes(fields.status);
    if (isAnswer && !fields.answer.trim()) throw new Error('Щоб опублікувати, впишіть відповідь');
    if (fields.isPublic && !isAnswer) throw new Error('Показати всім можна лише питання з опублікованою відповіддю');
    const now = new Date().toISOString();
    Object.assign(question, fields, {
      answerRef: fields.status === 'duplicate' ? fields.answerRef || null : null,
      answeredAt: PUBLISHED.includes(fields.status) ? now : null,
      updatedAt: now,
    });
  },

  async reassignQuestion(questionId, unitId) {
    const unit = units.find((item) => item.id === unitId && item.isActive);
    if (!unit) throw new Error('Підрозділ не знайдено або він неактивний');
    Object.assign(visibleQuestion(questionId), { unitId, status: 'new', updatedAt: new Date().toISOString() });
  },

  async saveUnit(unit) {
    requireAdmin();
    const current = units.find((item) => item.id === unit.id);
    if (current?.isDefault && !unit.isDefault) throw new Error('Спершу призначте інший підрозділ за замовчуванням');
    if (unit.isDefault) units.forEach((item) => { item.isDefault = false; });
    if (unit.isDefault) unit = { ...unit, isActive: true };
    const existing = units.find((item) => item.id === unit.id);
    if (existing) Object.assign(existing, unit);
    else units.push({ ...unit, id: nextId++ });
  },

  async addRule(rule) {
    requireAdmin();
    rules.push({ id: nextId++, package: rule.package || null, topic: rule.topic || null, unitId: rule.unitId });
  },

  async deleteRule(ruleId) {
    requireAdmin();
    const index = rules.findIndex((item) => item.id === ruleId);
    if (index >= 0) rules.splice(index, 1);
  },

  async listStaff() {
    requireAdmin();
    return copy(staff);
  },

  async setStaff(member) {
    requireAdmin();
    const existing = staff.find((item) => item.email === member.email);
    if (existing) lastAdminStays(existing, member.role);
    if (existing) Object.assign(existing, member);
    else staff.push({ ...member, userId: `demo-${nextId++}` });
  },

  async removeStaff(userId) {
    requireAdmin();
    const index = staff.findIndex((item) => item.userId === userId);
    if (index < 0) return;
    lastAdminStays(staff[index], null);
    staff.splice(index, 1);
  },

  async deleteQuestion(questionId) {
    requireAdmin();
    const index = questions.findIndex((item) => item.id === questionId);
    if (index < 0) throw new Error('Питання не знайдено');
    questions.splice(index, 1);
  },
};
