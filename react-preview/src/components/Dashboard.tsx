import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { dashboardActions, useDashboard, type WishPreview } from "../dashboard";

import { categories, normalizeCategory } from "../wish-categories";
import { formatDay, isPlanDay } from "../wish-plans";
import { DuetIcon } from "./DuetIcon";
import { useHomeRoomPhase } from "../room-ui";
import { HomeParticipants } from "./Participants";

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

// A priority preview and a recent wish share a real, full-width tap target.
// Only actual metadata occupies a second line; no illustrated stand-in for a photo.
function PreviewRow({ wish, featured = false, first = false }: { wish: WishPreview; featured?: boolean; first?: boolean }) {
  const statusId = useId();
  const status = wish.done ? "Исполнено" : wish.priority === 3 ? "Очень хочется" : wish.priority === 1 ? "Когда-нибудь" : "В планах";
  const category = normalizeCategory(wish.category_id);
  const date = isPlanDay(wish.planned_for) ? formatDay(wish.planned_for) : null;
  const meta = [featured ? date : status, category && categories[category]].filter(Boolean).join(" · ");
  return <div className={featured ? "duet-preview-row" : "duet-recent-row"}>
    <button id={first ? "homePriorityWish" : undefined} type="button" data-wish-id={wish.id} aria-label={wish.text}
      aria-describedby={meta ? statusId : undefined} onClick={() => dashboardActions.openWish(wish)}>
      {featured && <DuetIcon name="heart" size={19} />}
      <span className="duet-preview-copy">
        <span className="duet-preview-title">{wish.text}</span>
        {meta && <span id={statusId} className="duet-preview-meta">{meta}</span>}
      </span>
      <DuetIcon name="chevron" size={16} />
    </button>
  </div>;
}

// The group is vertical. Keep the existing horizontal arrow shortcuts too.
function moveBetweenPriorities(event: KeyboardEvent<HTMLDivElement>) {
  const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1
    : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : 0;
  if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-wish-id]"));
  const at = buttons.indexOf(event.target as HTMLButtonElement);
  if (at < 0) return;
  const next = buttons[at + step];
  if (next) { event.preventDefault(); next.focus(); }
}

export function Dashboard() {
  const { total, completed, featured, recent } = useDashboard();
  const phase = useHomeRoomPhase();
  const progressRef = useProgressMotion(total, completed);
  const fraction = total ? completed / total : 0;
  const percent = Math.round(fraction * 100);
  return <section className="duet-home" aria-labelledby="premiumHeroTitle">
    <div className="duet-intro"><h1 id="premiumHeroTitle">Вместе</h1></div>
    <section className="duet-pair" id="wishProgress" data-unlinked={phase !== "connected" && !total || undefined} aria-label="Участники и общий прогресс">
      <span className="duet-sr">Участники: <span id="homeParticipantsCount">0 из 2</span></span>
      <div id="homeParticipantList"><HomeParticipants /></div>
      <div className="duet-count"><strong id="progressCount" data-wide={total >= 100 || undefined} ref={progressRef}>{completed} из {total}</strong><span>исполнено</span></div>
      <div id="progressTrack" role="progressbar" aria-label="Доля исполненных желаний" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${completed} из ${total} желаний выполнено (${percent}%)`}>
        <div id="progressFill" style={{ transform: `translateX(${(fraction - 1) * 100}%)` }} /></div>
      <span id="progressNote" className="duet-sr" aria-live="polite">{total ? `Исполнено ${completed} из ${total}` : phase === "connected" ? "Добавьте первое желание" : ""}</span>
    </section>
    <div className="duet-find" role="search" aria-label="Поиск желаний">
      <label htmlFor="wishSearch"><DuetIcon name="search" size={21} />
        <input id="wishSearch" type="text" inputMode="search" enterKeyHint="search" maxLength={500}
          autoComplete="off" placeholder="Найти желание" aria-label="Поиск по желаниям" aria-controls="wishList" />
      </label>
      <button id="wishSearchClear" type="button" aria-label="Очистить поиск" hidden><DuetIcon name="close" size={18} /></button>
    </div>
    <p id="wishSearchStatus" className="duet-search-status" role="status" />
    {total > 0 && <div className="duet-preview-head">
      <button className="duet-all" id="homeWishAction" type="button" aria-label={`Все желания (${total})`} onClick={dashboardActions.openList}>
        <DuetIcon name="heart" size={19} /><span className="duet-all-label">Все желания</span>
        <span className="duet-all-count" aria-hidden="true">{total}</span><DuetIcon name="chevron" size={16} />
      </button>
      <h2>{featured.length ? "Очень хочется" : "Недавние"}</h2>
    </div>}
    <div id="homeHighlights" className="duet-previews" hidden={!total}>
      <div id="homePriorityGroup" role="group" aria-label="Приоритетные желания" hidden={!featured.length} onKeyDown={moveBetweenPriorities}>
        {featured.map((wish, index) => <PreviewRow key={wish.id} wish={wish} featured first={!index} />)}
      </div>
      {featured.length > 0 && recent.length > 0 && <h2 className="duet-recent-head">Недавние</h2>}
      <div id="homeRecentList" role="group" aria-label="Недавние желания" hidden={!recent.length}>
        {recent.map(wish => <PreviewRow key={wish.id} wish={wish} />)}
      </div>
    </div>
  </section>;
}

export function ListFilters({extra}: {extra?: ReactNode}) {
  const { total, completed } = useDashboard();
  const ref = useProgressMotion(total, completed);
  return <div className="duet-list-filters">
    <div className="duet-status-segment" role="group" aria-label="Быстрые фильтры по состоянию">
      <button id="homeActiveFilter" type="button" aria-controls="wishList" aria-pressed="false" disabled={total === completed}>Активные <strong id="homeActiveCount">{total - completed}</strong></button>
      <button id="homeDoneFilter" type="button" aria-controls="wishList" aria-pressed="false" disabled={!completed}>Исполнено <strong id="homeDoneCount" ref={ref}>{completed}</strong></button>
    </div>
    {extra}
  </div>;
}
