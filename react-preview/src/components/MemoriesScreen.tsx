import { useCallback, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { openSharedAccess, screenProps, useScreen } from "../navigation";
import { useRoomUi } from "../room-ui";
import { categories, normalizeCategory } from "../wish-categories";
import { collectMemories, memoryRevision, openMemory, readMemories, subscribeMemories, type Memory } from "../wish-memories";
import { DuetIcon } from "./DuetIcon";
import { WishCover } from "./WishCover";
import "./memories.css";

const pageSize = 12;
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
    <DuetIcon name="heart" size={26}/><h2>Пока чистая страница</h2>
    <p>Когда исполните желание, отметьте его галочкой. Оно появится здесь.</p>
  </div>;
  return <>
    <div className="memory-index"><strong>Исполнено: {entries.length}</strong><span>По алфавиту</span></div>
    <ul ref={list} className="memory-pages" aria-label="Исполненные желания">
      {entries.slice(0, limit).map(entry => {
        const category = normalizeCategory(entry.category);
        return <li key={entry.id} tabIndex={-1} ref={trackRow}><button type="button" className="memory-page" onClick={()=>openMemory(entry.id)}
          aria-label={`Открыть желание: ${entry.text}`}>
          <span className="memory-stamp" data-cool={category === "travel" || category === "outdoors" || undefined}>
            <WishCover category={category} done priority={2}/></span>
          <span className="memory-copy">{category && <small>{categories[category]}</small>}
            <strong>{entry.text}</strong>{entry.description && <span className="memory-description">{entry.description}</span>}</span>
          <DuetIcon name="chevron" size={14}/>
        </button></li>;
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
  return <div className="memory-note"><DuetIcon name="heart" size={26}/><h2>Ваш альбом для двоих</h2>
    <p>{phase === "error" ? "Не удалось загрузить список. Проверьте подключение." : "Подключите общий список, чтобы увидеть исполненные желания."}</p>
    <button className="memory-more" type="button" onClick={openSharedAccess}>Общий доступ</button></div>;
}

export function MemoriesScreen() {
  const screen = useScreen();
  return <section className="app-view" id="viewMemories" data-app-view="memories" aria-labelledby="memoriesHeading" {...screenProps("memories",screen)}>
    <header className="memory-heading"><p>Альбом для двоих</p><h1 id="memoriesHeading" tabIndex={-1}>Воспоминания</h1></header>
    {screen === "memories" && <MemoryBody/>}
  </section>;
}
