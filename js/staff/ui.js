/**
 * Дрібниці інтерфейсу сторінки співробітників.
 */

export const element = (id) => document.getElementById(id);

/** Показує повідомлення під формою: зелене (успіх) або червоне (помилка). */
export function showMessage(target, text, isError = false) {
  target.textContent = text;
  target.className = `message ${isError ? 'is-error' : 'is-ok'}`;
}

/**
 * Виконує дію з бекендом і пише результат у блок повідомлення.
 * @returns {Promise<boolean>} чи вдалося
 */
export async function runAction(messageTarget, action, successText = 'Збережено') {
  try {
    await action();
    showMessage(messageTarget, successText);
    return true;
  } catch (error) {
    showMessage(messageTarget, error.message, true);
    return false;
  }
}

export const ROLE_LABELS = {
  expert: 'експерт',
  publisher: 'керівник підрозділу',
  admin: 'адміністратор',
};
