import { useRef } from "react";
import { experienceAction, useExperience } from "../experience";
import { navigationProps, openWishShortcut, useScreen, type Screen, type WishShortcut } from "../navigation";
import { usePlans } from "../plan-rollout";
import { useCategories } from "../category-rollout";
import { trash, trashBuild, useTrashAvailable } from "../trash-rollout";
import { DuetIcon } from "./DuetIcon";

const destinations = {
  wishes: { label: "Главная", icon: "home" },
  memories: { label: "Исполненные желания", icon: "heart" },
  connection: { label: "Общий доступ", icon: "users" },
  support: { label: "Служба поддержки", icon: "mail" }
} as const;

const shortcuts = {
  list: { label: "Все желания", icon: "flag" },
  calendar: { label: "Календарь", icon: "calendar" },
  generator: { label: "Генератор", icon: "shuffle" },
  categories: { label: "Категории", icon: "sliders" },
  trash: { label: "Корзина", icon: "trash" },
} as const;

function Destination({ target, screen }: { target: Screen; screen: Screen }) {
  const { icon, label } = destinations[target];
  return <button type="button" data-view={target} {...navigationProps(target, screen)}>
    <DuetIcon name={icon} size={20} /><strong>{label}</strong><DuetIcon name="chevron" size={15}/>
  </button>;
}

function Shortcut({ target }: {target: WishShortcut}) {
  const {icon, label} = shortcuts[target];
  return <button type="button" data-shortcut={target} onClick={() => openWishShortcut(target)}>
    <DuetIcon name={icon} size={20}/><strong>{label}</strong>
    <span className="sidebar-row-end">
      {target === "list" && <span className="duet-rail-count">
        <span className="duet-sr">Всего:</span> <span id="sidebarWishCount">0</span>
      </span>}
      <DuetIcon name="chevron" size={15}/>
    </span>
  </button>;
}

export function Sidebar() {
  const screen = useScreen();
  const { dark } = useExperience();
  const calendar = usePlans(), categories = useCategories(), bin = useTrashAvailable();
  const themeLabel = dark ? "Включена тёмная тема. Переключить на светлую"
    : "Включена светлая тема. Переключить на тёмную";
  // A deliberate drawer interaction, never the first paint. The existing probe
  // is read-only and deduplicated; a missing capability does not expose a link.
  const movedWithinManagement = useRef(false);
  const checkBin = () => { if (trashBuild) void trash.probe(); };
  return (
    <aside className="app-sidebar" id="appSidebar" aria-label="Основная навигация"
      onFocusCapture={event => {
        if (!event.currentTarget.contains(event.relatedTarget) && event.currentTarget.closest(".sidebar-open")) checkBin();
      }}>
      <div className="duet-rail-wordmark">
        <DuetIcon name="leaf" size={24} /><strong>OurWishlist</strong>
      </div>
      <nav className="sidebar-nav" aria-label="Основное">
        <p className="sidebar-label">Основное</p>
        <div className="sidebar-row-group">
          <Destination target="wishes" screen={screen} />
          <Shortcut target="list" />
          <Destination target="memories" screen={screen} />
          {calendar && <Shortcut target="calendar" />}
          <Shortcut target="generator" />
        </div>
      </nav>
      <nav className="sidebar-nav" aria-label="Управление"
        onFocusCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) checkBin(); }}
        onPointerMove={event => {
          // A stationary pointer can enter when the welcome sheet disappears.
          // Only actual movement toward Management should discover a desktop capability.
          if (!movedWithinManagement.current && (event.movementX || event.movementY)) {
            movedWithinManagement.current = true;
            checkBin();
          }
        }}
        onPointerLeave={() => { movedWithinManagement.current = false; }}>
        <p className="sidebar-label">Управление</p>
        <div className="sidebar-row-group">
          <Destination target="connection" screen={screen} />
          {categories && <Shortcut target="categories" />}
          {trashBuild && bin && <Shortcut target="trash" />}
        </div>
      </nav>
      <section className="sidebar-utilities" aria-label="Настройки приложения">
        <p className="sidebar-label">Настройки</p>
        <div className="sidebar-row-group">
          <button className="duet-rail-action" id="themeToggle" type="button" aria-label="Тема оформления: тёмная тема"
            aria-pressed={dark} title={themeLabel} onClick={() => experienceAction("theme")}>
            <span id="themeToggleIcon"><DuetIcon name={dark ? "moon" : "sun"} size={20} /></span>
            <span className="sidebar-utility-copy"><strong>Тема</strong><small>{dark ? "Тёмная" : "Светлая"}</small></span>
            <span className="sidebar-theme-track" aria-hidden="true" />
          </button>
          <button className="duet-rail-action" id="onboardingReplay" type="button" aria-label="Показать обучение"
            onClick={() => experienceAction("replay")}>
            <DuetIcon name="help" size={20} /><strong>Обучение</strong><DuetIcon name="chevron" size={15} />
          </button>
          <Destination target="support" screen={screen} />
        </div>
      </section>
    </aside>
  );
}
