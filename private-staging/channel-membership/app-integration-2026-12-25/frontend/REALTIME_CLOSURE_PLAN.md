# Закрытие прежнего событийного транспорта: только изолированный Staging

**План, не исполнение.** Не выполнять в production (`ehfwenpvztiqcvojkzun`) или в проекте, чей идентификатор не подтверждён как выделенный Staging (`sjdypwutolbovmjkmcas`). Сам SQL-каталог не доказывает идентичность hosted проекта (в обоих может быть база `postgres`). Перед любым действием оператор обязан сверить selected connector project ref и scope; отдельное согласование root/владельца. Ни один DDL в этом документе не запускался мной.

## Почему закрывать сервер

PR155 на исходном head `1d100e9c0ef86d98824ddd96cb54cc82ecb9a721` подписывался на `wishlist_items` INSERT/UPDATE по room_id, DELETE без фильтра и публичный комнатный Presence; строгий controller больше не запускает это в явном Stage режиме. RLS не применяется к DELETE, а приватный Broadcast/Presence использует кэш политики соединения. Удаление обработки только на странице не закрывает старые SDK/открытые сокеты. [Документация Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes#receive-old-records), [Authorization](https://supabase.com/docs/guides/realtime/authorization#updating-rls-policies), [Realtime settings](https://supabase.com/docs/guides/realtime/settings).

Для выделенного REST-only Staging предпочтительно **отключить Realtime service через официальный Dashboard**, если владелец/root подтвердил отдельное действие над этим проектом: документация настройки описывает разрыв всех действующих WS, 403 при новых WS/Broadcast запросах и отказ join. Записать исходное значение для rollback. Проверить disconnect уже открытого синтетического сокета и отказ нового (а не только отсутствие событий), отдельно REST/Broadcast и Presence, не публикуя реальные данные. Если полный service disable недоступен, требуется подтверждённый private-only режим, отсутствие разрешающих private topic policies для комнат и фактический отрыв уже открытых соединений; публичное `realtime.messages` RLS само по себе этого не доказывает. Если гарантию закрытия получить нельзя, не активировать строгий Stage. В production это может повлиять на другие функции; туда эти шаги не переносить.

## Catalog preflight (read-only, root executes only after verifying ref)

```sql
SELECT p.pubname, p.puballtables, p.pubinsert, p.pubupdate,
       p.pubdelete, p.pubtruncate,
       n.nspname AS schema_name, c.relname AS relation_name,
       r.prattrs::text AS selected_columns,
       pg_get_expr(r.prqual,r.prrelid) AS row_filter
FROM pg_catalog.pg_publication p
LEFT JOIN pg_catalog.pg_publication_rel r ON r.prpubid=p.oid
LEFT JOIN pg_catalog.pg_class c ON c.oid=r.prrelid
LEFT JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
WHERE p.pubname='supabase_realtime';

SELECT p.pubname, n.nspname
FROM pg_catalog.pg_publication_namespace pn
JOIN pg_catalog.pg_publication p ON p.oid=pn.pnpubid
JOIN pg_catalog.pg_namespace n ON n.oid=pn.pnnspid
WHERE p.pubname='supabase_realtime';

SELECT schemaname, tablename, attnames, rowfilter
FROM pg_catalog.pg_publication_tables
WHERE pubname='supabase_realtime';
```

Сверить точную сигнатуру исходной публикации. QA уже отдельно сообщил, что изолированная `supabase_realtime` содержит только `wishlist_items` (все операции) и отдельная `supabase_realtime_messages_publication` содержит только `realtime.messages` INSERT; эту отдельную публикацию не трогать. Если результат расходится, остановиться, а не угадывать rollback.

## Узко scoped DDL plan (не запущен)

После одобрения на этом **точном** стенде и положительного preflight, убрать только `public.wishlist_items` из обычной публикации. Для rollback сохраняем preflight; скрипт отказывается от любой filter/columns/schema/all-tables конфигурации, которую не умеет вернуть точно. Не менять глобальные ACL/настройки или данные средствами этого SQL. Запускать через подтверждённое SQL окно Staging, не случайный default project.

```sql
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='10s';
DO $guard$
DECLARE
  target_pub oid;
  target_rel oid := to_regclass('public.wishlist_items');
BEGIN
  SELECT oid INTO target_pub
  FROM pg_catalog.pg_publication
  WHERE pubname='supabase_realtime' AND NOT puballtables;
  IF target_pub IS NULL OR target_rel IS NULL THEN
    RAISE EXCEPTION 'Unexpected isolated publication shape';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication_namespace
             WHERE pnpubid=target_pub) THEN
    RAISE EXCEPTION 'Schema publication present: stop';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_publication_rel
                 WHERE prpubid=target_pub AND prrelid=target_rel) THEN
    RAISE EXCEPTION 'Expected exact direct membership absent: stop';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication_rel
             WHERE prpubid=target_pub AND prrelid=target_rel
               AND (prattrs IS NOT NULL OR prqual IS NOT NULL)) THEN
    RAISE EXCEPTION 'Column/row filter cannot be restored by plain ADD: stop';
  END IF;
  EXECUTE 'ALTER PUBLICATION supabase_realtime DROP TABLE public.wishlist_items';
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_publication_tables
             WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='wishlist_items') THEN
    RAISE EXCEPTION 'Effective membership remains: stop';
  END IF;
END $guard$;
-- Inspect in same reviewed transaction; COMMIT only in explicitly approved Stage execution.
SELECT schemaname,tablename FROM pg_catalog.pg_publication_tables WHERE pubname='supabase_realtime';
-- End approved run with COMMIT; use ROLLBACK if any check unexpected.
ROLLBACK; -- this written plan defaults to no persistent DDL, never run it on a live project as a trial
```

Если реально применили изменение после разрешения, отдельно проверяем отсутствие эффективного членства и WS/REST отказ. Для отмены **только если preflight доказал** исходную membership all-column/no-filter и удаление действительно состоялось, исходная операция обратна точной `ALTER PUBLICATION supabase_realtime ADD TABLE public.wishlist_items` в этом же Stage; проверить сохранённые настройки publication прежде чем утверждать восстановление. Не возвращать Realtime service к Enabled пока strict gate активен; rollback политики доступа и event транспорта согласовывать как единую безопасную операцию.

## PR155 strict controller candidate

`app-controller.js` — точная версия PR155 с отдельным защитным стартом. Legacy автоматически запускается **только при отсутствии** `window.__OWL_STRICT_STAGE__`. Explicit Stage must be valid + current authoritative lease + exact Stage raw client. Facade only Data API/RPC and post-await lease checks. Gate entry must supply origin/hard network guard (client closure is not backend security). Strict init uses already verified session and Stage RLS membership, no legacy register/auth/account switch; no notification/support/production invite shares or Presence. Snapshot uses SQL RPC `owl_app_gate_snapshot(p_room_id)` explicit `allowed + roomId + full rows`, `denied/unavailable` never interpreted as an empty wishlist. One in-flight full read per room, trailing fresh read after overlapping write, request/room aborts and 8s timeout; PR155 priority/pending delete/edit reconcile guards retained. Need real backend gate on all operations and server-side event closure before enabling. One protected controller per document lifetime; revoke/suspend/unmount clears state, fresh admission after mount requires reload. No code or project deployed by this isolated local patch. Tests: syntax + seven local source/runtime helper tests; browser integration by UI agent separately, no physical phone/real backend proof from them.
