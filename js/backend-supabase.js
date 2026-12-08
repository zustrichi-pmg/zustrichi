/**
 * Бекенд на Supabase. Схема бази й правила доступу - backend/migrations.
 *
 * Функції бекенда (ті самі має backend-demo.js):
 *   заклад (без входу): submitQuestion, questionStatus
 *   вхід:           signIn, signOut, currentStaff
 *   довідники:      listUnits, listRules
 *   питання:        listQuestions, saveDraft, takeInWork, publishAnswer, reassignQuestion
 *   адміністратор:  saveUnit, addRule, deleteRule, listStaff, setStaff, removeStaff, deleteQuestion
 *
 * Кожна функція або повертає дані, або кидає Error з текстом для людини.
 * Назви полів у базі - з підкресленням (unit_id), у коді сайту - злиті (unitId):
 * перетворення в одному місці, у функціях to…() нижче.
 */
import { SUPABASE_KEY, SUPABASE_URL } from './config.js?v=20261208j';
import { createClient } from './supabase-rest.js?v=20261208j';

const client = createClient(SUPABASE_URL, SUPABASE_KEY);

// Колонки питання, які видно співробітникові. Коду питання (track_code) тут немає:
// це секрет закладу, і база його співробітникам не віддає.
const QUESTION_COLUMNS = 'id,created_at,updated_at,facility_name,edrpou,contact_email,package,topic,'
  + 'question,unit_id,status,answer,answer_ref,is_public,answered_at';
const UNIT_COLUMNS = 'id,name,is_default,is_active';
const RULE_COLUMNS = 'id,package,topic,unit_id';

const OPEN_STATUSES = ['new', 'in_work'];
const OPEN_LIMIT = 500;    // питань у роботі одночасно більше не показуємо (і не має бути)
const DONE_LIMIT = 200;    // з опрацьованих - лише останні; решта лишається в базі
const IDS_PER_REQUEST = 200;

const STALE = 'Питання тим часом змінив інший співробітник або його передано іншому підрозділу. '
  + 'Скопіюйте свій текст, натисніть «Оновити» і повторіть';

const toUnit = (row) => ({
  id: row.id,
  name: row.name,
  isDefault: row.is_default,
  isActive: row.is_active,
});

const toRule = (row) => ({
  id: row.id,
  package: row.package,
  topic: row.topic,
  unitId: row.unit_id,
});

const toStaffMember = (row) => ({
  userId: row.user_id,
  email: row.email,
  fullName: row.full_name,
  unitId: row.unit_id,
  role: row.role,
});

const toQuestion = (row, draft) => ({
  id: row.id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,   // для перевірки «чи не змінив хтось питання, поки я писав»
  facilityName: row.facility_name,
  edrpou: row.edrpou,
  contactEmail: row.contact_email,
  package: row.package,
  topic: row.topic,
  question: row.question,
  unitId: row.unit_id,
  status: row.status,
  answer: row.answer,
  answerRef: row.answer_ref,
  isPublic: row.is_public,
  answeredAt: row.answered_at,
  draft: draft?.draft || '',
  note: draft?.note || '',
});

const toStatus = (row) => ({
  question: row.question,
  package: row.package,
  topic: row.topic,
  status: row.status,
  answer: row.answer,
  answerRef: row.answer_ref,
  createdAt: row.created_at,
  answeredAt: row.answered_at,
});

