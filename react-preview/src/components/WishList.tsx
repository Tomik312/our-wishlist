import {discussionEligible,showDiscussion} from "../discussion/local-gate";
import {useWishFormFeedback} from "./WishFormFeedback";
import {TrashMove} from "./WishTrash";
import {trashBuild} from "../trash-rollout";
import { usePlans } from "../plan-rollout";
import { formatDay,isPlanDay } from "../wish-plans";
import { PlanField } from "./WishPlans";
import { priceFromField } from "./WishPrice";
import { WishLinkFields } from "./WishLinkFields";
import {usePrices} from "../price-rollout";
import { normalizeWishUrl } from "../wish-url";
import {formatWishPrice} from "../wish-price";
import type {WishDraft} from "../composer-transport";
import { CategoryField } from "./WishCategory";
import { categoryLabel, normalizeCategory } from "../wish-categories";
import { useCategories } from "../category-rollout";
import { Fragment, memo, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type SyntheticEvent } from "react";
import { adjacentWishRow } from "../wish-row-focus";
import { renderInRegion } from "./renderInRegion";
import { DuetIcon } from "./DuetIcon";

type Id = string | number;

type Wish = {
  id: Id;
  text: string;
  description?: string;
  done: boolean;
  priority?: number;
  category_id?: string | null;
  planned_for?: string | null;
  estimated_price_kopecks?: number | null;
};

type EditReview = "conflict" | "unknown" | null;
type RowState = {
  wish: Wish;
  editing: boolean;
  pending: boolean;
  review?: EditReview;
  reviewRevision?: string | null;
  url: string;
};

type Actions = {
  toggle: (id: Id) => void;
  edit: (id: Id) => void;
  save: (id: Id, draft: WishDraft) => void;
  cancel: (id: Id) => void;
  rebase?: (id:Id,revision:string,draft:{text:string;description:string}) => {text:string;description:string} | null;
  remove: (id: Id) => void;
  prioritize: (id: Id, priority: number) => void;
  openLink: (event: MouseEvent<HTMLAnchorElement>, url: string) => void;
};

type ListState =
  | { kind: "loading" | "error"; message: string }
  | { kind: "empty"; initial: boolean; icon: "pencil" | "search" | "check" | "sliders"; title: string; message: string; actionLabel: string; act: () => void }
  | { kind: "rows"; groupPriorities: boolean; rows: RowState[]; actions: Actions };

const priorityOptions = [
  { value: 3, label: "Очень хочется", icon: "heart", className: "high" },
  { value: 2, label: "В планах", icon: "flag", className: "normal" },
  { value: 1, label: "Когда-нибудь", icon: "clock", className: "low" }
] as const;

