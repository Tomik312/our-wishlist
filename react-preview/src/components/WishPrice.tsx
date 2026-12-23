import {useId,useState,type RefObject} from "react";
import {editWishPrice,parseWishPrice} from "../wish-price";
import "./wish-price.css";

export function WishPriceField({inputRef,initial,adding,disabled}:{
  inputRef: RefObject<HTMLInputElement|null>;initial?:number|null;adding?:boolean;disabled?:boolean;
}) {
  const unique = useId(), [error,setError]=useState(false);
  const id = adding ? "wishPriceInput" : unique;
  return <div className="wish-price-field">
    <label htmlFor={id}>Примерная цена, ₽</label>
    <input ref={inputRef} id={id} form={adding ? "addForm" : undefined} type="text" inputMode="decimal" maxLength={32}
      className="wish-price-input" defaultValue={editWishPrice(initial)}
      autoComplete="off" placeholder="Не указана" disabled={disabled}
      aria-describedby={error?unique+"-error":undefined}
      onInvalid={event=>{
        // A repeated submit can be intercepted by the browser's form validation
        // before onSubmit. Use the same inline message and focus in both paths.
        event.preventDefault();
        const field=event.currentTarget, disclosure=field.closest("details");
        if(disclosure) disclosure.open=true;
        field.setAttribute("aria-invalid","true");
        setError(true);field.focus();
      }}
      onInput={e=>{setError(false);e.currentTarget.setCustomValidity("");e.currentTarget.removeAttribute("aria-invalid");}} />
    {error&&<p id={unique+"-error"} role="alert" className="wish-field-feedback">Введите сумму от 0 до 9 999 999,99 ₽: не больше двух цифр после запятой.</p>}
  </div>;
}
// Validate before calling the controller. An unmounted rollout contributes no field.
export function priceFromField(field: HTMLInputElement|null): {estimatedPrice?:number|null}|false {
  if (!field) return {};
  const value = parseWishPrice(field.value);
  if (value !== undefined) return {estimatedPrice:value};
  field.setCustomValidity("Введите сумму от 0 до 9 999 999,99 ₽, не больше двух цифр после запятой.");
  // Trigger the accessible inline error, not a second native popup. Firefox's
  // popup can consume the first Save click even after the value is corrected.
  field.checkValidity();return false;
}
