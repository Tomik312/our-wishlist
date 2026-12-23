import { useEffect, useRef, useState } from "react";
import { prepareIdeaDraft, readIdeaContext } from "../composer-transport";
import { isWishIdeaTheme, pickWishIdea, previousWishIdea, wishIdeaThemes, type WishIdeaTheme } from "../wish-ideas";
import { DuetIcon } from "./DuetIcon";

export function WishIdeaGenerator() {
  const block = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  const session = useRef<number | null>(null);
  const [theme, setTheme] = useState<WishIdeaTheme>("all");
  const [idea, setIdea] = useState("");
  const [hasPrevious, setHasPrevious] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const tools = block.current?.closest("details");
    const dismiss = () => { if (!tools?.open) { setIdea(""); setNotice(""); setHasPrevious(false); } };
    tools?.addEventListener("toggle", dismiss);
    return () => tools?.removeEventListener("toggle", dismiss);
  }, []);

  function generate(inTheme: WishIdeaTheme = theme) {
    const ctx = readIdeaContext();
    if (!ctx) { setNotice("Подборка загружается. Попробуй ещё раз."); return; }
    if (session.current !== ctx.session) { session.current = ctx.session; seen.current.clear(); }
    const next = pickWishIdea(ctx.titles, seen.current, Math.random, inTheme);
    setHasPrevious(Boolean(previousWishIdea(ctx.titles, seen.current, "", inTheme)));
    if (!next) {
      // Never clear the room's shown titles to refill just one theme.
      setIdea("");
      setNotice(inTheme === "all"
        ? "Новых идей не осталось: все уже в списке или просмотрены."
        : "В этой теме новых идей не осталось. Выбери другую.");
      return;
    }
    seen.current.add(next); setNotice(""); setIdea(next);
  }
  function previous() {
    // Realtime can add a previously suggested title after the controls were painted.
    const ctx = readIdeaContext();
    if (!ctx || ctx.session !== session.current) {
      setIdea(""); setHasPrevious(false); setNotice("Список изменился. Попроси другую идею.");
      return;
    }
    const earlier = previousWishIdea(ctx.titles, seen.current, idea, theme);
    setHasPrevious(Boolean(earlier && previousWishIdea(ctx.titles, seen.current, earlier, theme)));
    if (!earlier) { setNotice("Из просмотренных больше нечего предложить."); return; }
    setIdea(earlier); setNotice("Это уже просмотренная идея. В список она не добавлена.");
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
  return <div className="wish-idea" ref={block}>
    <div className="wish-idea-theme">
      <label htmlFor="wishIdeaTheme">Тема идей</label>
      <select id="wishIdeaTheme" value={theme} onChange={event => changeTheme(event.currentTarget.value)}>
        <option value="all">Любая тема</option>
        {wishIdeaThemes.map(group => <option key={group.id} value={group.id}>{group.label}</option>)}
      </select>
    </div>
    <div className="wish-idea-actions">
      {(idea || hasPrevious) && <button className="wish-idea-back" type="button" aria-label="Предыдущая идея"
        title="Предыдущая идея" aria-disabled={!hasPrevious} onClick={() => { if (hasPrevious) previous(); }}>
        <DuetIcon name="chevron" size={18} />
      </button>}
      <button type="button" onClick={() => generate()} aria-describedby="wishIdeaHint">
        <DuetIcon name="shuffle" size={18} />{idea ? "Другая идея" : "Придумать желание"}
      </button>
    </div>
    <p className="wish-idea-result" id="wishIdeaPreview" role="status" aria-atomic="true">{idea}</p>
    {idea && <button className="wish-idea-use" type="button" onClick={prepare}>В форму добавления</button>}
    <small className="wish-idea-hint" id="wishIdeaHint" role="status">
      {notice || (idea ? "Можно отредактировать перед сохранением." : "Новая идея для двоих. В список без тебя не добавится.")}
    </small>
  </div>;
}
