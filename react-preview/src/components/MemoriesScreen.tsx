import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { navigationProps, openSharedAccess, screenProps, useScreen } from "../navigation";
import { useRoomUi } from "../room-ui";
import { categories, normalizeCategory } from "../wish-categories";
import { collectMemories, memoryDay, memoryRevision, openMemory, readMemories, subscribeMemories, type Memory } from "../wish-memories";
import { DuetIcon } from "./DuetIcon";
import { WishCover } from "./WishCover";
import "./memories.css";

const pageSize = 12;
let monthLabel: Intl.DateTimeFormat | undefined, dayLabel: Intl.DateTimeFormat | undefined;
function memoryLabel(time: number, unit: "month" | "day") {
  return unit === "month"
    ? (monthLabel ??= new Intl.DateTimeFormat("ru", {month:"long",year:"numeric"})).format(time)
    : (dayLabel ??= new Intl.DateTimeFormat("ru", {day:"numeric",month:"long"})).format(time);
}
// An open folio, not a photograph or a suggestion that photos have been uploaded.
function AlbumMark() {
  return <svg aria-hidden="true" focusable="false" width="56" height="40" viewBox="0 0 56 40" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 8c8-2 17 0 24 5 7-5 16-7 24-5v24c-9-2-17 0-24 5-7-5-15-7-24-5zM28 13v24"/>
    <path d="M17 25s-6-4-6-7a3 3 0 0 1 5.4-1.6A3 3 0 0 1 22 18c0 3-5 7-5 7Z"/><path opacity=".6" d="m35 18 10-2m-10 8 7-2"/>
  </svg>;
}
function Album({ entries }: { entries: Memory[] }) {
  const [limit, setLimit] = useState(pageSize);
  const list = useRef<HTMLUListElement>(null);
  const nextIndex = useRef<number | null>(null);
  const removedFocus = useRef<{ next: Element | null; prev: Element | null } | null>(null);
  const trackRow = useCallback((row: HTMLLIElement | null) => {
    if (!row) return;
    // React runs this ref cleanup before removing the focused record from the DOM.
    return () => {
      if (row.contains(row.ownerDocument.activeElement)) {
        removedFocus.current = { next: row.nextElementSibling, prev: row.previousElementSibling };
      }
    };
  }, []);
  useLayoutEffect(() => {
    const origin = removedFocus.current;
    removedFocus.current = null;
    if (!origin || document.activeElement !== document.body) return;
    const target = [origin.next, origin.prev].find((item): item is HTMLLIElement =>
      item instanceof HTMLLIElement && item.parentElement === list.current && item.isConnected);
    // The row, not its button: a pending Enter must not open another wish.
    (target ?? document.getElementById("memoriesHeading"))?.focus({ preventScroll: true });
  }, [entries]);
  useLayoutEffect(() => {
    const index = nextIndex.current;
    nextIndex.current = null;
    if (index != null) list.current?.children[index]?.querySelector("button")?.focus();
  }, [limit]);
  if (!entries.length) return <div className="memory-note">
    <AlbumMark/><h2>Пока чистая страница</h2>
    <p>Отметьте исполненное желание галочкой, и оно появится в этом альбоме.</p>
    <button className="memory-more" type="button" onClick={navigationProps("wishes","memories").onClick}>К желаниям</button>
  </div>;
  return <>
    <div className="memory-index"><strong>Исполнено: {entries.length}</strong></div>
    <ul ref={list} className="memory-pages" aria-label="Исполненные желания">
      {entries.slice(0, limit).map((entry,index) => {
        const previous = index ? entries[index-1] : null;
        const day = memoryDay(entry.completedAt), previousDay = previous && memoryDay(previous.completedAt);
        const firstMonth = !previous || day?.slice(0,7) !== previousDay?.slice(0,7);
        const category = normalizeCategory(entry.category);
        return <li key={entry.id} tabIndex={-1} ref={trackRow} className={day ? "memory-dated" : "memory-undated"}>
          {firstMonth && <h2 className="memory-month">{entry.completedAt !== null ? memoryLabel(entry.completedAt,"month") : "Без даты"}</h2>}
          {day && day !== previousDay && entry.completedAt !== null && <h3 className="memory-day"><time dateTime={day}>{memoryLabel(entry.completedAt,"day")}</time></h3>}
          {!day && firstMonth && <p className="memory-date-note">Дата исполнения не сохранена.</p>}
          <button type="button" className="memory-page" onClick={()=>openMemory(entry.id)}
            aria-label={`Открыть желание: ${entry.text}`}>
            {day && category && <span className="memory-stamp" data-cool={category === "travel" || category === "outdoors" || undefined}>
              <WishCover category={category} done priority={2}/></span>}
            <span className="memory-copy"><strong>{entry.text}</strong>{category && <small>{categories[category]}</small>}
              {entry.description && <span className="memory-description">{entry.description}</span>}</span>
            <DuetIcon name="chevron" size={14}/>
          </button>
        </li>;
      })}
    </ul>
    {entries.length > limit && <button className="memory-more" type="button" onClick={()=>{ nextIndex.current=limit; setLimit(n=>n+pageSize); }}>Показать ещё {Math.min(entries.length-limit,pageSize)}</button>}
  </>;
}

function MemoryBody() {
  const revision = useSyncExternalStore(subscribeMemories, memoryRevision);
  const { phase } = useRoomUi();
  const { session, ready, pending, rows } = readMemories();
  // Only collect/sort when this view is mounted and the current room has a verified snapshot.
  const entries = useMemo(() => ready ? collectMemories(rows) : [], [revision, ready, rows]);
  if (ready) return <Album key={session} entries={entries}/>;
  if (pending || phase === "loading") return <p className="memory-note" role="status">Открываем общий список…</p>;
  return <div className="memory-note"><AlbumMark/><h2>{phase === "error" ? "Не удалось загрузить список" : "Подключите общий список"}</h2>
    <p>{phase === "error" ? "Проверьте подключение." : "Исполненные желания будут появляться в альбоме."}</p>
    <button className="memory-more" type="button" onClick={openSharedAccess}>Общий доступ</button></div>;
}

export function MemoriesScreen() {
  const screen = useScreen();
  return <section className="app-view" id="viewMemories" data-app-view="memories" aria-labelledby="memoriesHeading" {...screenProps("memories",screen)}>
    <header className="memory-heading"><p>Альбом для двоих</p><h1 id="memoriesHeading" tabIndex={-1}>Воспоминания</h1></header>
    {screen === "memories" && <MemoryBody/>}
  </section>;
}
