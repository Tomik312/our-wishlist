import {TrashLink,WishTrash} from "./WishTrash";
import {trashBuild} from "../trash-rollout";
import { planBuild } from "../plan-rollout";
import { useCategories } from "../category-rollout";
import { CategoryField } from "./WishCategory";
import { WishIdeaGenerator } from "./WishIdeaGenerator";
import { WishComposer } from "./WishComposer";
import { Dashboard, ListFilters } from "./Dashboard";
import { DuetIcon } from "./DuetIcon";
import { screenProps, useScreen } from "../navigation";

export function WishesScreen() {
  const screen = useScreen();
  const withCategories = useCategories();
  return (
    <section className={"app-view"} id={"viewWishes"} data-app-view={"wishes"} {...screenProps("wishes", screen)}>
      <Dashboard />
      {planBuild && <div id="sharedPlanHost" hidden />}
      <section className="panel list-card" id="wishlistSection">
        <WishComposer />
        <div className="duet-full-head"><h2 id="wishListTitle" tabIndex={-1}>Все желания</h2></div>
        <details className={"wishlist-tools"} id={"wishlistTools"}>
          <summary className={"wishlist-tools-toggle"} aria-label={"Фильтр, сортировка и идеи желаний"} aria-expanded={"false"} title={"Настройки списка"}><DuetIcon name="ellipsis" size={22} /></summary>
          <div className={"wishlist-tools-popover"} hidden>
            <div className={"wish-tools-filter"}>
              <label htmlFor={"wishFilter"}>{"Показывать"}</label>
              <select id={"wishFilter"} aria-label={"Фильтр желаний"}>
                <option value={"all"}>{"Все желания"}</option>
                <option value={"active"}>{"Невыполненные"}</option>
                <option value={"done"}>{"Выполненные"}</option>
              </select>
            </div>
            {withCategories && <CategoryField mode="filter" />}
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
            <WishIdeaGenerator />
            {trashBuild && <TrashLink />}
          </div>
        </details>
        <ListFilters extra={withCategories && <button type="button" className="wish-category-clear" id="clearWishCategory" hidden aria-label="Сбросить фильтр категории" />} />
        <div className={"wish-list"} id={"wishList"} aria-live={"polite"} />
      </section>
      {trashBuild && <WishTrash />}
    </section>
  );
}
