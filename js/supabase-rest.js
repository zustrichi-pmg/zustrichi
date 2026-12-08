/**
 * Малий клієнт до Supabase на звичайному fetch - без сторонніх бібліотек.
 *
 * Навіщо свій: сайту потрібні лише вхід за поштою й паролем і кілька запитів до таблиць
 * та функцій бази. Стороння бібліотека з CDN - це чужий код, який виконується на сторінці
 * з доступом до сесії співробітника; тут увесь код, що ходить у базу, видно в одному файлі.
 *
 * Що вміє:
 *   rpc(назва, аргументи)                  виклик функції бази (PostgREST: /rest/v1/rpc/…)
 *   select / insert / update / remove      запити до таблиць (PostgREST: /rest/v1/…)
 *   auth.signIn / signOut / user           вхід співробітника (GoTrue: /auth/v1/…)
 *
 * Сесія співробітника лежить у sessionStorage: закрив вкладку - вийшов. Токен доступу
 * живе годину; перед запитом він за потреби оновлюється (refresh token). Після години
 * без жодного запиту сесія закривається сама.
 *
 * Чесно про межі: sessionStorage читає будь-який скрипт цієї сторінки. Захист від чужого
 * скрипта - не сховище, а те, що чужих скриптів на сторінці немає (Content-Security-Policy
 * в HTML: лише власні файли) і весь текст із бази екранується. Кукі HttpOnly були б
 * надійніші, але їх ставить лише власний сервер - це крок для розгортання в НСЗУ (README).
 *
 * Права на дані визначає база (Row Level Security), а не цей файл.
 */

const SESSION_KEY = 'zustrichi-staff-session';
const REFRESH_MARGIN_MS = 60 * 1000;   // оновлюємо токен за хвилину до завершення
const TIMEOUT_MS = 20 * 1000;
const IDLE_LIMIT_MS = 60 * 60 * 1000;  // година без запитів - сесія закривається

const SESSION_EXPIRED = 'Сесія закінчилась. Увійдіть знову';

/**
 * Текст помилки для людини. Службові тексти бази й сервера входу (англійською, з назвами
 * таблиць і правил) на сторінку не виводимо. Виняток - код P0001: це повідомлення, які
 * написані в самій базі для людини (raise exception у backend/migrations).
 */
function humanMessage(status, body) {
  const code = body?.code || body?.error_code || '';
  if (code === 'P0001' && body.message) return body.message;
  if (code === '42501') return 'Недостатньо прав для цієї дії';
  if (code === '23505') return 'Такий запис уже є';
  if (code === '23503') return 'Запис використовується в інших даних, тому дію відхилено';
  if (code === '23514' || code === '23502' || code === '22001') return 'Дані не пройшли перевірку: перевірте заповнення й довжину тексту';
  if (status === 429) return 'Забагато запитів. Спробуйте за кілька хвилин';
  if (status >= 500) return 'База тимчасово недоступна. Спробуйте за хвилину';
  return `Запит відхилено (код ${code || status})`;
}

/** Помилка з текстом для людини й кодом для коду (invalid_credentials, session_expired, network). */
class BackendError extends Error {
  constructor(message, code = '', status = 0) {
    super(message);
    this.code = code;
    this.status = status;   // код відповіді HTTP; 0 - відповіді не було
  }
}

function readSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    return session && session.accessToken && session.refreshToken ? session : null;
  } catch (error) {
    return null;
  }
}

function writeSession(session) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch (error) {
    // сховище недоступне (приватний режим): сесія живе до оновлення сторінки
  }
}

/** Відповідь GoTrue → сесія в нашому вигляді. */
function toSession(body) {
  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + (body.expires_in || 3600) * 1000,
    usedAt: Date.now(),
    user: { id: body.user?.id, email: body.user?.email },
  };
}

