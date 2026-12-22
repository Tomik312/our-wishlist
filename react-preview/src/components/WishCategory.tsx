import { useId, type Ref } from "react";
import { categories } from "../wish-categories";

export function CategoryField({mode, initial, inputRef, disabled}: {
  mode: "add" | "edit" | "filter"; initial?: string | null; inputRef?: Ref<HTMLSelectElement>; disabled?: boolean;
}) {
  const localId = useId();
  const id = mode === "edit" ? localId : mode === "add" ? "wishCategoryInput" : "wishCategoryFilter";
  return <div className="wish-category-field">
    <label htmlFor={id}>{mode === "filter" ? "Категория" : "Категория (необязательно)"}</label>
    <select ref={inputRef} id={id} disabled={disabled} defaultValue={mode === "filter" ? "all" : (initial ?? "")}>
      {mode === "filter" && <option value="all">Все категории</option>}
      <option value="">Без категории</option>
      {Object.entries(categories).map(([key,label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  </div>;
}
