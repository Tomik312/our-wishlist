import { WishComposer } from "./WishComposer";
import { Dashboard, WishProgress } from "./Dashboard";
import { screenProps, useScreen } from "../navigation";

export function WishesScreen() {
  const screen = useScreen();
  return (
    <section className={"app-view"} id={"viewWishes"} data-app-view={"wishes"} {...screenProps("wishes", screen)}>
      <Dashboard />
      <section className="panel list-card" id="wishlistSection">
        <WishProgress />
        <section className={"home-presence"} aria-label={"Участники общего списка"}>
          <div className={"home-presence-heading"}>
            <span>{"Вместе"}</span>
            <span id={"homeParticipantsCount"}>{"0 из 2"}</span>
          </div>
          <div className={"home-participants-list"} id={"homeParticipantList"}>
            <span className={"home-presence-empty"}>{"Участники появятся после входа в общий список"}</span>
          </div>
        </section>
        <details className={"wishlist-tools"} id={"wishlistTools"}>
          <summary className={"wishlist-tools-toggle"} aria-label={"Фильтр, поиск и сортировка желаний"} aria-expanded={"false"} title={"Настройки списка"}>{"···"}</summary>
          <div className={"wishlist-tools-popover"} hidden>
            <div className={"wish-search"}>
              <label htmlFor={"wishSearch"}>{"Найти желание"}</label>
              <div className={"wish-search-control"}>
                <input id={"wishSearch"} type={"text"} inputMode={"search"} maxLength={500} placeholder={"Начни вводить название…"} autoComplete={"off"} aria-label={"Поиск по желаниям"} />
                <button id={"wishSearchClear"} className={"wish-search-clear"} type={"button"} aria-label={"Очистить поиск"} title={"Очистить поиск"} hidden>{"×"}</button>
              </div>
            </div>
            <div className={"wish-tools-filter"}>
              <label htmlFor={"wishFilter"}>{"Показывать"}</label>
              <select id={"wishFilter"} aria-label={"Фильтр желаний"}>
                <option value={"all"}>{"Все желания"}</option>
                <option value={"active"}>{"Невыполненные"}</option>
                <option value={"done"}>{"Выполненные"}</option>
              </select>
            </div>
            <div className={"wish-sort"}>
              <label htmlFor={"wishSort"}>{"Сортировать желания"}</label>
              <select id={"wishSort"} aria-label={"Сортировка желаний"} defaultValue={"priority-first"}>
                <option value={"newest"}>{"Сначала новые"}</option>
                <option value={"oldest"}>{"Сначала старые"}</option>
                <option value={"active-first"}>{"Сначала активные"}</option>
                <option value={"done-first"}>{"Сначала выполненные"}</option>
                <option value={"priority-first"}>{"Сначала важные"}</option>
              </select>
            </div>
          </div>
        </details>
        <div className="wish-list-heading">
          <h2 id={"wishListTitle"} tabIndex={-1}>{"Желания"}</h2>
          <WishComposer />
        </div>
        <div className={"wish-list"} id={"wishList"} aria-live={"polite"} />
      </section>
    </section>
  );
}
