/**
 * Вибір бекенда - місця, де зберігаються питання закладів і робота співробітників.
 *
 *   звичайна адреса сторінки  → база Supabase (backend-supabase.js);
 *   адреса з ?demo            → демонстрація (backend-demo.js): вигадані дані в пам'яті
 *                               сторінки, нічого нікуди не надсилається.
 *
 * Обидва бекенди мають однаковий набір функцій (перелік - на початку backend-supabase.js),
 * тому решта коду не знає, з яким із них працює.
 */
export const IS_DEMO = new URLSearchParams(location.search).has('demo');

export async function loadBackend() {
  const module = IS_DEMO
    ? await import('./backend-demo.js?v=20261208e')
    : await import('./backend-supabase.js?v=20261208e');
  return module.backend;
}
