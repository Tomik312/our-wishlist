import { useRef, useState, type FormEvent } from "react";
import { screenProps, useScreen } from "../navigation";
import { sendSupport, type SupportTopic } from "../support-transport";
import { DuetIcon } from "./DuetIcon";

const messageLimit = 1500;

const topicLabels = {
  bug: "Сообщить об ошибке",
  idea: "Предложить улучшение",
  usability: "Рассказать о неудобстве",
};

export function SupportScreen() {
  const screen = useScreen();
  const [topic, setTopic] = useState<SupportTopic>("bug");
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [sending, setSending] = useState(false);
  const submitPending = useRef(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const form = useRef<HTMLFormElement>(null);

  function validate() {
    input.current!.setCustomValidity(message.trim() ? "" : "Напишите сообщение для поддержки.");
    return form.current!.reportValidity();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitPending.current || !validate()) return;
    if (!window.Telegram?.WebApp?.initData) {
      setStatus("Откройте OurWishlist через Telegram, чтобы отправить обращение.");
      return;
    }
    submitPending.current = true;
    setSending(true);
    setStatus("");
    try {
      await sendSupport(topic, message.trim());
      setMessage("");
      setStatus("Обращение отправлено в поддержку. Спасибо!");
    } catch {
      setStatus("Не удалось подтвердить доставку. Текст сохранён. Проверьте соединение и попробуйте позже.");
    } finally {
      submitPending.current = false;
      setSending(false);
    }
  }
  async function copy() {
    if (!validate()) return;
    try {
      await navigator.clipboard.writeText("OurWishlist — " + topicLabels[topic] + "\n\n" + message.trim());
      setStatus("Обращение скопировано. Вставьте текст в сообщение для поддержки.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus("Копирование недоступно. Выделите текст сообщения и скопируйте вручную.");
    }
  }

  return <section className="app-view" id="viewSupport" data-app-view="support" aria-labelledby="supportHeading" {...screenProps("support", screen)}>
    <header className="page-heading">
      <h1 id="supportHeading">Поддержка</h1>
      <p>Что случилось или чего не хватает?</p>
    </header>
    <form className="support-card" id="supportForm" aria-label="Обратная связь" ref={form} onSubmit={submit}
      onInput={() => { input.current?.setCustomValidity(""); setStatus(""); }}>
      <div className="duet-support-group">
        <div className="duet-support-field">
          <label htmlFor="supportTopic">Тема обращения</label>
          <div className="duet-support-picker">
            <select id="supportTopic" name="topic" value={topic}
              disabled={sending} onChange={event => setTopic(event.target.value as SupportTopic)}>
              {Object.entries(topicLabels).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
            </select>
            <DuetIcon name="chevron" size={16} />
          </div>
        </div>
        <div className="duet-support-field">
          <div className="duet-support-label-row">
            <label htmlFor="supportMessage">Сообщение</label>
            <span id="supportLength" aria-hidden="true">{message.length} / {messageLimit}</span>
          </div>
          <textarea id="supportMessage" name="message" ref={input} required maxLength={messageLimit}
            placeholder="Опишите подробнее…" aria-describedby="supportHelp" value={message}
            readOnly={sending} onChange={event => setMessage(event.target.value)} />
        </div>
      </div>
      <p id="supportHelp">При отправке бот передаст в поддержку текст и ваш Telegram-профиль.<span className="duet-sr"> Максимум {messageLimit} символов.</span></p>
      <span className="duet-sr" id="supportLimitNote" role="status">{message.length === messageLimit ? `Достигнут предел: ${messageLimit} символов.` : ""}</span>
      <div>
        <div className="duet-support-actions">
          <button type="submit" disabled={sending}>{sending ? "Отправляем…" : "Отправить обращение"}</button>
          <button id="supportCopy" type="button" onClick={copy} aria-label="Копировать обращение"><DuetIcon name="copy" size={16} />Копировать</button>
        </div>
        <p id="supportStatus" role="status" aria-live="polite">{status}</p>
      </div>
    </form>
  </section>;
}
