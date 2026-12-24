import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useId, useRef } from "react";
import { dashboardActions, useDashboard, type WishPreview } from "../dashboard";

import { categories, normalizeCategory, type CategoryId } from "../wish-categories";
import { formatDay, isPlanDay } from "../wish-plans";
import { WishCover } from "./WishCover";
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

// Two illustrated category covers from the chosen postcard design, not personal photos.
function PostcardCover({ category }: { category: CategoryId | null }) {
  if (category !== "outdoors" && category !== "travel")
    return <WishCover category={category} done={false} priority={3} />;
  const sea = category === "travel";
  return <span aria-hidden="true" className="duet-cover duet-landscape">
    <svg viewBox="0 0 168 120" preserveAspectRatio="xMidYMid slice" focusable="false">
      <path fill={sea ? "#bac9ce" : "#cfc2ae"} d="M0 0h168v120H0z"/>
      <circle cx={sea ? 18 : 143} cy="28" r="13" fill="#f3dfbd"/>
      <path d="M0 48Q40 65 88 47T168 37V78H0Z" fill={sea ? "#8d9b96" : "#939b86"}/>
      <path d="M0 53Q49 67 92 57T168 52V81H0Z" fill="#687b6e"/>
      <path d="M0 70h168v50H0z" fill={sea ? "#839fa7" : "#91a59a"}/>
      <path d="M1 82h31m29-6h23m24 13h35m-133 19h23m30-13h26m28 12h24" stroke="#d7ddcb" fill="none" strokeLinecap="round"/>
      {sea ? <><path d="M72 84V40" stroke="#4b6269" strokeWidth="2"/><path d="m75 41 16 39H75z" fill="#f0e2c9"/><path d="M56 83h44l-9 7H66z" fill="#4b6269"/></> :
        <><path d="m31 112 57-28h29l-70 30z" fill="#8a7c61"/><path d="M53 109v6m38-23v5" stroke="#615943" strokeWidth="2"/><path d="m12 60 4-18 5 18zm7 3 4-15 4 15z" fill="#475f54"/><path d="M44 21q2-3 5-1m1 0q1-3 4-3" stroke="#748077" fill="none"/></>}
    </svg>
  </span>;
}

function PreviewRow({ wish, postcard = false, first = false }: { wish: WishPreview; postcard?: boolean; first?: boolean }) {
  const statusId = useId();
  const status = wish.done ? "Исполнено" : wish.priority === 3 ? "Очень хочется" : wish.priority === 1 ? "Когда-нибудь" : "В планах";
  const category = normalizeCategory(wish.category_id);
  const date = isPlanDay(wish.planned_for) ? formatDay(wish.planned_for) : null;
  const meta = [postcard ? date : status, category && categories[category]].filter(Boolean).join(" · ");
  return <div className={postcard ? "duet-preview-row" : "duet-recent-row"} data-tone={category ?? "heart"}>
    <button id={first ? "homePriorityWish" : undefined} type="button" data-wish-id={wish.id} aria-label={wish.text} aria-describedby={meta ? statusId : undefined} onClick={() => dashboardActions.openWish(wish)}>
      {postcard ? <><PostcardCover category={category} /><span className="duet-preview-title">{wish.text}</span></> : <>
        <span className="duet-recent-copy">
          <span className="duet-preview-title">{wish.text}</span>
          {meta && <span id={statusId} className="duet-preview-meta">{meta}</span>}
        </span>
        <DuetIcon name="chevron" size={16} />
      </>}
    </button>
    {postcard && meta && <span id={statusId} className="duet-preview-meta">{meta}</span>}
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
      <div id="homePriorityGroup" role="group" aria-label="Приоритетные желания" hidden={!featured.length} onKeyDown={moveAlongShelf}>
        {featured.map((wish, index) => <PreviewRow key={wish.id} wish={wish} postcard first={!index} />)}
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
