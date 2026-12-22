# Карта проверок — 22 декабря 2026

Это аудит наличия сценариев, не отчёт об успешном выполнении. Итоги запуска — `TESTING.md` и `QUALITY_AUDIT.md`. Ниже `browser` означает `tests/browser/ourwishlist.spec.mjs`. Его `installSafeAppMocks` подменяет Telegram и Supabase и блокирует production API. Такие тесты не доказывают серверную изоляцию.

| Сценарий | Найденная автоматизация | Граница проверки |
| --- | --- | --- |
| Добавление, редактирование, удаление, выполнение | browser: `wish CRUD, priority and completion require confirmed database writes` | Ответы БД имитируются |
| Приоритеты | `wish priority controls expose three levels and priority sorting on mobile` | UI и сортировка |
| Категории | `category rollout`: `create, reclassify, filter and sync at …`; старые схемы и rollback | Отдельный `npm run test:categories`, fixture, не live migration |
| Примерная цена | `npm run test:price`: сумма, 0, отсутствие значения, старая схема, отключённая функция | Синтетический браузерный стенд, не реальные суммы пары |
| Календарь | `npm run test:plans`: создание, редактирование, партнёрское обновление, разные часовые пояса, старая схема и отключение | Синтетический браузерный стенд, не реальные аккаунты или устройство |
| Поиск и фильтры | `250 wishes: clearing search and dashboard links keep distant cards reachable`; `Duet: no fabricated member when disconnected or alone; top search filters without opening tools` | Мокированный список |
| Общий доступ и приглашения | `a full invitation can be pasted into the room code field`; `startup: a verified list is usable without waiting for profiles or an invitation code` | Реальное присоединение двух аккаунтов не подтверждено |
| Синхронизация | `a healthy ID scan recovers a missed insert and returns to compact polling`; `reconnection retries a full snapshot invalidated by a newer event`; `edit conflict: received changes to the same field do not overwrite either partner's draft` | События партнёра имитируются; unit `wish-sync.test.mjs`, `wish-edit.test.mjs` дополняют это |
| Выход | `startup: metadata arriving after leaving a room cannot restore its code or names`; `dark priority hover and shared-list exit confirmation remain readable` | Не доказывает отзыв серверного доступа |
| Внешние ссылки | CRUD проверяет `href` после создания/редактирования | Реальный переход и все опасные URL не покрыты этим утверждением |
| Темы | `theme toggle changes the welcome hero for both themes`; проверки контраста | Axe добавлен для мобильного home в обеих темах; не полный аудит всех экранов |
| Боковая панель | `mobile sidebar changes sections and closes after navigation`; desktop layout | Эмуляция viewport |
| Модальные окна, фокус | `Escape returns focus to the wish actions trigger`; `wish editor keyboard and cancel at …`; outside-tap popover | Требуется ручная проверка нативной клавиатуры |
| Ошибки | `startup failure keeps Retry available on the first visit: …`; CRUD подтверждённые записи | Смоделированные отказы |
| Загрузка | `slow SDK downloads show a loading message before the app starts` | Задержка SDK, не полный сетевой профиль |
| Медленный интернет | delayed reconciliation, held ID read, slow SDK | Реальный RTT/потери/переключение Wi-Fi–мобильная сеть не проверены |
| Touch и прокрутка | `swipe right completes a wish without intercepting scroll, drawer or card actions` | Синтетические события, не физический телефон |
| Safe areas, поворот, наложения | `mobile header keeps its menu and wordmark inside Telegram safe areas after rotation`; portrait no clipping; toast clears bottom controls | Telegram API mock |
| Экранная клавиатура | `focused shared-access and support fields stay visible when the mobile keyboard shrinks the viewport`; search reduced viewport | Изменение viewport вместо настоящей IME |
| Telegram WebView | `Telegram Mini App bootstrap uses the WebApp API mock and no live backend` | Настоящие iOS/Android WebView не запускались |

`playwright.config.mjs` объявляет Chromium, Firefox и WebKit, автоматически выбирает React через `react-root` в Pages HTML. Наличие проекта браузера не означает установленный движок или успешный запуск. Скриншоты на ошибках и отдельные снимки не равны полноценной baseline visual regression.

Перед выпуском: два изолированных staging-аккаунта и посторонняя пара; CRUD/приглашение/выход/Realtime; проверка запрета чужих данных; физические iOS и Android в Telegram с клавиатурой, safe areas, поворотом и сетью. Не использовать реальные рассылки или production-данные.
