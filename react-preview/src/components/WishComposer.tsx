import {useWishFormFeedback} from "./WishFormFeedback";
import { usePlans } from "../plan-rollout";
import { PlanField } from "./WishPlans";
import { priceFromField } from "./WishPrice";
import { WishLinkFields } from "./WishLinkFields";
import {usePrices} from "../price-rollout";
import { useCategories } from "../category-rollout";
import { CategoryField } from "./WishCategory";
import { createPortal } from "react-dom";
import { useHomeRoomPhase } from "../room-ui";
import { useScreen } from "../navigation";
import { useLayoutEffect, useRef, useState, type FormEvent, type SyntheticEvent } from "react";
import { DuetIcon } from "./DuetIcon";
import { submitNewWish } from "../composer-transport";

export function WishComposer() {
  const feedback=useWishFormFeedback();
  const view = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const [dockHost, setDockHost] = useState<HTMLElement | null>(null);
  const screen = useScreen();
  const draftOnly = useHomeRoomPhase() !== "connected";
  const withPrices = usePrices();
  const price = useRef<HTMLInputElement>(null);
  const withCategories = useCategories();
  useLayoutEffect(() => { setDockHost(view.current?.closest(".app-main") ?? null); }, []);
  const input = useRef<HTMLInputElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const priority = useRef<HTMLSelectElement>(null);
  const withPlans = usePlans();
  const date = useRef<HTMLInputElement>(null);
  const category = useRef<HTMLSelectElement>(null);
  const url = useRef<HTMLInputElement>(null);
  const urlDisclosure = useRef<HTMLDetailsElement>(null);
  const [expanded, setExpanded] = useState(false);
  const previous = useRef(false);

  // The dock is fixed in the viewport but ends at the actual list edge, even
  // with a desktop sidebar or Telegram safe areas. No scroll listeners.
  useLayoutEffect(() => {
    const rail = dock.current, list = view.current?.parentElement;
    if (!rail || !list) return;
    let lastWidth = -1;
    const measure = () => {
      const { left, width } = list.getBoundingClientRect();
      if (!width) return;
      rail.style.setProperty("--dock-left", left + "px");
      rail.style.setProperty("--dock-width", width + "px");
    };
    measure();
    const observer = new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      if (width !== lastWidth) { lastWidth = width; measure(); }
    });
    observer.observe(list);
    window.addEventListener("resize", measure, { passive: true });
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [dockHost]);

  useLayoutEffect(() => {
    if (!expanded && previous.current && !view.current?.closest("[hidden],[inert]")) {
      const restore = trigger.current?.getClientRects().length ? trigger.current
        : document.querySelector<HTMLElement>("#viewWishes[data-searching] #wishSearch");
      restore?.focus({ preventScroll: true });
    }
    previous.current = expanded;
  }, [expanded]);

  function handleToggle(event: SyntheticEvent<HTMLDetailsElement>) {
    if (event.target !== event.currentTarget) return;
    const open = event.currentTarget.open;
    setExpanded(open);
    if (open) {
      // A deliberately closed group stays closed while writing the draft. On the
      // next visit reveal it if the draft contains either a link or an estimate.
      if (urlDisclosure.current && (url.current?.value.trim() || price.current?.value.trim())) {
        urlDisclosure.current.open = true;
      }
      if (!input.current?.disabled) input.current?.focus();
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (!input.current || !description.current || !priority.current || !url.current) return;
    if (!feedback.validate(input.current,url.current)) return;
    const amount = priceFromField(price.current);
    if (!amount) return;
    const persisted = await submitNewWish({title:input.current.value,url:url.current.value,description:description.current.value,
      priority:priority.current.value,category:category.current?.value,plannedFor:date.current?.value,...amount});
    if (!persisted) return;
    form.reset();feedback.reset();
    url.current.value = "";
    if (urlDisclosure.current) urlDisclosure.current.open = false;
    if (view.current) view.current.open = false;
  }

  return <><details className={"add-wish-disclosure" + (expanded ? " is-composing" : "")}
    id="addWishDisclosure" ref={view} onToggle={handleToggle}>
    <summary hidden>Новое желание</summary>
    <section className="panel add-card add-wish-composer" id="addWishComposer" aria-label="Новая мечта">
      <header className="wish-form-heading"><h3 className="duet-composer-heading">Новое желание</h3>
        <button className="add-wish-close" id="closeAddWishComposer" type="button" aria-label="Закрыть форму добавления"
          onClick={() => { if (view.current) view.current.open = false; }}><DuetIcon name="close" size={18}/></button>
      </header>
      <p className="wish-entry-intro" id="wishEntryIntro">Достаточно названия. Детали можно добавить позже.</p>
      <form className="add-form" id="addForm" aria-label="Добавить желание" aria-describedby="wishEntryIntro" onSubmit={submit}>
        <div className="wish-entry-field"><label htmlFor="wishInput">Название</label>
          <input ref={input} className="wish-input" id="wishInput" type="text" maxLength={500}
            placeholder="Например, встретить рассвет у воды" autoComplete="off" enterKeyHint="done" aria-label="Название нового желания" aria-required="true" {...feedback.forField('title')}/>
          {feedback.note('title')}
        </div>
        <div className="wish-entry-field"><label htmlFor="wishDescriptionInput">Описание <small>по желанию</small></label>
          <textarea ref={description} className="wish-description-input" id="wishDescriptionInput" maxLength={1200} rows={2}
            placeholder="Что важно не забыть?" aria-label="Описание желания" />
        </div>
        <label className="wish-priority-field" htmlFor="wishPriorityInput">
          <span>Приоритет</span>
          <select ref={priority} id="wishPriorityInput" aria-label="Приоритет нового желания" defaultValue="2">
            <option value="2">В планах</option>
            <option value="3">Очень хочется</option>
            <option value="1">Когда-нибудь</option>
          </select>
        </label>
        {(withCategories||withPlans) && <div className="wish-entry-meta">
          {withCategories && <CategoryField mode="add" inputRef={category} />}
          {withPlans && <PlanField id="wishPlannedFor" inputRef={date} />}
        </div>}
        <WishLinkFields adding withPrices={withPrices} linkRef={url} priceRef={price} disclosureRef={urlDisclosure} feedback={feedback}/>
        <div className="wish-entry-actions"><button className="add-button" type="submit" aria-label="Добавить желание" title="Добавить желание">
          <span aria-hidden="true">✓</span><strong className="wish-submit-label">Добавить</strong>
        </button></div>
      </form>
      <p className="wish-room-hint" id="wishRoomHint" role="status" hidden>
        Можно заполнить мечту заранее. Для сохранения подключи общий список во вкладке «Общий доступ».
      </p>
    </section>
  </details>
  {dockHost && createPortal(<div className="wish-action-dock" ref={dock} hidden={expanded || screen !== "wishes"}>
    <button className="add-wish-toggle" id="addWishToggle" type="button" ref={trigger}
      aria-expanded={expanded} aria-label={draftOnly ? "Заполнить черновик желания" : "Добавить желание"} aria-controls="addWishComposer"
      onClick={() => { if (view.current) { view.current.open = true; input.current?.focus(); } }}>
      <DuetIcon name="heartPlus" size={19} /><span>{draftOnly ? "Черновик" : "Добавить"}</span>
    </button>
  </div>, dockHost)}
  </>;
}
