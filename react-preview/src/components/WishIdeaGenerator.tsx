import { useEffect, useRef, useState } from "react";
import { prepareIdeaDraft, readIdeaContext } from "../composer-transport";
import { isWishIdeaTheme, pickWishIdea, previousWishIdea, wishIdeaThemes, type WishIdeaTheme } from "../wish-ideas";
import { DuetIcon } from "./DuetIcon";

export function WishIdeaGenerator() {
  const block = useRef<HTMLElement>(null);
  const seen = useRef(new Set<string>());
  const session = useRef<number | null>(null);
  const [theme, setTheme] = useState<WishIdeaTheme>("all");
  const [idea, setIdea] = useState("");
  const [hasPrevious, setHasPrevious] = useState(false);
  const [notice, setNotice] = useState("");
  const [exhausted, setExhausted] = useState(false);

  useEffect(() => {
    const tools = block.current?.closest("details");
    const dismiss = () => { if (!tools?.open) { setIdea(""); setNotice(""); setHasPrevious(false); setExhausted(false); } };
    tools?.addEventListener("toggle", dismiss);
    return () => tools?.removeEventListener("toggle", dismiss);
  }, []);

  function generate(inTheme: WishIdeaTheme = theme) {
    const ctx = readIdeaContext();
    if (!ctx) { setExhausted(false); setNotice("Подборка загружается. Можно повторить позже."); return; }
    if (session.current !== ctx.session) { session.current = ctx.session; seen.current.clear(); }
    const next = pickWishIdea(ctx.titles, seen.current, Math.random, inTheme);
    setHasPrevious(Boolean(previousWishIdea(ctx.titles, seen.current, "", inTheme)));
    setExhausted(!next);
    if (!next) {
      // Never clear the room's shown titles to refill just one theme.
      setIdea("");
      setNotice(inTheme === "all"
        ? "Новых идей не осталось: все уже в списке или просмотрены."
        : "В этой теме новых идей не осталось. Можно сменить тему.");
      return;
    }
    seen.current.add(next); setNotice(""); setIdea(next);
  }
  function previous() {
    // Realtime can add a previously suggested title after the controls were painted.
    const ctx = readIdeaContext();
    if (!ctx || ctx.session !== session.current) {
      setIdea(""); setHasPrevious(false); setNotice("Список изменился. Можно подобрать другую идею.");
      return;
    }
    const earlier = previousWishIdea(ctx.titles, seen.current, idea, theme);
    setHasPrevious(Boolean(earlier && previousWishIdea(ctx.titles, seen.current, earlier, theme)));
    if (!earlier) { setNotice("Из просмотренных больше нечего предложить."); return; }
    setExhausted(false); setIdea(earlier); setNotice("Это уже просмотренная идея. В список она не добавлена.");
  }
  function changeTheme(value: string) {
    if (!isWishIdeaTheme(value) || value === theme) return;
    setTheme(value);
    if (idea || notice) generate(value);
  }
  function prepare() {
    if (!idea || session.current === null) return;
    const message = prepareIdeaDraft(idea, session.current);
    if (message) setNotice(message);
  }
  const otherThemes = exhausted && theme !== "all";
  return <section className="wish-idea" ref={block} aria-labelledby="wishIdeaHeading">
    <h3 id="wishIdeaHeading">Идеи для двоих</h3>
    <div className="wish-idea-theme">
      <label htmlFor="wishIdeaTheme">Тема идей</label>
      <select id="wishIdeaTheme" value={theme} onChange={event => changeTheme(event.currentTarget.value)}>
        <option value="all">Любая тема</option>
        {wishIdeaThemes.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
      </select>
    </div>
    {/* Cycling controls precede the variable-height suggestion so repeated taps stay on target. */}
    <div className="wish-idea-actions">
      <button className="wish-idea-back" type="button" aria-label="Предыдущая идея"
        title="Предыдущая идея" aria-disabled={!hasPrevious} onClick={() => { if (hasPrevious) previous(); }}>
        <DuetIcon name="chevron" size={18} />
      </button>
      <button id="wishIdeaNext" type="button" onClick={() => otherThemes ? changeTheme("all") : generate()} aria-describedby="wishIdeaHint">
        <DuetIcon name="shuffle" size={17} />{otherThemes ? "Идея из другой темы" : idea ? "Другая идея" : exhausted ? "Проверить ещё раз" : "Придумать желание"}
      </button>
    </div>
    <p className="wish-idea-result" id="wishIdeaPreview" role="status" aria-atomic="true">{idea}</p>
    {idea && <button className="wish-idea-use" type="button" onClick={prepare} aria-describedby="wishIdeaHint">Использовать идею <DuetIcon name="arrow" size={16} /></button>}
    <small className="wish-idea-hint" id="wishIdeaHint" role="status" aria-atomic="true">
      {notice || (idea ? "Сначала черновик. Название можно изменить." : "Без повторов в этом сеансе. В список попадут только сохранённые желания.")}
    </small>
  </section>;
}
