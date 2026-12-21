import { useRef, useState, type FormEvent } from "react";
import { screenProps, useScreen } from "../navigation";
import { sendSupport, type SupportTopic } from "../support-transport";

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
      setStatus("Обращение скопировано. Вставьте его в чат @meowwow812.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setStatus("Копирование недоступно. Выделите текст сообщения и скопируйте вручную.");
    }
  }

  return <section className="app-view" id="viewSupport" data-app-view="support" {...screenProps("support", screen)}>
    <header className="page-heading">
      <h1>Поддержка</h1>
      <p>Расскажите, что улучшить в OurWishlist</p>
    </header>
    <section className="panel support-card" aria-label="Обратная связь">
      <form className="support-form" id="supportForm" ref={form} onSubmit={submit}
        onInput={() => { input.current?.setCustomValidity(""); setStatus(""); }}>
        <label className="support-field" htmlFor="supportTopic">
          Тема обращения
          <select className="support-control" id="supportTopic" name="topic" value={topic}
            disabled={sending} onChange={event => setTopic(event.target.value as SupportTopic)}>
            {Object.entries(topicLabels).map(([key, title]) => <option value={key} key={key}>{title}</option>)}
          </select>
        </label>
        <label className="support-field" htmlFor="supportMessage">
          Сообщение
          <textarea className="support-control" id="supportMessage" name="message" ref={input} required maxLength={1500}
            placeholder="Что произошло или что хочется добавить?" aria-describedby="supportHelp" value={message}
            readOnly={sending} onChange={event => setMessage(event.target.value)} />
        </label>
        <p className="support-help" id="supportHelp">Бот передаст сообщение и ваш Telegram-профиль в поддержку. До 1500 символов. Отправка доступна при открытии приложения через Telegram.</p>
        <div className="support-actions">
          <button className="connection-button" type="submit" disabled={sending}>{sending ? "Отправляем…" : "Отправить обращение"}</button>
          <button className="connection-button secondary" id="supportCopy" type="button" onClick={copy}>Копировать обращение</button>
        </div>
        <p className="support-status" id="supportStatus" role="status" aria-live="polite">{status}</p>
      </form>
    </section>
  </section>;
}
