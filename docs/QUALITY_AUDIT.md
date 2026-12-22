# Технический аудит качества OurWishlist

## 22 декабря 2026: среда разработки и две регрессии WebKit

- Исходный аудит: `f68718d`. Промежуточная интеграция с календарём: `fab8302`. Итоговая база с ценой: `8081279`. Основная пользовательская рабочая копия и production не изменялись.
- В меню идей Escape возвращает фокус раскрывающему элементу даже после касания; обучение обрабатывает Escape, когда в WebKit фокус оказывается на body. Исходные два падавших теста прошли без ослабления проверок.
- Windows, Node 26.15.1, Playwright 1.66.1, синтетические Supabase/Telegram: 33 unit и 309 браузерных кейсов Chromium, Firefox, WebKit прошли. Отдельно: 12 сценариев категорий, 9 календаря, 12 цены; ещё 9 целевых проверок кнопки и axe на React preview. Оба режима оформления пройдены в трёх движках. Windows-пути отдельных локальных серверов собираются через fileURLToPath. В тесте нижнего отступа замер viewport и положения кнопки синхронизирован без снижения порога. Сборка Pages проверена повторно из чистого Windows checkout: зафиксированы переводы строк только двух HTML и сгенерированных JS/CSS.
- Сборка TypeScript/Vite, проверка Pages, ESLint, Prettier, `npm audit` (0 известных уязвимостей) и локальный Gitleaks 8.30.1 (0 находок в подготовленных изменениях). Lighthouse 13.9.0, один локальный прогон: performance 93, accessibility 100, best practices 96. Это не замер сети или производительности на физическом телефоне.
- Новая проверка на GitHub подтверждается только зелёным запуском для точного head PR. Ни скриншоты, ни трассы, ни профили внешних служб не включены в git. Сценарии, ограничения, матрица доступности: [TEST_COVERAGE](TEST_COVERAGE.md), [TOOLING_AUDIT](TOOLING_AUDIT.md).

## Предыдущий аудит

**Дата аудита:** 21 декабря 2026 года  
**Репозиторий:** https://github.com/Tomik312/our-wishlist  
**Рабочая версия:** https://tomik312.github.io/our-wishlist/  
**Базовый commit до аудита:** `4cc20de93371e51b3dd422c7cd16dd24faee330d`  
**Основной PR:** https://github.com/Tomik312/our-wishlist/pull/92 (слит)  
**Финальный deployment PR:** https://github.com/Tomik312/our-wishlist/pull/93 (слит)  
**Merge commits:** `d5718e9d65e5f040d74a628dbb271485a9324b29`, `dd0d8892fed95828ef8944dc2dd8013c2f235fdd`  
**Актуальный main commit:** `dd0d8892fed95828ef8944dc2dd8013c2f235fdd`

> Основные исправления находятся в `main`. PR #92 и PR #93 прошли CI и слиты. Миграция прав применена и проверена. Обе Edge Functions активны: `ourwishlist-api` version 7, `ourwishlist-telegram` version 24; их live source совпадает с `main`. GitHub Pages после PR #93 успешно развёрнут (run `50708256947`). Post-merge CI для текущего `main` выполняется (run `50708258063` на момент обновления отчёта).

> **Уточнение от 22 декабря 2026 г.** Ниже сохранён исторический аудит PR #92–93; описание vanilla JS и SHA относятся к тому релизу, а не к текущему интерфейсу. После миграции на React + TypeScript текущий срез и доказательства находятся в [PROJECT_STATE.md](../PROJECT_STATE.md), [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITY.md](SECURITY.md), [TESTING.md](TESTING.md) и [NEXT_TASKS.md](../NEXT_TASKS.md). Не считать старый production-снимок повторной проверкой текущей сборки.

## 1. Краткое резюме

OurWishlist — мобильное приложение и Telegram Mini App, построенное на одном HTML-файле с vanilla JavaScript, Supabase Auth/PostgreSQL/Realtime и двумя серверными Edge Functions. Десктопная адаптация вторична.

Аудит обнаружил риски в привилегиях PostgreSQL, рассинхронизации кода API и реально развернутой Edge Function, обработке ответов Supabase при нулевом количестве изменённых строк, восстановлении списка после потери Realtime, а также контрастности части текста светлой темы.

