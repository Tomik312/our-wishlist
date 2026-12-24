import { experienceAction, useExperience } from "../experience";
import { navigationProps, useScreen, type Screen } from "../navigation";
import { DuetIcon } from "./DuetIcon";

const destinations = {
  wishes: { label: "Желания", icon: "home" },
  memories: { label: "Воспоминания", icon: "heart" },
  connection: { label: "Общий доступ", icon: "users" },
  support: { label: "Поддержка", icon: "mail" }
} as const;

function Destination({ target, screen }: { target: Screen; screen: Screen }) {
  const { icon, label } = destinations[target];
  return (
    <button type="button" data-view={target} {...navigationProps(target, screen)}>
      <DuetIcon name={icon} size={22} />
      <strong>{label}</strong>
      <span className="sidebar-row-end">
        {target === "wishes" && <span className="duet-rail-count">
          <span className="duet-sr">Всего:</span> <span id="sidebarWishCount">0</span>
        </span>}
        <DuetIcon name="chevron" size={15} />
      </span>
    </button>
  );
}

export function Sidebar() {
  const screen = useScreen();
  const { dark } = useExperience();
  const themeLabel = dark ? "Включена тёмная тема. Переключить на светлую"
    : "Включена светлая тема. Переключить на тёмную";
  return (
    <aside className="app-sidebar" id="appSidebar" aria-label="Основная навигация">
      <div className="duet-rail-wordmark">
        <DuetIcon name="leaf" size={26} /><strong>OurWishlist</strong>
      </div>
      <nav className="sidebar-nav" aria-label="Разделы приложения">
        <p className="sidebar-label">Разделы</p>
        <div className="sidebar-row-group">
          <Destination target="wishes" screen={screen} />
          <Destination target="memories" screen={screen} />
          <Destination target="connection" screen={screen} />
        </div>
      </nav>
      <section className="sidebar-utilities" aria-label="Настройки приложения">
        <p className="sidebar-label">Настройки</p>
        <div className="sidebar-row-group">
          <button className="duet-rail-action" id="themeToggle" type="button" aria-label="Тема оформления: тёмная тема"
            aria-pressed={dark} title={themeLabel} onClick={() => experienceAction("theme")}>
            <span id="themeToggleIcon"><DuetIcon name={dark ? "moon" : "sun"} size={22} /></span>
            <span className="sidebar-utility-copy"><strong>Тема</strong><small>{dark ? "Тёмная" : "Светлая"}</small></span>
            <span className="sidebar-theme-track" aria-hidden="true" />
          </button>
          <button className="duet-rail-action" id="onboardingReplay" type="button" aria-label="Показать обучение"
            onClick={() => experienceAction("replay")}>
            <DuetIcon name="help" size={22} /><strong>Обучение</strong><DuetIcon name="chevron" size={15} />
          </button>
        </div>
      </section>
      <nav className="sidebar-nav" aria-label="Поддержка">
        <p className="sidebar-label">Помощь</p>
        <div className="sidebar-row-group">
          <Destination target="support" screen={screen} />
        </div>
      </nav>
      <div className="sidebar-bottom">
        <DuetIcon name="heart" size={19} />
        <span className="sidebar-bottom-copy"><small>Для двоих</small><span>Код приглашения в «Общем доступе».</span></span>
      </div>
    </aside>
  );
}
