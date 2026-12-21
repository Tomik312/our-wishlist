import { experienceAction, useExperience } from "../experience";
import { navigationProps, useScreen } from "../navigation";

export function Sidebar() {
  const screen = useScreen();
  const { dark } = useExperience();
  const themeLabel = dark ? "Включена тёмная тема. Переключить на светлую"
    : "Включена светлая тема. Переключить на тёмную";
  return (
    <aside className={"app-sidebar"} id={"appSidebar"} aria-label={"Основная навигация"}>
      <div className={"sidebar-brand"}>
        <span className={"sidebar-brand-mark"} aria-hidden={"true"}>{"✿"}</span>
        <span className={"sidebar-brand-copy"}>
          <strong>{"OurWishlist"}</strong>
          <small>{"МЕСТО ДЛЯ НАШИХ МЕЧТ"}</small>
        </span>
      </div>
      <div className={"sidebar-section-heading"}>
        <p className={"sidebar-label"}>{"ВАШЕ ПРОСТРАНСТВО"}</p>
        <span className={"sidebar-section-line"} aria-hidden={"true"} />
      </div>
      <nav className={"sidebar-nav"} aria-label={"Разделы приложения"}>
        <button type="button" data-view="wishes" {...navigationProps("wishes", screen)}>
          <span className={"sidebar-icon"} aria-hidden={"true"}>{"⌂"}</span>
          <span className={"sidebar-link-copy"}>
            <strong>{"Желания"}</strong>
            <small>{"То, что хочется исполнить"}</small>
          </span>
          <span className={"sidebar-badge"} id={"sidebarWishCount"}>{"0"}</span>
        </button>
        <button type="button" data-view="connection" {...navigationProps("connection", screen)}>
          <span className={"sidebar-icon"} aria-hidden={"true"}>{"♡"}</span>
          <span className={"sidebar-link-copy"}>
            <strong>{"Общий доступ"}</strong>
            <small>{"Ваши мечты вдвоём"}</small>
          </span>
          <span className={"sidebar-link-arrow"} aria-hidden={"true"}>{"↗"}</span>
        </button>
      </nav>
      <section className={"sidebar-utilities"} aria-label={"Настройки приложения"}>
        <p className={"sidebar-utilities-heading"}>{"НАСТРОЙКИ"}</p>
        <div className={"sidebar-utilities-list"}>
          <button className={"sidebar-utility-button theme-toggle"} id={"themeToggle"} type={"button"} aria-label={themeLabel} aria-pressed={dark} title={themeLabel} onClick={() => experienceAction("theme")}>
            <span className={"sidebar-utility-icon"} id="themeToggleIcon" aria-hidden="true">{dark ? "☼" : "☾"}</span>
            <span className={"sidebar-utility-copy"}>
              <strong>{"Тема оформления"}</strong>
              <small>{"Светлая или тёмная"}</small>
            </span>
            <span className={"sidebar-utility-chevron"} aria-hidden={"true"}>{"↗"}</span>
          </button>
          <button className={"sidebar-utility-button onboarding-help"} id="onboardingReplay" onClick={() => experienceAction("replay")} type={"button"} aria-label={"Показать обучение"} title={"Как пользоваться"}>
            <span className={"sidebar-utility-icon"} aria-hidden={"true"}>{"?"}</span>
            <span className={"sidebar-utility-copy"}>
              <strong>{"Обучение"}</strong>
              <small>{"Посмотреть подсказки ещё раз"}</small>
            </span>
            <span className={"sidebar-utility-chevron"} aria-hidden={"true"}>{"↗"}</span>
          </button>
        </div>
      </section>
      <nav className={"sidebar-nav"} aria-label={"Поддержка"}>
        <button type="button" data-view="support" {...navigationProps("support", screen)}>
          <span className={"sidebar-icon"} aria-hidden={"true"}>{"✉"}</span>
          <span className={"sidebar-link-copy"}>
            <strong>{"Поддержка"}</strong>
            <small>{"Идеи и сообщения об ошибках"}</small>
          </span>
          <span className={"sidebar-link-arrow"} aria-hidden={"true"}>{"↗"}</span>
        </button>
      </nav>
      <div className={"sidebar-bottom"} aria-label={"Напоминание о совместных мечтах"}>
        <span className={"sidebar-bottom-art"} aria-hidden={"true"}>
          <i>{"✿"}</i>
          <b>{"♡"}</b>
          <em>{"✦"}</em>
        </span>
        <span className={"sidebar-bottom-copy"}>
          <small>{"МАЛЕНЬКИЕ ШАГИ"}</small>
          <strong>{"Большие воспоминания"}</strong>
          <span>{"Пусть у каждой мечты будет свой счастливый момент."}</span>
        </span>
      </div>
    </aside>
  );
}