export function createClient(baseUrl, publicKey) {
  let session = readSession();
  let refreshing = null;   // один запит на оновлення токена, навіть якщо його чекають кілька запитів

  async function send(path, { method = 'GET', body, headers = {}, token = publicKey } = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response;
    try {
      response = await fetch(baseUrl + path, {
        method,
        headers: {
          apikey: publicKey,
          Authorization: `Bearer ${token}`,
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
        credentials: 'omit',          // кукі не використовуються
        referrerPolicy: 'no-referrer',
      });
    } catch (error) {
      throw new BackendError('Немає зв’язку з базою. Перевірте інтернет і спробуйте ще раз', 'network');
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch (error) {
      data = null;
    }
    if (!response.ok) {
      // PostgREST: { code, message }, GoTrue: { error_code, msg }
      throw new BackendError(humanMessage(response.status, data),
        data?.error_code || data?.code || String(response.status), response.status);
    }
    return data;
  }

  function setSession(next) {
    session = next;
    writeSession(next);
  }

  /** Чинний токен співробітника або null. За потреби оновлює його. */
  async function accessToken() {
    if (!session) return null;
    if (Date.now() - (session.usedAt || 0) > IDLE_LIMIT_MS) {
      await signOut();
      throw new BackendError(SESSION_EXPIRED, 'session_expired');
    }
    if (session.expiresAt - Date.now() > REFRESH_MARGIN_MS) return session.accessToken;

    if (!refreshing) {
      refreshing = send('/auth/v1/token?grant_type=refresh_token', {
        method: 'POST',
        body: { refresh_token: session.refreshToken },
      })
        .then((body) => setSession(toSession(body)))
        .catch((error) => {
          // Немає зв'язку або сервер входу лежить - сесія ще чинна, повторимо пізніше
          if (error.code === 'network' || error.status >= 500 || error.status === 429) throw error;
          setSession(null);   // токен відкликано або він застарів
          throw new BackendError(SESSION_EXPIRED, 'session_expired');
        })
        .finally(() => { refreshing = null; });
    }
    await refreshing;
    return session ? session.accessToken : null;
  }

  /**
   * Запит до даних: від імені співробітника, якщо він увійшов, інакше - анонімно.
   * anonymous: true - завжди без сесії. Так ідуть запити закладу (надіслати питання, стан за
   * кодом): їм сесія не потрібна, і прострочена сесія співробітника не має їм заважати.
   */
  async function data(path, { anonymous = false, ...options } = {}) {
    if (anonymous) return send(path, options);

    const token = await accessToken();
    if (!token) return send(path, options);
    try {
      const result = await send(path, { ...options, token });
      session.usedAt = Date.now();
      writeSession(session);
      return result;
    } catch (error) {
      if (error.status === 401) {   // токен не прийнято
        setSession(null);
        throw new BackendError(SESSION_EXPIRED, 'session_expired');
      }
      throw error;
    }
  }

  async function signOut() {
    const token = session?.accessToken;
    setSession(null);   // на цьому пристрої виходимо в будь-якому разі
    if (!token) return;
    try {
      await send('/auth/v1/logout?scope=local', { method: 'POST', token });
    } catch (error) {
      // сервер недоступний: токен доживе свою годину, оновити його вже нічим
    }
  }

  /** { status: 'eq.new', id: 'eq.5' } → 'status=eq.new&id=eq.5' */
  function query(params) {
    return Object.entries(params)
      .filter(([, value]) => value !== undefined && value !== null && value !== '')
      .map(([name, value]) => `${encodeURIComponent(name)}=${encodeURIComponent(value)}`)
      .join('&');
  }

  /** Зміна чи видалення без умови зачепили б усю таблицю - такого запиту не надсилаємо. */
  function requireFilters(filters) {
    if (!filters || !Object.keys(filters).length) throw new Error('Запит без умови відхилено');
  }

  return {
    /** Виклик функції бази. { anonymous: true } - без сесії співробітника. */
    rpc(name, args = {}, { anonymous = false } = {}) {
      return data(`/rest/v1/rpc/${encodeURIComponent(name)}`, { method: 'POST', body: args, anonymous });
    },

    /**
     * @param {string} table
     * @param {object} options  { columns, filters, order, limit }; фільтри - у записі PostgREST: { id: 'eq.5' }
     *                          columns обов'язкові: у таблиці питань співробітникові видно не всі колонки
     */
    select(table, { columns, filters = {}, order = '', limit = '' }) {
      if (!columns) throw new Error('Не вказано колонки запиту');
      return data(`/rest/v1/${encodeURIComponent(table)}?${query({ select: columns, ...filters, order, limit })}`);
    },

    /**
     * @param {object} options  { upsert: true } - оновити рядок, якщо такий ключ уже є;
     *                          { returning: 'id' } - повернути ці колонки нового рядка
     * @returns {Promise<object[]>} нові рядки, якщо задано returning, інакше порожній список
     */
    async insert(table, row, { upsert = false, returning = '' } = {}) {
      const prefer = [upsert ? 'resolution=merge-duplicates' : '', returning ? 'return=representation' : 'return=minimal'];
      const rows = await data(`/rest/v1/${encodeURIComponent(table)}?${query({ select: returning })}`, {
        method: 'POST',
        body: row,
        headers: { Prefer: prefer.filter(Boolean).join(',') },
      });
      return rows || [];
    },

    /**
     * @param {string} returning  колонки змінених рядків у відповіді
     * @returns {Promise<object[]>} змінені рядки (порожній список - умові не відповідав жоден рядок)
     */
    async update(table, filters, patch, returning = 'id') {
      requireFilters(filters);
      const rows = await data(`/rest/v1/${encodeURIComponent(table)}?${query({ ...filters, select: returning })}`, {
        method: 'PATCH',
        body: patch,
        headers: { Prefer: 'return=representation' },
      });
      return rows || [];
    },

    remove(table, filters) {
      requireFilters(filters);
      return data(`/rest/v1/${encodeURIComponent(table)}?${query(filters)}`, {
        method: 'DELETE',
        headers: { Prefer: 'return=minimal' },
      });
    },

    auth: {
      async signIn(email, password) {
        try {
          const body = await send('/auth/v1/token?grant_type=password', {
            method: 'POST',
            body: { email: String(email).trim(), password },
          });
          setSession(toSession(body));
        } catch (error) {
          if (error.code === 'network') throw error;
          if (error.status === 429) {
            throw new BackendError('Забагато спроб входу. Спробуйте за кілька хвилин', 'rate_limit');
          }
          if (error.status >= 500) throw error;
          if (error.code === 'email_not_confirmed') {
            throw new BackendError('Пошту облікового запису не підтверджено. Зверніться до адміністратора', error.code);
          }
          throw new BackendError('Пошта або пароль не підійшли', 'invalid_credentials');
        }
      },

      signOut,

      /** { id, email } того, хто увійшов, або null. */
      async user() {
        try {
          return (await accessToken()) ? session.user : null;
        } catch (error) {
          return null;
        }
      },
    },
  };
}
