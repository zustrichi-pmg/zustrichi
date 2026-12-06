/**
 * Налаштування сайту. Єдине місце, де записано адресу бази.
 *
 * Ключ тут - публічний (publishable): він і має бути в коді сторінки. Доступ до даних
 * обмежують правила в самій базі (backend/migrations), а не таємність ключа.
 * Переїзд на іншу базу Supabase = замінити ці два рядки.
 */
export const SUPABASE_URL = 'https://jtykoofjboxrtljbpfrj.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_DA_6xZr7UPRLCT7JefVvoQ_FRgveAAg';