Основные исправления реализованы и слиты через PR #92 и #93. Существующие функции, таблицы и RLS-политики сохранены; миграция прав применена к production и проверена. Новые браузерные тесты используют in-memory Supabase-мок и не создают тестовые данные в production.

## 2. Состояние проекта до аудита

### Исходное состояние
- Основная ветка: `main`.
- Базовый commit: `4cc20de93371e51b3dd422c7cd16dd24faee330d` (после PR #91).
- Открытых PR до аудита не было.
- Все предыдущие PR вплоть до #91 были слиты.
- На базовом commit GitHub Actions `Validate OurWishlist` завершился успешно.
- GitHub Pages deployment после PR #91 завершился успешно.
- Основной интерфейс и значительная часть поведения приложения находятся в `index.html`; размер файла после изменений — около 363 KB.
- Есть Playwright, smoke checks, GitHub Actions, SQL bootstrap и миграции Supabase.
- Переписка по внешней ссылке на предыдущий чат не была доступна как полный текст внутри этой рабочей сессии. Для понимания проекта использованы доступная сохранённая история и текущие данные GitHub/Supabase.

### Основные компоненты

| Компонент | Назначение |
| --- | --- |
| `index.html` | мобильный интерфейс, навигация, желания, темы, onboarding, интеграция Telegram |
| `supabase/functions/ourwishlist-api` | проверка Supabase-сессии и Telegram initData, привязка устройства к Telegram ID, профили, уведомления |
| `supabase/functions/ourwishlist-telegram` | Telegram webhook и команда `/start` |
| `supabase/migrations` | SQL-изменения схемы и прав |
| `supabase_setup.sql` | bootstrap-схема |
| `scripts/smoke-check.mjs` | статические регрессионные проверки |
| `tests/browser/ourwishlist.spec.mjs` | Playwright-сценарии |
| `.github/workflows/validate.yml` | CI для smoke checks и браузерной матрицы |

## 3. Проверка production Supabase до исправлений

Проверки выполнялись read-only SQL-запросами и Supabase Advisors. Пользовательские строки таблиц не выгружались. До применения новой миграции production-данные не изменялись.

### RLS и политики

RLS включён на всех пяти таблицах приложения:

- `wishlist_rooms`
- `wishlist_members`
- `wishlist_items`
- `wishlist_profiles`
- `wishlist_device_identities`

Клиентские политики для комнат, участников и желаний ограничивают доступ ролью `authenticated` и членством текущего пользователя. Политики желаний проверяют собственную запись членства по `auth.uid()`. У таблиц профилей и привязок устройств нет клиентских политик — это намеренное серверное ограничение.

Функции `create_wishlist_room()` и `join_wishlist_room(text)`:
- работают с `SECURITY DEFINER`;
- используют пустой `search_path`;
- не доступны роли `anon`;
- доступны роли `authenticated`;
- проверяют `auth.uid()`.

Функция присоединения блокирует строку комнаты на время проверки лимита участников, что защищает от параллельного занятия последнего места.

### Результаты Supabase Advisors

- **RLS Enabled No Policy (INFO):** относится к `wishlist_profiles` и `wishlist_device_identities`. Прямого клиентского доступа к ним нет; Edge Function использует серверный `service_role`. Не добавляли клиентские политики ради устранения предупреждения.
- **SECURITY DEFINER executable by authenticated (WARN):** относится к `create_wishlist_room()` и `join_wishlist_room(text)`. Это необходимые RPC создания/присоединения; обе функции проверяют `auth.uid()`, используют пустой `search_path`, а `anon` не может их вызывать.
- **Anonymous Access Policies (WARN):** связано с использованием Supabase Anonymous Auth. Клиентские сессии получают роль `authenticated`; политики дополнительно проверяют членство в комнате и собственный `auth.uid()`.
- **Leaked Password Protection Disabled (WARN):** функция паролей не является текущим способом входа в OurWishlist, но при добавлении парольной авторизации настройку следует включить.
- **Unused Index (INFO):** `wishlist_rooms_created_by_idx` оставлен без изменений; одной статистики низкой нагрузки недостаточно, чтобы безопасно удалить индекс.

### Обнаруженная проблема привилегий — высокий приоритет

До миграции у роли `anon` имелись лишние привилегии `TRUNCATE`, `REFERENCES`, `TRIGGER` и `MAINTAIN` для таблиц комнат, участников и желаний. У `authenticated` помимо нужных CRUD/SELECT были те же специальные права.

Особенно важно: `TRUNCATE` не контролируется RLS, поэтому его нельзя рассматривать как обычную операцию, защищённую строковыми политиками.

Также эти привилегии присутствовали в `ALTER DEFAULT PRIVILEGES` для будущих таблиц схемы `public`.

**Выполненное исправление:** отдельная миграция сбрасывает права `anon` и `authenticated` на трёх публичных таблицах, затем возвращает только требуемые разрешения:
- `authenticated`: SELECT комнат и записей членства;
- `authenticated`: SELECT/INSERT/UPDATE/DELETE желаний;
- `anon`: прямой доступ к этим таблицам отсутствует.

Default privileges для новых таблиц также ограничиваются. Права `service_role` не отзываются. RLS и политики не изменяются.

**Production-статус:** миграция `20261221012703_harden_wishlist_table_grants` применена. Read-only SQL-проверка подтвердила ожидаемые права для `anon`, `authenticated` и `service_role`; RLS остался включён на всех пяти таблицах, политики не изменились. Удалён только дублирующий неуникальный индекс Telegram ID, уникальный индекс сохранён.

### Индексы

На `wishlist_profiles.telegram_id` существовали уникальный индекс ограничения и отдельный неуникальный индекс с тем же ключом. Применённая миграция удалила только дублирующий неуникальный индекс; уникальное ограничение осталось.

Индекс `wishlist_rooms_created_by_idx` отмечался Advisor как неиспользуемый, но не удалялся: маленький объём данных и статистика использования сами по себе не доказывают, что индекс не нужен для будущего сценария или внешнего ключа.

### Миграционная история

В истории production Supabase зарегистрировано семь исходных миграций, но в текущем GitHub-дереве есть только четыре соответствующих ранних SQL-файла. Три ранних файла не удалось найти в истории GitHub по их путям.

SQL этих миграций не восстанавливался догадками. Это ограничивает возможность полностью воспроизвести новую пустую Supabase-базу только из текущего каталога миграций. Для полной воспроизводимости нужно восстановить оригинальные файлы из резервной копии либо позже документированно сформировать baseline.

## 4. Обнаруженные проблемы и исправления

| Приоритет | Обнаруженная проблема | Выполненное исправление |
| --- | --- | --- |
| Высокий | Лишние специальные права PostgreSQL у `anon` и `authenticated` | Отдельная миграция минимальных прав и корректировка default privileges |
| Высокий | Развернутая `ourwishlist-api` отличалась от версии в GitHub и не содержала проверки привязки Telegram ID к текущей Supabase-сессии | Развёрнутая version 7 проверяет привязку, строго валидирует initData и скрывает внутренние ошибки от клиента |
| Высокий | Серверные ошибки PostgreSQL/Telegram могли попадать в ответ клиенту | Внутренние детали остаются в серверных логах; клиент получает общий текст ошибки |
| Средний | UPDATE/DELETE мог вернуть ноль строк без ошибки, но UI мог считать действие успешным | Все ключевые изменения запрашивают затронутую строку через `select(...).maybeSingle()` |
| Средний | При потере Realtime резервная сверка обнаруживала только удаления | При недоступном Realtime сверяется полный снимок: добавления, изменения и удаления |
| Средний | События старого Realtime-канала и устаревшие ответы профиля могли обновить неактуальную комнату | События и ответы привязаны к идентификатору текущей комнаты и канала |
| Средний | Повторное подключение Realtime не гарантировало полной повторной загрузки | После `SUBSCRIBED` выполняется восстановительная загрузка списка и профилей |
| Средний | Telegram-уведомление могло задержать интерфейс после сохранённого действия | Уведомления запускаются без блокировки UI; серверный запрос имеет таймаут |
| Средний | Ошибка вставки стартовых примеров могла создать ложное впечатление, что сама комната не создана | Комната остаётся подключённой; сообщение объясняет частичный успех |
| Средний | Часть второстепенного текста светлой темы имела контраст ниже 4.5:1 | Затемнены служебные подписи, описания и placeholder; добавлен тест контрастности |
| Низкий | Onboarding вставлял динамический текст через `innerHTML` | Заменено на DOM text node и `replaceChildren` |
| Низкий | Версия Supabase JS подключалась по плавающему major-тегу | Закреплена проверенная версия `2.120.1` |
| Низкий | Telegram webhook не был представлен в GitHub | Исходник добавлен в репозиторий и развёрнут как version 24 с проверкой секрета, лимитом тела запроса и таймаутами |
| Низкий | Лишние CI-прогоны могли продолжаться после появления нового коммита той же ветки | Добавлена GitHub Actions concurrency-группа с отменой устаревших прогонов |

## 5. Изменения в приложении

PR #92 вносит изменения в следующие компоненты:

- `index.html` — контроль сохранённых операций, восстановление синхронизации, безопасные сообщения об ошибках, контрастность, отсутствие блокировки уведомлениями.
- `supabase/functions/ourwishlist-api/index.ts` — защита API.
- `supabase/functions/ourwishlist-telegram/index.ts` — версионируемый исходник Telegram webhook; обновление production-функции вынесено в финальный этап.
- `supabase/config.toml` — явная конфигурация `verify_jwt = false` для функций, которые самостоятельно проверяют запрос.
- `supabase/migrations/20261221012703_harden_wishlist_table_grants.sql` — права таблиц.
- `supabase_setup.sql` — согласованный bootstrap.
- `tests/browser/ourwishlist.spec.mjs` — in-memory Supabase, сценарии данных и мобильная матрица.
- `scripts/smoke-check.mjs` — регрессионные проверки.
- `docs/browser-testing.md` — инструкция тестов.
- `docs/SUPABASE.md` — архитектура и процедура развёртывания.
- `.github/workflows/validate.yml` — отмена устаревших CI-прогонов.

Полный список файлов и diff доступен в [Pull Request #92](https://github.com/Tomik312/our-wishlist/pull/92).

## 6. Мобильная и Telegram-проверка

Проект сохраняет mobile-first подход. К существующим проверкам добавлены ширины:
- 320 px;
- 360 px;
- 375 px;
- 390 px;
- 414 px;
- 430 px.

Существующие сценарии также охватывают горизонтальную ориентацию 844 × 390 px и десктоп 1440 × 900 px.

Автоматизированные проверки выполняют браузерную эмуляцию Telegram WebApp API, но не запускают настоящий Telegram WebView. Проверка физического телефона, настоящей экранной клавиатуры и Telegram-клиента остаётся отдельной ручной задачей.

## 7. Тестирование

### Разделение типов проверки

- **Smoke checks:** статические проверки структуры кода, SQL-миграции и ключевых безопасных условий.
- **Playwright:** Chromium, Firefox и WebKit.
- **In-memory Supabase:** CRUD, RPC, Realtime, нулевые ответы UPDATE/DELETE, частичное создание комнаты и задержанные уведомления. Эти тесты не обращаются к production базе.
- **Production Supabase:** read-only проверка RLS, политик, прав, функций, индексов и миграционной истории; отдельная миграция минимальных прав применена и повторно проверена.
- **Telegram:** проверка кода и эмулируемого SDK; реальный физический клиент не эмулируется.

### Результаты CI

- PR #92: run [50707251248](https://github.com/Tomik312/our-wishlist/actions/runs/50707251248) завершился успешно; Playwright **69/69 passed** (23 Chromium, 23 Firefox, 23 WebKit). Артефакт: [browser evidence #17398956629](https://github.com/Tomik312/our-wishlist/actions/runs/50707251248/artifacts/17398956629).
- PR #93: run [50707930391](https://github.com/Tomik312/our-wishlist/actions/runs/50707930391) завершился успешно; Playwright **69/69 passed** (23 Chromium, 23 Firefox, 23 WebKit). Артефакт: [browser evidence #17398673671](https://github.com/Tomik312/our-wishlist/actions/runs/50707930391/artifacts/17398673671).
- Smoke validation прошла в обоих workflow.
- GitHub Pages после PR #92: run [50707527701](https://github.com/Tomik312/our-wishlist/actions/runs/50707527701) — build и Deploy to GitHub Pages успешны.
- GitHub Pages после PR #93: run [50708256947](https://github.com/Tomik312/our-wishlist/actions/runs/50708256947) — build и Deploy to GitHub Pages успешны.
- Post-merge CI после PR #92: run [50707529940](https://github.com/Tomik312/our-wishlist/actions/runs/50707529940) завершился успешно.
- Post-merge CI после PR #93: run [50708258063](https://github.com/Tomik312/our-wishlist/actions/runs/50708258063) завершился успешно.

## 8. Производительность

В рамках этого этапа выполнены изменения, уменьшающие задержку пользовательских действий и восстанавливающие данные при сетевых сбоях:
- необязательные Telegram-уведомления не блокируют завершение действий;
- синхронизация запрашивает полный снимок только когда Realtime недоступен;
- активное редактирование и ожидающие действия защищены от перезаписи фоновым снимком;
- старые ответы и обработчики канала игнорируются.

**Lighthouse/Core Web Vitals до и после не измерялись.** Нет подтверждённых значений LCP, INP, CLS или TBT; численные улучшения не заявляются. Отдельная нагрузочная проверка на физическом слабом телефоне также не выполнялась.

## 9. Supabase deployment и публикация

### Production deployment status

1. **SQL migration:** applied as `20261221012703_harden_wishlist_table_grants`; the migration history contains eight versions. Privileges, RLS status, policies and Telegram profile indexes were verified after application.
2. **API Edge Function:** deployed as active version 7 with `verify_jwt = false`. Retrieved live source matched the GitHub `main` source byte-for-byte.
3. **GitHub Pages:** run 50708256947 built and deployed the main commit `dd0d889` successfully.
4. **Telegram webhook:** deployed as active version 24 with `verify_jwt = false`. Retrieved live source matches `main` byte-for-byte; the Mini App URL is `?v=d5718e9d65e5f040d74a628dbb271485a9324b29`. GET health-check of the public function endpoint returned `OurWishlist Telegram webhook is running`.

## 10. Известные ограничения и непроверенные области

- Полный текст предыдущего чата по ссылке не был доступен в этой сессии. Использованы сохранённая история и GitHub/Supabase.
- Три ранних SQL-файла миграций отсутствуют в текущем дереве и не восстановлены.
- In-memory Supabase не заменяет тест реальной конкурентной работы PostgreSQL на staging.
- Не выполнялась проверка на физическом устройстве с настоящим Telegram WebView.
- Не проводилось измерение Core Web Vitals/Lighthouse на реальном мобильном устройстве.
- Проверка Telegram initData и API-ошибок в CI является статической и/или mock-based; production Edge Function API version 7 и webhook version 24 были развёрнуты и их исходники сверены с `main`.
- GET health-check webhook выполнен. Реальный POST Telegram `/start` и доставка сообщения не проверялись, чтобы не отправлять тестовое сообщение без выделенного тестового чата.
- Webhook secrets не читались и не выводились; их фактическое наличие подтверждается только контролируемой проверкой `/start`.
- Supabase Advisors выдал ожидаемые предупреждения о RLS без политик на серверных таблицах `wishlist_profiles` и `wishlist_device_identities`, а также об `SECURITY DEFINER` RPC и доступе через Supabase Anonymous Auth. Эти механизмы сохранены намеренно: функции проверяют `auth.uid()`, используют пустой `search_path`, а строки ограничиваются членством.
- Advisor также сообщает, что Leaked Password Protection выключена. Приложение использует Supabase Anonymous Auth; если в будущем появится парольная авторизация, эту настройку нужно включить.
- Финальные выводы по production grants основаны на read-only SQL-проверках после применения миграции.

## 11. Итоговый статус

| Область | Статус |
| --- | --- |
| Инвентаризация GitHub и истории | Выполнена |
| Read-only аудит Supabase/RLS | Выполнен |
| Исправления кода и SQL | PR #92 и #93 слиты |
| Playwright Chromium/Firefox/WebKit | PR #92 и #93: по 69/69 тестов пройдено в каждом workflow |
| Применение миграции production | Выполнено; версия 20261221012703, права и RLS проверены |
| `ourwishlist-api` | Развёрнута version 7, live source совпадает с main |
| `ourwishlist-telegram` | Version 24 ACTIVE; verify_jwt=false; live source совпадает с main |
| GitHub Pages после PR #93 | Deployment run 50708256947 завершён успешно |
| Физическая проверка Telegram | Не выполнена |
| Lighthouse/Core Web Vitals | Не измерялись |

**Подтверждённое состояние:** код PR #92 и #93 слит в `main`; миграция применена; обе Edge Functions обновлены и сверены с `main`; GitHub Pages после PR #93 развернут; post-merge CI run 50708258063 завершился успешно. Не выполнены только физическая проверка Telegram WebView, реальная отправка `/start` в контролируемый чат и измерение Core Web Vitals.