function EditFields({ wish, url, pending, actions, review, reviewRevision, withCategories, withPlans, withPrices }: { wish: Wish; url: string; pending: boolean; actions: Actions; review?:EditReview; reviewRevision?:string|null; withCategories:boolean;withPlans:boolean;withPrices:boolean }) {
  const feedback=useWishFormFeedback(), titleId=useId(), descriptionId=useId();
  const title = useRef<HTMLInputElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const link = useRef<HTMLInputElement>(null);
  const category = useRef<HTMLSelectElement>(null);
  const date = useRef<HTMLInputElement>(null);
  const initialDate = useRef(wish.planned_for);
  const initialCategory = useRef(wish.category_id);
  const price = useRef<HTMLInputElement>(null);
  const initialPrice = useRef(wish.estimated_price_kopecks);
  const save = () => {
    const titleField = title.current, linkField = link.current, descriptionField = description.current;
    if (!titleField || !linkField || !descriptionField || !feedback.validate(titleField, linkField)) return;
    if (date.current && !date.current.reportValidity()) return;
    const amount = priceFromField(price.current);
    if (amount) actions.save(wish.id, {
      title: titleField.value, url: linkField.value, description: descriptionField.value,
      category: category.current?.value, plannedFor: date.current?.value, ...amount
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Some mobile keyboards report the final IME key after compositionend.
    if (pending || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      actions.cancel(wish.id);
      return;
    }
    const saveOnEnter = event.target === title.current || event.target === link.current || event.target === price.current ||
      (event.target === description.current && (event.ctrlKey || event.metaKey));
    if (event.key === "Enter" && saveOnEnter) {
      event.preventDefault();
      save();
    }
  };

  return <>
    <div className="wish-edit-fields" onKeyDown={onKeyDown}>
      <h3 className="wish-edit-heading">Изменить желание</h3>
      {review && <section className="wish-edit-review" aria-label="Сверка изменений" style={{overflowWrap:"anywhere"}}>
        <p role="status">{review==="unknown" ? "Не удалось подтвердить сохранение. Черновик ниже не изменён." : "Желание изменилось или пока недоступно для редактирования. Черновик ниже не изменён."}</p>
        {reviewRevision ? <>
          <strong>Актуальный вариант</strong><p>{wish.text}</p>
          {wish.description && <p>{wish.description}</p>}
          <button type="button" className="wish-edit-action" disabled={pending} onClick={()=>{
            if(!title.current || !description.current) return;
            const next=actions.rebase?.(wish.id,reviewRevision,{text:title.current.value.trim(),description:description.current.value.trim()});
            if(next){title.current.value=next.text;description.current.value=next.description;title.current.focus();}
          }}>Взять актуальный вариант за основу</button>
          <small>Твои правки останутся в форме. Сохранение произойдёт только по кнопке «Сохранить».</small>
        </> : <p>Проверь соединение и повтори сохранение для сверки. Если защита недоступна, скопируй черновик перед выходом из формы.</p>}
      </section>}

      <div className="wish-entry-field"><label htmlFor={titleId}>Название</label>
        <input ref={title} id={titleId} className="wish-edit-input" type="text" maxLength={500} defaultValue={wish.text}
          readOnly={pending} aria-required="true" aria-label="Название: изменить текст желания" {...feedback.forField('title')}/>
        {feedback.note('title')}
      </div>
      <div className="wish-entry-field"><label htmlFor={descriptionId}>Описание <small>по желанию</small></label>
        <textarea ref={description} id={descriptionId} className="wish-edit-description-input" rows={2} maxLength={1200}
          defaultValue={wish.description} readOnly={pending} placeholder="Что важно не забыть?" aria-label="Изменить описание желания" />
      </div>
      {(withCategories||withPlans) && <div className="wish-entry-meta">
        {withCategories && <CategoryField mode="edit" inputRef={category} initial={initialCategory.current} disabled={pending} />}
        {withPlans && <PlanField inputRef={date} initial={initialDate.current} disabled={pending} />}
      </div>}
      <WishLinkFields withPrices={withPrices} linkRef={link} priceRef={price} url={url} price={initialPrice.current} pending={pending} feedback={feedback}/>
    </div>
    <div className="wish-edit-actions wish-entry-actions" onKeyDown={onKeyDown}>
      <button className="wish-edit-action cancel" type="button" aria-label="Отменить редактирование" disabled={pending} onClick={() => actions.cancel(wish.id)}>Отменить</button>
      <button className="wish-edit-action save" type="button" aria-label="Сохранить желание" disabled={pending} onClick={save}><DuetIcon name="check" size={16}/>Сохранить</button>
    </div>
  </>;
}

function WishMenu({ wish, priority, pending, actions }: { wish: Wish; priority: number; pending: boolean; actions: Actions }) {
  const popover = useRef<HTMLDivElement>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  function handleToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    const menu = event.currentTarget;
    const row = menu.closest(".wish");
    row?.classList.toggle("menu-open", menu.open);
    setOpen(menu.open);
    if (!menu.open) {
      menu.classList.remove("opens-upward");
      return;
    }
    menu.closest("#wishList")?.querySelectorAll<HTMLDetailsElement>(".wish-menu[open]").forEach(other => {
      if (other !== menu) other.open = false;
    });
  }

  // The native summary remains available to keyboard and assistive technology.
  // Mount and measure the actions only when the user actually opens this menu.
  useLayoutEffect(() => {
    const menu = details.current;
    if (!open || !menu?.open || !popover.current) return;
    const bounds = menu.getBoundingClientRect();
    const height = popover.current.getBoundingClientRect().height;
    const viewport = window.visualViewport;
    const top = viewport?.offsetTop ?? 0;
    const bottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    menu.classList.toggle("opens-upward", bottom - bounds.bottom - 8 < height && bounds.top - top - 8 >= height);
  }, [open]);

  return <div className="wish-actions">
    <details ref={details} className={"wish-menu" + (pending ? " is-busy" : "")} onToggle={handleToggle}>
      <summary className="wish-more-button" title="Действия с желанием"
        aria-label={"Действия с желанием: " + wish.text} aria-disabled={pending || undefined}
        tabIndex={pending ? -1 : undefined} onClick={event => { if (pending) event.preventDefault(); }}><DuetIcon name="ellipsis" size={21} /></summary>
      {open && <div ref={popover} className="wish-menu-popover" aria-label="Действия с желанием">
        <div className="wish-menu-priority">
          <span className="wish-menu-caption">Приоритет</span>
          {priorityOptions.map(option =>
            <button key={option.value} type="button"
              className={"wish-menu-item wish-menu-priority-option" + (priority === option.value ? " is-selected" : "")}
              disabled={pending} aria-pressed={priority === option.value}
              onClick={() => {
                if (details.current) details.current.open = false;
                actions.prioritize(wish.id, option.value);
              }}>
              <DuetIcon name={option.icon} size={16} /><span>{option.label}</span>
              {priority === option.value && <span className="duet-choice-mark"><DuetIcon name="check" size={16} /></span>}
            </button>
          )}
        </div>
        {import.meta.env.VITE_OURWISHLIST_DISCUSSION==="1" && (import.meta.env.VITE_OURWISHLIST_BACKEND==="staging" || import.meta.env.VITE_OURWISHLIST_BACKEND==="fixture") && discussionEligible(wish.id) && <button className="wish-menu-item" type="button" disabled={pending} onClick={() => { if(details.current) details.current.open=false; void showDiscussion(wish.id, details.current?.querySelector("summary")??null); }}><DuetIcon name="heart" size={16}/>Обсудить желание</button>}
        <button className="wish-menu-item" type="button" disabled={pending} onClick={() => actions.edit(wish.id)}><DuetIcon name="pencil" size={16} />Изменить</button>
        {trashBuild ? <TrashMove disabled={pending} onClick={()=>actions.remove(wish.id)} /> : <button className="wish-menu-item danger" type="button" disabled={pending} aria-busy={pending}
          onClick={() => actions.remove(wish.id)}><DuetIcon name="trash" size={16} />{pending ? "Удаление…" : "Удалить"}</button>}
      </div>}
    </details>
  </div>;
}

// Controller rows and action wrappers are rebuilt on every update, and wish objects
// may mutate in place. Pass visible scalar snapshots and the individual callbacks
// through memo so an unrelated update does not reconcile every card.
type RowProps = Wish & Omit<RowState, "wish"> & Actions & {withCategories:boolean;withPlans:boolean;withPrices:boolean};
const WishRow = memo(function WishRow({ id, text, description, done, priority: level,
  category_id, withCategories, planned_for, withPlans, estimated_price_kopecks, withPrices, editing, pending, review, reviewRevision, url: rawUrl, ...actions }: RowProps) {
  // Validate at this memoized render boundary. Unchanged rows never reparse their links.
  const url = normalizeWishUrl(rawUrl) || "";
  const wish = { id, text, description, done, priority: level, category_id, planned_for, estimated_price_kopecks };
  const formattedPrice = withPrices ? formatWishPrice(estimated_price_kopecks) : "";
  const priority = priorityOptions.find(option => option.value === Number(wish.priority)) ?? priorityOptions[1];
  const label = wish.done ? "Снять отметку выполнения" : "Отметить выполненным";
  return <article className={["wish", wish.done && "done", editing && "is-editing"].filter(Boolean).join(" ")}
    data-wish-id={String(wish.id)} data-priority={priority.value} tabIndex={-1} aria-label={wish.text}>
    <button className="check-button" type="button" title={label} aria-label={label + ": " + wish.text} aria-pressed={wish.done}
      aria-busy={pending} disabled={pending || editing} onClick={() => actions.toggle(wish.id)}>
      <span className="wish-check-mark" aria-hidden="true">✓</span>
    </button>
    {editing
      ? <EditFields withPrices={withPrices} withPlans={withPlans} withCategories={withCategories} wish={wish} url={url} pending={pending} review={review} reviewRevision={reviewRevision} actions={actions} />
      : <>
        <div className="wish-content">
          <span className="wish-text">{wish.text}</span>
          {wish.description && <p className="wish-description">{wish.description}</p>}
          <span className={"wish-priority-badge" + (wish.done ? "" : " " + priority.className)} data-priority={priority.value}
            aria-label={wish.done ? undefined : "Приоритет: " + priority.label}>
            <DuetIcon name={wish.done ? "check" : priority.icon} size={13} />{wish.done ? "Исполнено" : priority.label}</span>
          {withCategories && normalizeCategory(wish.category_id) && <span className="wish-category-tag">{categoryLabel(wish.category_id)}</span>}
          {withPlans && isPlanDay(planned_for) && <time className="wish-plan-date" dateTime={planned_for}>План: {formatDay(planned_for)}</time>}
          {formattedPrice && <span className="wish-price-note">≈ {formattedPrice}</span>}
          {url && <a className="wish-link" href={url} target="_blank" rel="noopener noreferrer"
            aria-label={"Открыть ссылку для желания: " + wish.text}
            onClick={event => actions.openLink(event, url)}>Открыть ссылку <DuetIcon name="external" size={14} /></a>}
        </div>
        <WishMenu key={wish.done ? "done" : "active"} wish={wish} priority={priority.value} pending={pending} actions={actions} />
      </>}
  </article>;
});

function sectionTitle(wish: Wish) {
  return wish.done ? "Исполнено" : wish.priority === 3 ? "Сначала важное" : "В планах";
}

function WishList({ model }: { model: ListState }) {
  const withCategories = useCategories(), withPlans=usePlans();
  const withPrices = usePrices();
  if (model.kind === "loading") return <div className="loading-state" role="status">
    <span className="loading-label">{model.message}</span>
    <div className="wish-loading-skeletons" aria-hidden="true">
      {[0, 1, 2].map(key => <div className="wish-skeleton" key={key}>
        <span className="wish-skeleton-line" /><span className="wish-skeleton-detail" />
      </div>)}
    </div>
  </div>;
  if (model.kind === "error") return <div className="empty">
    <strong>Не удалось загрузить желания</strong>
    <span>{model.message}</span><button className="state-retry" type="button" onClick={() => location.reload()}>Повторить загрузку</button>
  </div>;
  if (model.kind === "empty") return <div className={"empty wish-list-blank" + (model.initial ? " empty-wishlist" : "")}>
    <span className="duet-empty-mark" aria-hidden="true"><DuetIcon name={model.icon} size={19} /></span>
    <div className="wish-blank-body"><strong>{model.title}</strong><p className="empty-description">{model.message}</p>
      <button type="button" className="wish-blank-action" onClick={model.act}>{model.actionLabel}<DuetIcon name="arrow" size={15} /></button>
    </div>
  </div>;
  if (model.kind === "rows") {
    const { rows } = model;
    // Priority order makes each section contiguous. Skip headings for a homogeneous result.
    const groups = model.groupPriorities && rows.length > 1
      && sectionTitle(rows[0].wish) !== sectionTitle(rows[rows.length - 1].wish);
    return <>{rows.map(({ wish, editing, pending, url, review, reviewRevision }, i) => <Fragment key={wish.id}>
      {groups && (i === 0 || sectionTitle(rows[i - 1].wish) !== sectionTitle(wish))
        && <h3 className="wish-group-title">{sectionTitle(wish)}</h3>}
      <WishRow id={wish.id} text={wish.text} description={wish.description} done={wish.done}
      planned_for={withPlans ? wish.planned_for : undefined} withPlans={withPlans}
      category_id={withCategories ? wish.category_id : undefined} withCategories={withCategories}
      estimated_price_kopecks={withPrices ? wish.estimated_price_kopecks : undefined} withPrices={withPrices}
      priority={wish.priority} editing={editing} pending={pending} review={review} reviewRevision={reviewRevision} url={url} {...model.actions} />
    </Fragment>)}</>;
  }
  return null;
}

export function paintWishList(host: HTMLElement, state: ListState) {
  const doc = host.ownerDocument;
  const control = doc.activeElement;
  const row = control instanceof HTMLElement && host.contains(control)
    ? control.closest<HTMLElement>(".wish[data-wish-id]") : null;
  const next = adjacentWishRow(row,"nextElementSibling"), prev = adjacentWishRow(row,"previousElementSibling");
  renderInRegion(host, <WishList model={state} />);

  // The pending check may become disabled before a filtered row disappears.
  // Never send Enter to an adjacent action or disturb a field outside the list.
  if (!row || doc.activeElement !== doc.body || host.closest("[inert],[hidden]")
      || (state.kind !== "rows" && state.kind !== "empty")) return;
  const target = [row, next, prev].find((item): item is HTMLElement =>
    item instanceof HTMLElement && item.parentElement === host && item.matches(".wish"));
  (target ?? doc.getElementById("wishListTitle"))?.focus({ preventScroll: true });
}
