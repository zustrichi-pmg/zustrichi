/**
 * Сторінка співробітників: вхід і перемикання вкладок.
 *
 * Вкладки живуть в окремих файлах:
 *   questions.js - питання закладів (усі співробітники);
 *   admin.js     - довідник підрозділів, правила розподілу, співробітники (адміністратор).
 *
 * Спільне для вкладок лежить в об'єкті context (див. openWorkspace).
 */
import { IS_DEMO, loadBackend } from '../backend.js?v=20261208j';
import { loadSiteData } from '../data.js?v=20261208j';
import { createRanker } from '../search.js?v=20261208j';
import { setupAdminTabs } from './admin.js?v=20261208j';
import { setupQuestionsTab } from './questions.js?v=20261208j';
import { ROLE_LABELS, element, showMessage } from './ui.js?v=20261208j';

const TABS = ['questions', 'routing', 'staff'];

let backend;

function showSection(visibleId) {
  for (const id of ['login', 'no-role', 'workspace']) {
    element(id).hidden = id !== visibleId;
  }
}

function showTab(tab) {
  for (const name of TABS) {
    element(`tab-${name}`).hidden = name !== tab;
  }
  element('tabs').querySelectorAll('button').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tab === tab);
  });
}

async function openWorkspace(me) {
  // Відповіді із зустрічей потрібні, щоб показати під питанням закладу схожі наявні відповіді.
  // Якщо вони не завантажились, сторінка працює без підказок.
  let site = null;
  try {
    site = await loadSiteData();
  } catch (error) {
    console.error(error);
  }

  const context = {
    backend,
    me,                                           // хто увійшов: { userId, fullName, unitId, role }
    units: await backend.listUnits(),             // довідник підрозділів; оновлюється через reloadUnits
    topics: site ? [...new Set(site.answers.map((answer) => answer.topic))].sort() : [],
    answersByKey: site ? site.byKey : new Map(),
    ranker: site ? createRanker(site.answers) : null,
    async reloadUnits() {
      context.units = await backend.listUnits();
    },
  };

  const unit = context.units.find((item) => item.id === me.unitId);
  element('staff-user-name').textContent = [me.fullName, unit?.name, ROLE_LABELS[me.role]].filter(Boolean).join(' · ');
  element('staff-user').hidden = false;

  const questionsTab = setupQuestionsTab(context);
  if (me.role === 'admin') {
    document.querySelectorAll('[data-admin-only]').forEach((button) => { button.hidden = false; });
    setupAdminTabs(context, { onUnitsChanged: questionsTab.refresh });
  }

  showSection('workspace');
  showTab('questions');
}

/** Показує вхід, «доступ не надано» або робочу частину - залежно від того, хто увійшов. */
async function route() {
  const me = await backend.currentStaff();
  element('staff-user').hidden = true;

  if (!me) {
    showSection('login');
  } else if (!me.isStaff) {
    element('staff-user-name').textContent = me.email;
    element('staff-user').hidden = false;
    showSection('no-role');
  } else {
    await openWorkspace(me);
  }
}

async function start() {
  // Сторінку співробітників не можна показувати в рамці на чужому сайті (захист від підміни кліків).
  // Надійніший захист - заголовок сервера frame-ancestors; GitHub Pages заголовків не дає.
  if (window.top !== window.self) {
    document.body.textContent = 'Цю сторінку не можна відкривати в рамці. Відкрийте її окремою вкладкою.';
    return;
  }
  element('demo-bar').hidden = !IS_DEMO;
  backend = await loadBackend();

  element('login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const message = element('login-message');
    try {
      await backend.signIn(element('login-email').value, element('login-password').value);
      message.textContent = '';
      // Після справжнього входу сторінка відкривається начисто: так обробники кнопок
      // гарантовано навішуються один раз. У демо вхід живе лише в пам'яті сторінки.
      if (IS_DEMO) await route();
      else location.reload();
    } catch (error) {
      showMessage(message, error.message, true);
    }
  });

  element('sign-out').addEventListener('click', async () => {
    await backend.signOut();
    location.reload();   // найпростіший спосіб прибрати зі сторінки все, що бачив користувач
  });

  element('tabs').querySelectorAll('button').forEach((button) => {
    button.addEventListener('click', () => showTab(button.dataset.tab));
  });

  await route();
}

start().catch((error) => {
  console.error(error);
  showSection('login');
  showMessage(element('login-message'), 'Не вдалося з’єднатися з базою. Оновіть сторінку.', true);
});
