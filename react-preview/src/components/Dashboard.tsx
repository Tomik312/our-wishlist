import { useEffect, useRef } from "react";
import { dashboardActions, useDashboard } from "../dashboard";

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

export function Dashboard() {
  const { total, completed, priority, recent } = useDashboard();
  const completedRef = useProgressMotion(total, completed);
  return <section className="premium-hero" aria-labelledby="premiumHeroTitle">
    <div className="premium-hero-header">
      <span className="home-glyph" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 20s-8-4.9-8-10a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.1-8 10-8 10Z" />
        </svg>
      </span>
      <div className="premium-hero-copy"><h1 id="premiumHeroTitle">Наше</h1><p>Вишлист для двоих</p></div>
      <button className="home-control home-action" id="homeWishAction" type="button" onClick={dashboardActions.openList}>
        {total ? "К желаниям" : "Новая мечта"}
      </button>
    </div>
    <div className="home-stats" aria-label="Состояние общего списка">
      <button className="home-control home-stat" id="homeActiveFilter" type="button" disabled={total === completed}
        onClick={() => dashboardActions.filter("active")}><strong id="homeActiveCount">{total - completed}</strong><span>Активных</span></button>
      <button className="home-control home-stat" id="homeDoneFilter" type="button" disabled={!completed}
        onClick={() => dashboardActions.filter("done")}><strong id="homeDoneCount" ref={completedRef}>{completed}</strong><span>Выполнено</span></button>
    </div>
    <div className={"home-highlights" + (!priority || !recent.length ? " home-highlights-single" : "")} id="homeHighlights" hidden={!total}>
      <div className="home-highlight" id="homePriorityGroup" hidden={!priority}>
        <h2>В приоритете</h2>
        <button className="home-control home-preview" id="homePriorityWish" type="button" hidden={!priority} data-wish-id={priority?.id}
          onClick={() => dashboardActions.openWish(priority)}>{priority?.text}</button>
      </div>
      <div className="home-highlight" hidden={!recent.length}>
        <h2>Недавние</h2>
        <div id="homeRecentList">
          {recent.map(wish => <button key={wish.id} className="home-control home-preview" type="button" data-wish-id={wish.id}
            onClick={() => dashboardActions.openWish(wish)}>{wish.text}</button>)}
        </div>
      </div>
    </div>
  </section>;
}

export function WishProgress() {
  const { total, completed } = useDashboard();
  const progressRef = useProgressMotion(total, completed);
  const percent = total ? Math.round(completed / total * 100) : 0;
  const note = !total ? "Добавьте первую общую мечту"
    : completed === total ? "Все желания исполнились — время создавать новые воспоминания"
      : `Уже ${percent}% желаний стали реальностью`;

  return <div className="wish-progress" id="wishProgress" aria-label="Сбывается вместе">
    <div className="progress-top">
      <span className="progress-title">Сбывается вместе</span>
      <span className="progress-count" id="progressCount" ref={progressRef}>{completed}/{total}</span>
    </div>
    <div className="progress-track" id="progressTrack" role="progressbar" aria-label="Доля исполненных желаний"
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${completed} из ${total} желаний выполнено (${percent}%)`}>
      <div className="progress-fill" id="progressFill" style={{ transform: `scaleX(${percent / 100})` }} />
    </div>
    <p className="progress-note" id="progressNote" aria-live="polite">{note}</p>
  </div>;
}