export const backend = {
  /* ---------- Заклад: без облікового запису ---------- */

  /**
   * Надсилає питання закладу. Повертає код питання: за ним заклад потім бачить відповідь.
   * Перевірки й обмеження частоти - у функції бази submit_question.
   * @param q { facilityName, edrpou, contactEmail, package, topic, question, website }
   */
  submitQuestion(q) {
    return client.rpc('submit_question', {
      p_facility_name: q.facilityName,
      p_edrpou: q.edrpou,
      p_contact_email: q.contactEmail,
      p_package: q.package,
      p_topic: q.topic,
      p_question: q.question,
      p_website: q.website,
    }, { anonymous: true });
  },

  /** Стан питання за кодом. null - такого коду немає. */
  async questionStatus(code) {
    const rows = await client.rpc('question_status', { p_code: code }, { anonymous: true });
    return rows && rows.length ? toStatus(rows[0]) : null;
  },

  /* ---------- Вхід ---------- */

  signIn(email, password) {
    return client.auth.signIn(email, password);
  },

  signOut() {
    return client.auth.signOut();
  },

  /**
   * Хто зараз увійшов.
   * @returns null - ніхто; { isStaff: false, email } - увійшов, але ролі не призначено;
   *          { isStaff: true, userId, email, fullName, unitId, role } - співробітник.
   */
  async currentStaff() {
    const user = await client.auth.user();
    if (!user) return null;

    const rows = await client.select('staff', {
      columns: 'user_id,full_name,unit_id,role',
      filters: { user_id: `eq.${user.id}` },
    });
    if (!rows.length) return { isStaff: false, email: user.email };
    return { isStaff: true, ...toStaffMember({ ...rows[0], email: user.email }) };
  },

  /* ---------- Довідники ---------- */

  async listUnits() {
    return (await client.select('units', { columns: UNIT_COLUMNS, order: 'name' })).map(toUnit);
  },

  async listRules() {
    return (await client.select('routing_rules', { columns: RULE_COLUMNS, order: 'package' })).map(toRule);
  },

  /* ---------- Питання ---------- */

  /**
   * Питання, які співробітникові дозволено бачити (це вирішує база), найновіші першими:
   * усі нові й у роботі та останні опрацьовані.
   * @returns {{ questions: object[], doneTruncated: boolean }}  doneTruncated - опрацьованих більше, ніж показано
   */
  async listQuestions() {
    const [open, done] = await Promise.all([
      client.select('questions', {
        columns: QUESTION_COLUMNS,
        filters: { status: `in.(${OPEN_STATUSES.join(',')})` },
        order: 'created_at.desc',
        limit: OPEN_LIMIT,
      }),
      client.select('questions', {
        columns: QUESTION_COLUMNS,
        filters: { status: `not.in.(${OPEN_STATUSES.join(',')})` },
        order: 'created_at.desc',
        limit: DONE_LIMIT,
      }),
    ]);
    const rows = [...open, ...done].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

    // Чернетки - лише до завантажених питань, порціями (номери йдуть в адресу запиту)
    const ids = rows.map((row) => row.id);
    const requests = [];
    for (let start = 0; start < ids.length; start += IDS_PER_REQUEST) {
      requests.push(client.select('question_drafts', {
        columns: 'question_id,draft,note',
        filters: { question_id: `in.(${ids.slice(start, start + IDS_PER_REQUEST).join(',')})` },
      }));
    }
    const drafts = (await Promise.all(requests)).flat();
    const draftById = new Map(drafts.map((draft) => [draft.question_id, draft]));

    return {
      questions: rows.map((row) => toQuestion(row, draftById.get(row.id))),
      doneTruncated: done.length === DONE_LIMIT,
    };
  },

  async saveDraft(questionId, draft, note) {
    await client.insert('question_drafts',
      { question_id: questionId, draft: draft || null, note: note || null }, { upsert: true });
  },

  async takeInWork(questionId) {
    await client.update('questions', { id: `eq.${questionId}`, status: 'eq.new' }, { status: 'in_work' });
  },

  /**
   * @param fields          { question, answer, answerRef, status, isPublic }
   * @param knownUpdatedAt  updatedAt питання, яке співробітник бачив на екрані: якщо питання
   *                        відтоді змінилось, публікація відхиляється (щоб не затерти чужу роботу)
   */
  async publishAnswer(questionId, fields, knownUpdatedAt) {
    const changed = await client.update('questions',
      { id: `eq.${questionId}`, updated_at: `eq.${knownUpdatedAt}` },
      {
        question: fields.question,
        answer: fields.answer || null,
        // посилання на відповідь із зустрічі має сенс лише для статусу «відповідь уже була»
        answer_ref: fields.status === 'duplicate' ? fields.answerRef || null : null,
        status: fields.status,
        is_public: fields.isPublic,
      });
    if (!changed.length) throw new Error(STALE);
  },

  async reassignQuestion(questionId, unitId) {
    await client.rpc('reassign_question', { p_question_id: questionId, p_unit_id: unitId });
  },

  /* ---------- Адміністратор ---------- */

  /** Новий підрозділ (без id) або зміна наявного. */
  async saveUnit(unit) {
    let unitId = unit.id;
    if (unitId) {
      // is_default тут не чіпаємо: його міняє лише функція бази нижче
      await client.update('units', { id: `eq.${unitId}` }, { name: unit.name, is_active: unit.isActive || unit.isDefault });
    } else {
      unitId = (await client.insert('units', { name: unit.name, is_active: true }, { returning: 'id' }))[0]?.id;
    }
    // Підрозділ за замовчуванням лише один; заміну робить база однією дією
    if (unit.isDefault && unitId) await client.rpc('admin_set_default_unit', { p_unit_id: unitId });
  },

  async addRule(rule) {
    await client.insert('routing_rules',
      { package: rule.package || null, topic: rule.topic || null, unit_id: rule.unitId });
  },

  async deleteRule(ruleId) {
    await client.remove('routing_rules', { id: `eq.${ruleId}` });
  },

  async listStaff() {
    return (await client.rpc('admin_staff_list')).map(toStaffMember);
  },

  /** Призначає роль людині, обліковий запис якої вже створено в Supabase. */
  async setStaff(member) {
    await client.rpc('admin_set_staff', {
      p_email: member.email,
      p_full_name: member.fullName,
      p_unit_id: member.unitId,
      p_role: member.role,
    });
  },

  async removeStaff(userId) {
    await client.remove('staff', { user_id: `eq.${userId}` });
  },

  /** Видаляє питання назавжди: спам або помилково надіслані персональні дані. У журналі бази лишається запис. */
  async deleteQuestion(questionId) {
    await client.rpc('admin_delete_question', { p_question_id: questionId });
  },
};
