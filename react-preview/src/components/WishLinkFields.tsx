import type {useWishFormFeedback} from "./WishFormFeedback";
import { useRef, type RefObject } from "react";
import { DuetIcon } from "./DuetIcon";
import { WishPriceField } from "./WishPrice";

type Props = {
  linkRef: RefObject<HTMLInputElement | null>;
  priceRef: RefObject<HTMLInputElement | null>;
  withPrices: boolean;
  disclosureRef?: RefObject<HTMLDetailsElement | null>;
  adding?: boolean;
  url?: string;
  price?: number | null;
  pending?: boolean;
  feedback: ReturnType<typeof useWishFormFeedback>;
};

export function WishLinkFields({linkRef,priceRef,withPrices,disclosureRef,adding=false,url="",price,pending,feedback}: Props) {
  // Seed the editor once; a partner update must not reopen a section the user closed.
  const initiallyOpen = useRef(!adding && (url !== "" || (withPrices && price != null)));
  return <details ref={disclosureRef} className="wish-url-disclosure" id={adding ? "wishUrlDisclosure" : undefined}
    open={initiallyOpen.current} onInvalid={event => { event.currentTarget.open = true; }}>
    <summary id={adding ? "wishUrlToggle" : undefined}>
      <DuetIcon name="link" size={16} />{withPrices ? "Ссылка и цена" : "Ссылка"} (необязательно)<DuetIcon name="chevron" size={13} />
    </summary>
    <input ref={linkRef} className={adding ? "wish-url-input" : "wish-edit-url-input"} id={adding ? "wishUrlInput" : undefined}
      form={adding ? "addForm" : undefined} type="text" inputMode="url" maxLength={2048} defaultValue={url} readOnly={pending}
      placeholder="Ссылка на товар или сайт" autoComplete="url" {...feedback.forField("link")} aria-label={adding ? "Ссылка на желание" : "Изменить ссылку желания"} />
    {feedback.note("link")}
    {withPrices && <WishPriceField adding={adding} inputRef={priceRef} initial={price} disabled={pending} />}
  </details>;
}
