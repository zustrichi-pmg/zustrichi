/**
 * Вкладки адміністратора: «Напрями» (підрозділи й правила розподілу питань) і «Співробітники».
 *
 * Усе тут - звичайні таблиці з кнопками. Після кожної зміни дані перечитуються з бази,
 * щоб на екрані було саме те, що збережено.
 */
import { escapeHtml } from '../util.js?v=20261208j';
import { ROLE_LABELS, element, runAction, showMessage } from './ui.js?v=20261208j';

/**
 * @param {object}   context                 спільні дані сторінки (див. app.js)
 * @param {function} options.onUnitsChanged  що зробити, коли змінився довідник підрозділів
 */
export function setupAdminTabs(context, { onUnitsChanged }) {
  const { backend } = context;
  const unitName = (unitId) => context.units.find((unit) => unit.id === unitId)?.name || '-';

  function unitOptions(includeEmpty = false) {
    const options = context.units
      .filter((unit) => unit.isActive)
      .map((unit) => `<option value="${unit.id}">${escapeHtml(unit.name)}</option>`);
    if (includeEmpty) options.unshift('<option value="">без підрозділу (лише адміністратор)</option>');
    return options.join('');
  }

  /* ---------- Підрозділи ---------- */

  function renderUnits() {
    const rows = context.units.map((unit) => `
      <tr data-id="${unit.id}">
        <td>${escapeHtml(unit.name)}</td>
        <td>${unit.isDefault ? 'так' : `<button type="button" class="link-button" data-action="make-default">зробити</button>`}</td>
        <td>
          ${unit.isActive ? 'працює' : 'вимкнено'}
          ${unit.isDefault ? '' : `<button type="button" class="link-button" data-action="toggle-active">${unit.isActive ? 'вимкнути' : 'увімкнути'}</button>`}
        </td>
      </tr>`);

    element('unit-list').innerHTML = `
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>Підрозділ</th><th>За замовчуванням</th><th>Стан</th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      </div>`;

    element('unit-list').querySelectorAll('[data-action]').forEach((button) => {
      button.addEventListener('click', () => {
        const unit = context.units.find((item) => item.id === Number(button.closest('tr').dataset.id));
        const change = button.dataset.action === 'make-default'
          ? { isDefault: true, isActive: true }
          : { isActive: !unit.isActive };
        saveUnit({ ...unit, ...change });
      });
    });

    // Переліки підрозділів у формах нижче
    element('rule-unit').innerHTML = unitOptions();
    element('staff-unit').innerHTML = unitOptions(true);
  }

  async function saveUnit(unit) {
    const saved = await runAction(element('unit-message'), () => backend.saveUnit(unit));
    if (!saved) return;
    await context.reloadUnits();
    renderUnits();
    renderRules();
    onUnitsChanged();
  }

  element('unit-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const isFirst = context.units.length === 0;   // перший підрозділ одразу стає «за замовчуванням»
    await saveUnit({ name: element('unit-name').value.trim(), isDefault: isFirst, isActive: true });
    element('unit-name').value = '';
  });

  /* ---------- Правила розподілу ---------- */

  let rules = [];

  async function renderRules() {
    rules = await backend.listRules();
    const rows = rules.map((rule) => `
      <tr>
        <td>${escapeHtml(rule.package || 'будь-який')}</td>
        <td>${escapeHtml(rule.topic || 'будь-яка')}</td>
        <td>${escapeHtml(unitName(rule.unitId))}</td>
        <td><button type="button" class="link-button" data-delete-rule="${rule.id}">видалити</button></td>
      </tr>`);

    element('rule-list').innerHTML = rules.length
      ? `<div class="table-scroll">
           <table class="table">
             <thead><tr><th>Пакет</th><th>Тема</th><th>Підрозділ</th><th></th></tr></thead>
             <tbody>${rows.join('')}</tbody>
           </table>
         </div>`
      : '<div class="empty">Правил ще немає: усі питання йдуть до підрозділу за замовчуванням.</div>';

    element('rule-list').querySelectorAll('[data-delete-rule]').forEach((button) => {
      button.addEventListener('click', async () => {
        const deleted = await runAction(element('rule-message'), () => backend.deleteRule(Number(button.dataset.deleteRule)), 'Видалено');
        if (deleted) renderRules();
      });
    });
  }

  element('rule-topic').insertAdjacentHTML('beforeend', context.topics
    .map((topic) => `<option>${escapeHtml(topic)}</option>`)
    .join(''));

  element('rule-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const rule = {
      package: element('rule-package').value.trim(),
      topic: element('rule-topic').value,
      unitId: Number(element('rule-unit').value),
    };
    const message = element('rule-message');
    if (!rule.package && !rule.topic) {
      showMessage(message, 'Вкажіть пакет або тему', true);
      return;
    }
    const added = await runAction(message, () => backend.addRule(rule), 'Правило додано');
    if (added) {
      element('rule-package').value = '';
      renderRules();
    }
  });

  /* ---------- Співробітники ---------- */

  async function renderStaff() {
    const members = await backend.listStaff();
    const rows = members.map((member) => `
      <tr>
        <td>${escapeHtml(member.fullName)}</td>
        <td>${escapeHtml(member.email)}</td>
        <td>${escapeHtml(member.unitId ? unitName(member.unitId) : '-')}</td>
        <td>${escapeHtml(ROLE_LABELS[member.role] || member.role)}</td>
        <td>${member.userId === context.me.userId ? '' : `<button type="button" class="link-button" data-remove="${escapeHtml(member.userId)}">забрати доступ</button>`}</td>
      </tr>`);

    element('staff-list').innerHTML = `
      <div class="table-scroll">
        <table class="table">
          <thead><tr><th>Співробітник</th><th>Пошта</th><th>Підрозділ</th><th>Роль</th><th></th></tr></thead>
          <tbody>${rows.join('')}</tbody>
        </table>
      </div>`;

    element('staff-list').querySelectorAll('[data-remove]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!confirm('Забрати доступ у цього співробітника?')) return;
        const removed = await runAction(element('staff-message'), () => backend.removeStaff(button.dataset.remove), 'Доступ забрано');
        if (removed) renderStaff();
      });
    });
  }

  element('staff-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const member = {
      email: element('staff-email').value.trim(),
      fullName: element('staff-name').value.trim(),
      unitId: Number(element('staff-unit').value) || null,
      role: element('staff-role').value,
    };
    const message = element('staff-message');
    if (member.role !== 'admin' && !member.unitId) {
      showMessage(message, 'Експертові й керівнику потрібен підрозділ', true);
      return;
    }
    const saved = await runAction(message, () => backend.setStaff(member), 'Призначено');
    if (saved) {
      element('staff-email').value = '';
      element('staff-name').value = '';
      renderStaff();
    }
  });

  renderUnits();
  renderRules();
  renderStaff();
}
