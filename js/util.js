/**
 * Дрібні допоміжні функції: текст, дати, пакети.
 * Нічого не знають про сторінку й дані сайту.
 */

const HTML_ENTITIES = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Екранує текст перед вставкою в HTML. Усі тексти з даних ідуть у сторінку лише через цю функцію. */
export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

/** '2026-12-04' або '2026-12-04T10:00:00Z' → '04.12.2026'. Не дата - порожній рядок. */
export function formatDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(isoDate || ''));
  return match ? `${match[3]}.${match[2]}.${match[1]}` : '';
}

/** '9:34' → 574 (хвилин від початку доби). Потрібно, щоб упорядкувати питання однієї зустрічі. */
export function timeToMinutes(time) {
  const [hours, minutes] = String(time || '0:0').split(':').map(Number);
  return hours * 60 + (minutes || 0);
}

/** Поле «пакет» у даних - рядок: '3', '5, 7' або 'ПМД'. Повертає список. */
export function splitPackages(value) {
  return String(value || '')
    .split(/[,;]\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** '3' → 'Пакет 3'; назву без номера ('ПМД') лишає як є. */
export function packageLabel(packageName) {
  return /^\d+$/.test(packageName) ? `Пакет ${packageName}` : packageName;
}

/** Порядок пакетів: спершу номери за зростанням, потім назви за абеткою. */
export function comparePackages(a, b) {
  const rank = (name) => (/^\d+$/.test(name) ? Number(name) : Infinity);
  return rank(a) - rank(b) || a.localeCompare(b, 'uk');
}
