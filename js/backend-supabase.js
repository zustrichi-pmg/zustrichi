/**
 * Бекенд на Supabase. Схема бази й правила доступу - backend/migrations.
 *
 * Функції бекенда (ті самі має backend-demo.js):
 *   заклад (без входу): submitQuestion, questionStatus
 *   вхід:           signIn, signOut, currentStaff
 *   довідники:      listUnits, listRules
 *   питання:        listQuestions, saveDraft, takeInWork, publishAnswer, reassignQuestion
 *   адміністратор:  saveUnit, addRule, deleteRule, listStaff, setStaff, removeStaff
 *
 * Кожна функція або повертає дані, або кидає Error з текстом для людини.
 * Назви полів у базі - з підкресленням (unit_id), у коді сайту - злиті (unitId):
 * перетворення в одному місці, у функціях to…() нижче.
 */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_KEY, SUPABASE_URL } from './config.js?v=20261208c';

const client = createClient(SUPABASE_URL, SUPABASE_KEY);

/** Відповідь Supabase → дані або помилка. */
function unwrap({ data, error }) {
  if (error) throw new Error(error.message);
  return data;
}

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
   * Перевірки й обмеження (10 питань від закладу на добу, поле-пастка) - у функції бази submit_question.
   * @param q { facilityName, edrpou, contactEmail, package, topic, question, website }
   */
  async submitQuestion(q) {
    return unwrap(await client.rpc('submit_question', {
      p_facility_name: q.facilityName,
      p_edrpou: q.edrpou,
      p_contact_email: q.contactEmail,
      p_package: q.package,
      p_topic: q.topic,
      p_question: q.question,
      p_website: q.website,
    }));
  },

  /** Стан питання за кодом. null - такого коду немає. */
  async questionStatus(code) {
    const rows = unwrap(await client.rpc('question_status', { p_code: code }));
    return rows && rows.length ? toStatus(rows[0]) : null;
  },

  /* ---------- Вхід ---------- */

  async signIn(email, password) {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error('Пошта або пароль не підійшли');
  },

  async signOut() {
    await client.auth.signOut();
  },

  /**
   * Хто зараз увійшов.
   * @returns null - ніхто; { isStaff: false, email } - увійшов, але ролі не призначено;
   *          { isStaff: true, userId, email, fullName, unitId, role } - співробітник.
   */
  async currentStaff() {
    const { data: { session } } = await client.auth.getSession();
    if (!session) return null;

    const row = unwrap(await client
      .from('staff')
      .select('user_id, full_name, unit_id, role')
      .eq('user_id', session.user.id)
      .maybeSingle());
    if (!row) return { isStaff: false, email: session.user.email };
    return { isStaff: true, ...toStaffMember({ ...row, email: session.user.email }) };
  },

  /* ---------- Довідники ---------- */

  async listUnits() {
    return unwrap(await client.from('units').select('*').order('name')).map(toUnit);
  },

  async listRules() {
    return unwrap(await client.from('routing_rules').select('*').order('package')).map(toRule);
  },

  /* ---------- Питання ---------- */

  /** Питання, які співробітникові дозволено бачити (це вирішує база), найновіші першими. */
  async listQuestions() {
    const [questions, drafts] = await Promise.all([
      client.from('questions').select('*').order('created_at', { ascending: false }).limit(500),
      client.from('question_drafts').select('*'),
    ]);
    const draftById = new Map(unwrap(drafts).map((draft) => [draft.question_id, draft]));
    return unwrap(questions).map((row) => toQuestion(row, draftById.get(row.id)));
  },

  async saveDraft(questionId, draft, note) {
    unwrap(await client
      .from('question_drafts')
      .upsert({ question_id: questionId, draft: draft || null, note: note || null }));
  },

  async takeInWork(questionId) {
    unwrap(await client.from('questions').update({ status: 'in_work' }).eq('id', questionId));
  },

  /** @param fields { question, answer, answerRef, status, isPublic } */
  async publishAnswer(questionId, fields) {
    unwrap(await client
      .from('questions')
      .update({
        question: fields.question,
        answer: fields.answer || null,
        answer_ref: fields.answerRef || null,
        status: fields.status,
        is_public: fields.isPublic,
      })
      .eq('id', questionId));
  },

  async reassignQuestion(questionId, unitId) {
    unwrap(await client.rpc('reassign_question', { p_question_id: questionId, p_unit_id: unitId }));
  },

  /* ---------- Адміністратор ---------- */

  /** Новий підрозділ (без id) або зміна наявного. */
  async saveUnit(unit) {
    const row = { name: unit.name, is_default: unit.isDefault, is_active: unit.isActive };
    if (unit.isDefault) {
      // Підрозділ за замовчуванням лише один: спершу знімаємо позначку з попереднього
      unwrap(await client.from('units').update({ is_default: false }).eq('is_default', true));
    }
    const query = unit.id
      ? client.from('units').update(row).eq('id', unit.id)
      : client.from('units').insert(row);
    unwrap(await query);
  },

  async addRule(rule) {
    unwrap(await client
      .from('routing_rules')
      .insert({ package: rule.package || null, topic: rule.topic || null, unit_id: rule.unitId }));
  },

  async deleteRule(ruleId) {
    unwrap(await client.from('routing_rules').delete().eq('id', ruleId));
  },

  async listStaff() {
    return unwrap(await client.rpc('admin_staff_list')).map(toStaffMember);
  },

  /** Призначає роль людині, обліковий запис якої вже створено в Supabase. */
  async setStaff(member) {
    unwrap(await client.rpc('admin_set_staff', {
      p_email: member.email,
      p_full_name: member.fullName,
      p_unit_id: member.unitId,
      p_role: member.role,
    }));
  },

  async removeStaff(userId) {
    unwrap(await client.from('staff').delete().eq('user_id', userId));
  },
};
