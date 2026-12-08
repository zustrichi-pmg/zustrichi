/**
 * Налаштування сайту. Єдине місце, де записано адресу бази.
 *
 * Ключ тут - публічний (publishable): він і має бути в коді сторінки. Доступ до даних
 * обмежують правила в самій базі (backend/migrations), а не таємність ключа.
 * Переїзд на іншу базу Supabase = замінити ці два рядки.
 */
export const SUPABASE_URL = 'https://jtykoofjboxrtljbpfrj.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_DA_6xZr7UPRLCT7JefVvoQ_FRgveAAg';

/**
 * Форма питань для закладів на відкритому сайті.
 * false - форму не видно (поки немає рішення про запуск і тексту згоди на обробку даних);
 * її можна відкрити адресою з ?ask (справжня база) або ?demo (демонстрація, нічого не надсилається).
 * true - вкладка «Поставити питання» є в усіх.
 */
export const ASK_ENABLED = false;
