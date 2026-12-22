import { useEffect, useRef, useState } from "react";
import { prepareIdeaDraft, readIdeaContext } from "../composer-transport";
import { pickWishIdea } from "../wish-ideas";
import { DuetIcon } from "./DuetIcon";

export function WishIdeaGenerator() {
  const block = useRef<HTMLDivElement>(null);
  const seen = useRef(new Set<string>());
  const session = useRef<number | null>(null);
  const [idea, setIdea] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const tools = block.current?.closest("details");
    const dismiss = () => { if (!tools?.open) { setIdea(""); setNotice(""); } };
    tools?.addEventListener("toggle", dismiss);
    return () => tools?.removeEventListener("toggle", dismiss);
  }, []);

  function generate() {
    const ctx = readIdeaContext();
    if (!ctx) { setNotice("Подборка загружается. Попробуй ещё раз."); return; }
    if (session.current !== ctx.session) { session.current = ctx.session; seen.current.clear(); }
    const next = pickWishIdea(ctx.titles, seen.current);
    if (!next) {
      // Only a new explicit click starts another pass; never return an owned idea.
      const canRepeat = seen.current.size > 0 && pickWishIdea(ctx.titles, []) !== null;
      if (canRepeat) seen.current.clear();
      setIdea("");
      setNotice(canRepeat ? "Подборка закончилась. Можно посмотреть её ещё раз." : "Все идеи из подборки уже есть в вашем списке.");
      return;
    }
    seen.current.add(next); setNotice(""); setIdea(next);
  }
  function prepare() {
    if (!idea || session.current === null) return;
    const message = prepareIdeaDraft(idea, session.current);
    if (message) setNotice(message);
  }
  return <div className="wish-idea" ref={block}>
    <button type="button" onClick={generate} aria-describedby="wishIdeaHint">
      <DuetIcon name="shuffle" size={18} />{idea ? "Другая идея" : "Придумать желание"}
    </button>
    <p className="wish-idea-result" id="wishIdeaPreview" role="status" aria-atomic="true">{idea}</p>
    {idea && <button className="wish-idea-use" type="button" onClick={prepare}>В форму добавления</button>}
    <small className="wish-idea-hint" id="wishIdeaHint" role="status">
      {notice || (idea ? "Можно отредактировать перед сохранением." : "Новая идея для двоих. В список без тебя не добавится.")}
    </small>
  </div>;
}
