import { useId, useState } from "react";
import { normalizeWishUrl } from "../wish-url";

type Field = "title" | "link";

// Draft inputs stay uncontrolled. The editor only re-renders when feedback changes.
export function useWishFormFeedback() {
  const [field, setField] = useState<Field | null>(null);
  const id = useId();
  function validate(title: HTMLInputElement, link: HTMLInputElement) {
    // IDN parsers disagree on whitespace in Unicode hostnames. Spaces in the
    // path and query remain valid and are percent-encoded by URL.
    const authority = link.value.trim().replace(/^[a-z][a-z\d+.-]*:\/\//i, "").split(/[/?#]/, 1)[0];
    const invalidLink = /\s/u.test(authority) || normalizeWishUrl(link.value) === null;
    const invalid = !title.value.trim() ? "title" : invalidLink ? "link" : null;
    setField(invalid);
    if (!invalid) return true;
    if (invalid === "link") {
      const disclosure = link.closest("details");
      if (disclosure) disclosure.open = true;
    }
    (invalid === "title" ? title : link).focus();
    return false;
  }
  function forField(key: Field) {
    return {
      "aria-invalid": field === key ? true : undefined,
      "aria-describedby": field === key ? id : undefined,
      onInput: () => { if (field === key) setField(null); },
    };
  }
  function note(key: Field) {
    if (field !== key) return null;
    return <p className="wish-field-feedback" role="alert" id={id}>
      {key === "title" ? "Введите название желания." : "Проверьте ссылку: нужен адрес сайта без логина и пароля."}
    </p>;
  }
  return { validate, forField, note, reset: () => setField(null) };
}
