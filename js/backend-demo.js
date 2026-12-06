/**
 * Демонстраційний бекенд: staff.html?demo.
 *
 * Усі дані вигадані й живуть у пам'яті сторінки: після оновлення сторінки все
 * повертається до початкового стану, у базу нічого не надсилається.
 * Вхід: пошта admin, head або expert і будь-який пароль.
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

export const backend = {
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
    return copy(questions.filter((item) => me.role === 'admin' || item.unitId === me.unitId));
  },

  async saveDraft(questionId, draft, note) {
    Object.assign(visibleQuestion(questionId), { draft, note });
  },

  async takeInWork(questionId) {
    visibleQuestion(questionId).status = 'in_work';
  },

  async publishAnswer(questionId, fields) {
    const question = visibleQuestion(questionId);
    if (signedIn.role === 'expert') throw new Error('Опублікувати відповідь може керівник підрозділу');
    const isAnswer = ['answered', 'duplicate'].includes(fields.status);
    if (isAnswer && !fields.answer.trim()) throw new Error('Щоб опублікувати, впишіть відповідь');
    if (fields.isPublic && !isAnswer) throw new Error('Показати всім можна лише питання з опублікованою відповіддю');
    Object.assign(question, fields, { answeredAt: new Date().toISOString() });
  },

  async reassignQuestion(questionId, unitId) {
    visibleQuestion(questionId).unitId = unitId;
  },

  async saveUnit(unit) {
    requireAdmin();
    if (unit.isDefault) units.forEach((item) => { item.isDefault = false; });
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
    rules.splice(rules.findIndex((item) => item.id === ruleId), 1);
  },

  async listStaff() {
    requireAdmin();
    return copy(staff);
  },

  async setStaff(member) {
    requireAdmin();
    const existing = staff.find((item) => item.email === member.email);
    if (existing) Object.assign(existing, member);
    else staff.push({ ...member, userId: `demo-${nextId++}` });
  },

  async removeStaff(userId) {
    requireAdmin();
    staff.splice(staff.findIndex((item) => item.userId === userId), 1);
  },
};
