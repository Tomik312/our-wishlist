import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { dashboardActions, useDashboard, type WishPreview } from "../dashboard";

import { normalizeCategory } from "../wish-categories";
import { WishCover } from "./WishCover";
import { DuetIcon } from "./DuetIcon";
import { EmptyPair } from "./Participants";

function useProgressMotion(total: number, completed: number) {
  const ref = useRef<HTMLElement>(null);
  const previous = useRef({ total, completed });
  useEffect(() => {
    const before = previous.current;
    previous.current = { total, completed };
    const number = ref.current;
    if (!number?.animate || total !== before.total || completed === before.completed
        || document.visibilityState === "hidden"
        || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const animation = number.animate([
      { opacity: .65, transform: "translateY(3px) scale(.96)" },
      { opacity: 1, transform: "translateY(-2px) scale(1.07)", offset: .62 },
      { opacity: 1, transform: "translateY(0) scale(1)" },
    ], { duration: 260, easing: "cubic-bezier(.2,.8,.2,1)" });
    return () => animation.cancel();
  }, [total, completed]);
  return ref;
}

function PreviewRow({ wish, id }: { wish: WishPreview; id?: string }) {
  const statusId = useId();
  const priority = wish.done ? "Исполнено" : wish.priority === 3 ? "Очень хочется" : wish.priority === 1 ? "Когда-нибудь" : "В планах";
  const category = normalizeCategory(wish.category_id);
  return <div className="duet-preview-row" data-tone={category ?? (wish.done ? "done" : wish.priority === 3 ? "heart" : "wish")}>
    <button id={id} type="button" data-wish-id={wish.id} aria-label={wish.text} aria-describedby={statusId} onClick={() => dashboardActions.openWish(wish)} title={wish.text}><WishCover category={category} done={wish.done} priority={wish.priority}/><span className="duet-preview-title">{wish.text}</span></button>
    <span id={statusId} className="duet-preview-meta" data-level={wish.done ? "done" : wish.priority}>{priority}</span>
  </div>;
}

// Tabbing is native; left/right keys move across this horizontal group without moving the page.
function moveAlongShelf(event: KeyboardEvent<HTMLDivElement>) {
  if ((event.key !== "ArrowLeft" && event.key !== "ArrowRight") || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const cards = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-wish-id]"));
  const at = cards.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const next = cards[at + (event.key === "ArrowRight" ? 1 : -1)];
  if (next) { event.preventDefault(); next.focus(); }
}

export function Dashboard() {
  const { total, completed, priority, recent } = useDashboard();
  const progressRef = useProgressMotion(total, completed);
  const fraction = total ? completed / total : 0;
  const percent = Math.round(fraction * 100);
  return <section className="duet-home" aria-labelledby="premiumHeroTitle">
    <div className="duet-intro"><p>Общий список</p><h1 id="premiumHeroTitle">Вместе</h1></div>
    <section className="duet-pair" id="wishProgress" aria-label="Участники и общий прогресс">
      <span className="duet-sr">Участники: <span id="homeParticipantsCount">0 из 2</span></span>
      <div id="homeParticipantList"><EmptyPair /></div>
      <div className="duet-count"><strong id="progressCount" data-wide={total >= 100 || undefined} ref={progressRef}>{completed} из {total}</strong><span>исполнено</span></div>
      <div id="progressTrack" role="progressbar" aria-label="Доля исполненных желаний" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${completed} из ${total} желаний выполнено (${percent}%)`}>
        <div id="progressFill" style={{ transform: `translateX(${(fraction - 1) * 100}%)` }} /></div>
      <span id="progressNote" className="duet-sr" aria-live="polite">{total ? `Исполнено ${completed} из ${total}` : "Добавьте первую общую мечту"}</span>
    </section>
    <div className="duet-find" role="search" aria-label="Поиск желаний">
      <label htmlFor="wishSearch"><DuetIcon name="search" size={21} />
        <input id="wishSearch" type="text" inputMode="search" enterKeyHint="search" maxLength={500}
          autoComplete="off" placeholder="Найти желание" aria-label="Поиск по желаниям" aria-controls="wishList" />
      </label>
      <button id="wishSearchClear" type="button" aria-label="Очистить поиск" hidden><DuetIcon name="close" size={18} /></button>
    </div>
    <p id="wishSearchStatus" className="duet-search-status" role="status" />
    <div className="duet-preview-head" data-empty={!total || undefined}>
      {total > 0 && <h2>{priority ? "Важное и недавнее" : "Недавние"}</h2>}
      <button className="duet-all" id="homeWishAction" type="button" onClick={dashboardActions.openList}>{total ? `Все ${total}` : "Новая мечта"}<DuetIcon name="arrow" size={16} /></button>
    </div>
    <div className="duet-previews" id="homeHighlights" role="group" aria-label={priority ? "Важные и недавние желания" : "Недавние желания"} hidden={!total} onKeyDown={moveAlongShelf}>
      <div id="homePriorityGroup" hidden={!priority}>{priority && <PreviewRow id="homePriorityWish" wish={priority} />}</div>
      <div id="homeRecentList">{recent.map(wish => <PreviewRow key={wish.id} wish={wish} />)}</div>
    </div>
  </section>;
}

export function ListFilters({extra}: {extra?: ReactNode}) {
  const { total, completed } = useDashboard();
  const ref = useProgressMotion(total, completed);
  return <div className="duet-list-filters" aria-label="Быстрые фильтры">
    <button id="homeActiveFilter" type="button" disabled={total === completed} onClick={() => dashboardActions.filter("active")}>Активные <strong id="homeActiveCount">{total - completed}</strong></button>
    <button id="homeDoneFilter" type="button" disabled={!completed} onClick={() => dashboardActions.filter("done")}>Исполнено <strong id="homeDoneCount" ref={ref}>{completed}</strong></button>
    {extra}
  </div>;
}
