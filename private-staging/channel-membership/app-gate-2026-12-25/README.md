# OurWishlist — source-only кандидат обязательной подписки

Работа 25.12.2026 после живой проверки двух **тестовых** Telegram-аккаунтов. Владелец выбрал правило для всех, включая существующие пары, с сохранением данных. Исходная проверяемая верcия продукта PR155 `1d100e9c0ef86d98824ddd96cb54cc82ecb9a721`. Никакой продуктовый код не импортирует эту папку. Ни один файл не исполняется на hosted Staging/production в рамках этого этапа. Все примеры и данные вымышлены.

## Содержимое и границы

- `DESIGN.md`: согласованное правило, ограничения сервера, этапы. До 5 минут от начала подтверждения, отрицательный результат отзывает, неизвестный результат не продлевает.
- `identity/`: проверка Telegram Mini App HMAC, Supabase getClaims/getUser, контракт привязки и replay. Оркестратор identity — самостоятельное исследование интерфейса, НЕ второй источник допуска. При интеграции использовать один серверный lease writer (transport), один DB-clock/CAS и одну авторитетную проверку актуальной привязки; совместить единицы времени и shared account key до применения.
- `transport/`: серверный observer и lease refresh, поддельный transport и storage adapter. Не публичный API. Для реальной интеграции требуется адаптер к атомарным SQL операциям; SQL fixture не drop-in RPC.
- `sql/`: локальный PostgreSQL 17.12 с отдельной fixture schema и synthetic rows. Проверяет существующее членство в комнате + строгий lease, ACL/RLS и привилегированные RPC. Скрипт создаёт только одноразовый локальный cluster, не подключается к Supabase. Нет миграции.
- `ui/`: самостоятельный вход/экран подписки в обеих темах. Gate стоит до app bootstrap в будущей интеграции, скрывает старый DOM/кэш, не присоединяет автоматически. Нормализация времени от server time; transient explicit recheck закрывает UI консервативно, backend может сохранить только исходный lease до expiry.
- `sync/`: строго ограниченная REST snapshot сверка, без Telegram вызова на каждом poll. Запрос к backend требует проверку актуальной session/binding/lease и room membership одним read operation; протокол здесь инъецирован синтетическими callbacks. Никаких Realtime изменений.
- `qa/`: аудит фактических путей PR155 (24 key blobs) и локальный read-only inventory guard; он не доказывает авторизацию. Внешние вызовы и рассылки не выполняются.
- `composed.test.mjs`: cross-module source fixture transport + gate + REST. Авторизация и storage callback синтетические; проверяет, что подписанный участник может получить только fixture своей комнаты, неподписанный/чужой не видит данные и две сессии прекращают чтение после отзыва, timeout не продлевает lease, чтение не делает повторный Telegram вызов. Это **не** hosted end-to-end доказательство.

## Повторить локальные проверки

Из этой папки в Node 24+: `node --test composed.test.mjs transport/*.test.mjs ui/gate.test.mjs sync/strict-sync.test.mjs identity/test/*.test.mjs`. Прототип UI можно исследовать только через локальный synthetic fixture, Chromium/WebKit browser tests с блокированием внешних запросов: `node ui/browser.test.cjs` (см. UI README для локального Playwright/бинарников; сначала `mkdir -p ui/evidence`). Native PostgreSQL: `python3 sql/run-path-lab.py /path/to/pg/bin /path/to/pg/share` (в приватном временном Unix socket или явно `--loopback-scram`). `python3 qa/owl-channel-surface-guard.py /path/to/exact-PR155-source`.

**Не использовать production config** или bot credentials, не применять SQL lab к настоящей базе, не принимать browser-side flags как grants. Проект не менялся, диагностический пилот остаётся отдельным.

## Осталось до полной Staging интеграции

1. Подтвердить отдельную тестовую среду Auth/Edge/PostgREST и закрытие старых Realtime событий (DELETE/Presence) для строгого режима. Не менять текущую рабочую публикацию и права. Обычная RLS не закрывает старые события DELETE; browser unsubscribe не security boundary. Рассмотреть защищённую сверку как Stage-only замену на этапе испытаний.
2. Свести идентификацию и lease refresh к **одному** авторитетному server-only контракту; нативные тесты именно адаптированной SQL, сервисных обработчиков и фактических grants. Защита всех direct REST/RPC/Edge paths, no-store, limits и logout/session invalidation.
3. Реальный тест hosted Stage с вымышленными комнатами и двумя согласованными учётками; old/new browser generation, открытое соединение/TTL и отказ. Не считать физический телефон проверенным по WebKit или Chromium. Отдельно согласовать support/notify, никакой реальной рассылки. Отдельный допуск перед любым выпуском.

## Проверенный результат этого пакета

- 92/92 Node-теста (включая 3 составных с HMAC и mock SDK, без сетевых вызовов), `NODE-RESULTS.txt`.
- 6/6 групп native PG17.12 с настоящими локальными ролями/транзакциями, повторено на копии пакета: `sql/independent-native-run.json`.
- 8/8 браузерных конфигураций Chromium/WebKit, 320×740 и 1280×800, обе темы; повторено на копии пакета: `ui/independent-browser.txt`. Без внешних запросов, не Telegram WebView и не физический телефон.
- 82 строки/149 индикаторов inventory baseline совпали с точным локальным срезом PR155 (24 основных blob SHA подтверждены), отрицательная контрольная проверка отловила drift.

Вся работа этого этапа source-only. Состояние основного приложения, Supabase, Vercel и тестового бота не меняли.
