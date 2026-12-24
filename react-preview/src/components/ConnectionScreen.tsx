import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { navigationProps, screenProps, useScreen } from "../navigation";
import { runRoomAction, updateRoomUi, useRoomUi } from "../room-ui";
import { buildInviteMessage, readInviteEntry } from "../room-invite";
import { useOffline } from "../experience";
import { openWishComposer } from "../open-wish-composer";
import { DuetIcon } from "./DuetIcon";

export function ConnectionScreen() {
  const screen = useScreen(), ui = useRoomUi(), offline = useOffline();
  const input = useRef<HTMLInputElement>(null);
  const entryActions = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<"create" | "join" | null>(null);
  const [entryError, setEntryError] = useState("");
  const busy = ui.disabled || offline;
  const inviteBusy = ui.disabled || ui.copying || ui.sharing;
  const joinError = entryError || (ui.actionError?.action === "join" ? ui.actionError.message : "");
  const manual = ui.inviteOutcome === "manual-code" || ui.inviteOutcome === "manual-invite";
  const copied = ui.inviteOutcome === "copied-code" ? "Код скопирован." :
    ui.inviteOutcome === "copied-invite" ? "Приглашение скопировано. Вставь его в чат с партнёром." : "";
  // The initiating Create/Join control disappears on success. Transfer focus
  // only for that explicit action, never on a background restore or view change.
  useLayoutEffect(() => {
    if (screen !== "connection") { pendingFocus.current = null; return; }
    if (ui.creating || ui.joining) {
      pendingFocus.current = ui.creating ? "create" : "join";
      return;
    }
    const action = pendingFocus.current;
    pendingFocus.current = null;
    if (!action || !ui.connected || ui.disabled || document.querySelector(".app-main")?.hasAttribute("inert") ||
        document.getElementById("appShell")?.hasAttribute("inert")) return;
    const active = document.activeElement;
    if (active !== document.body && active?.id !== "connectionHeading" && !entryActions.current?.contains(active)) return;
    const target = document.getElementById(action === "create" && ui.code ? "shareInviteButton" : "openWishesFromConnection");
    target?.focus();
  }, [screen, ui.creating, ui.joining, ui.connected, ui.disabled, ui.code]);

  function addOwnWish() {
    navigationProps("wishes", screen).onClick();
    openWishComposer(document.getElementById("addWishDisclosure") as HTMLDetailsElement | null);
  }

  function clearEntryError() {
    setEntryError("");
    if (ui.actionError?.action === "join") updateRoomUi({ actionError:null });
  }
  function join(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !input.current) return;
    if (entryError) { input.current.focus(); return; }
    const value = input.current.value, code = readInviteEntry(value);
    if (!code) {
      setEntryError(value.trim() ? "Проверь код: нужны только латинские буквы и цифры." : "Введи код из приглашения.");
      input.current.focus(); return;
    }
    clearEntryError(); input.current.value = code;
    runRoomAction("join");
  }

  return <section className="app-view duet-connection" id="viewConnection" data-app-view="connection"
    aria-labelledby="connectionHeading" {...screenProps("connection", screen)}>
    <header className="page-heading duet-access-heading">
      <h1 id="connectionHeading" tabIndex={-1}>Общий доступ</h1>
    </header>
    <section className="connection-card duet-access-body" aria-label="Подключение общего списка">
      <div className="duet-access-state">
        <span id="connectionStatus" data-state={offline ? "idle" : ui.phase} aria-live="polite" aria-atomic="true">
          {offline ? "Нет сети" : ui.status}
        </span>
        <p id="connectionHelp">{offline
          ? ui.connected ? "Ты остаёшься в списке. Когда интернет вернётся, список обновится."
                         : "Для подключения нужен интернет. Пока можно ввести код приглашения."
          : ui.hint}</p>
        {ui.connected && <>
          <button className="duet-access-button duet-access-primary duet-open-list" id="openWishesFromConnection" type="button" disabled={ui.disabled}
            onClick={navigationProps("wishes",screen).onClick}>Перейти к желаниям<DuetIcon name="arrow" size={16} /></button>
          <button className="duet-access-button duet-access-add" type="button" disabled={ui.disabled} onClick={addOwnWish}>
            <DuetIcon name="plus" size={18}/><span>Добавить своё желание</span>
          </button>
        </>}
      </div>

      <div className="duet-access-section duet-access-start" id="connectionActions" ref={entryActions} hidden={ui.connected}>
        <button className="duet-access-button duet-access-primary" id="createRoomButton" type="button" disabled={busy}
          onClick={() => {clearEntryError();runRoomAction("create");}}><DuetIcon name="plus" size={17} /><span>{ui.creating ? "Создаём список…" : "Создать общий список"}</span></button>
        {ui.actionError?.action === "create" && <p className="duet-access-feedback" role="alert">{ui.actionError.message}</p>}
        <form className="duet-access-join" onSubmit={join}>
          <label htmlFor="inviteInput">Код приглашения</label>
          <div className="duet-access-join-row">
            <input id="inviteInput" ref={input} type="text" placeholder="A1B2C3D4E5" aria-label="Код приглашения"
              aria-invalid={entryError ? true : undefined} aria-describedby={joinError ? "joinFeedback" : "inviteInputHelp"}
              autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="go"
              readOnly={ui.creating || ui.joining} onPaste={event => {
                const text = event.clipboardData.getData("text");
                if (!text || ui.creating || ui.joining) return;
                // Paste a full invitation as one code. Let native plain-text paste retain the selection/caret.
                if (/^[A-Za-z0-9]+$/.test(text)) return;
                event.preventDefault();
                const code = readInviteEntry(text);
                if (code) {event.currentTarget.value = code; clearEntryError();}
                else setEntryError("Вставь код отдельно или скопируй полное приглашение из OurWishlist.");
              }}
              onInput={event => {
                const target=event.currentTarget;
                // Do not collapse punctuation-separated tokens into a different valid room.
                if (/[a-z]/.test(target.value)) {
                  const cursor=target.selectionStart; target.value=target.value.replace(/[a-z]/g,c=>c.toUpperCase());
                  if(cursor!==null) target.setSelectionRange(cursor,cursor);
                }
                clearEntryError();
              }} />
            <button className="duet-access-button" id="joinRoomButton" type="submit" disabled={busy}>
              <span>{ui.joining ? "Входим…" : "Войти"}</span><DuetIcon name="arrow" size={16} />
            </button>
          </div>
          {joinError ? <p id="joinFeedback" className="duet-access-feedback" role="alert">{joinError}</p>
                     : <p id="inviteInputHelp" className="duet-access-caption">Можно вставить код или всё сообщение целиком.</p>}
        </form>
      </div>

      <section className="duet-access-section" id="inviteCodeWrap" aria-labelledby="duetInviteTitle" hidden={!ui.connected || !ui.code}>
        <h2 id="duetInviteTitle">Пригласить в список</h2>
        <div className="duet-invite-group">
          <div className="duet-code-line" data-long={ui.code.length > 16 || undefined}>
            <div><span className="duet-access-caption">Код приглашения</span><strong id="inviteCodeText" dir="ltr">{ui.code}</strong></div>
            <button className="duet-access-button duet-copy" id="copyInviteButton" type="button" aria-label="Копировать код" disabled={inviteBusy}
              onClick={() => runRoomAction("copy")}><DuetIcon name="copy" size={16} /><span>{ui.copying ? "Копируем…" : "Копировать"}</span></button>
          </div>
          <button className="duet-access-button duet-invite-share-action" id="shareInviteButton" type="button" disabled={inviteBusy}
            onClick={() => runRoomAction("share")}><DuetIcon name="share" size={20} /><span>{ui.sharing ? "Открываем…" : "Поделиться приглашением"}</span><DuetIcon name="chevron" size={16} /></button>
        </div>
        <p className="duet-access-caption">Отправь приглашение партнёру: в нём ссылка на бота и код доступа к общему списку.</p>
        <p className="duet-access-feedback" role="status" aria-live="polite" aria-atomic="true">{manual
          ? "Автокопирование недоступно. Скопируй текст ниже вручную." : copied}</p>
        {manual && <label className="duet-manual-label">{ui.inviteOutcome === "manual-invite" ? "Текст приглашения" : "Код для копирования"}
          <textarea readOnly rows={ui.inviteOutcome === "manual-invite" ? 4 : 1}
            value={ui.inviteOutcome === "manual-invite" ? buildInviteMessage(ui.code) : ui.code}
            onFocus={e=>e.currentTarget.select()} onClick={e=>e.currentTarget.select()}/></label>}
      </section>
      {ui.connected && !ui.code && <p className="duet-access-caption duet-code-pending">Код приглашения пока недоступен. Списком можно пользоваться и без него.</p>}

      <section className="connection-members duet-access-section" aria-labelledby="connectionMembersTitle">
        <div className="duet-access-members-heading">
          <h2 id="connectionMembersTitle">Участники списка</h2><span id="connectionParticipantsCount">0 из 2</span>
        </div>
        <div id="connectionParticipantList">
          <span className="home-presence-empty">Здесь появятся участники общего списка.</span>
        </div>
      </section>

      <div className="duet-access-section duet-access-exit" id="connectionExitActions" hidden={!ui.connected}>
        <button className="duet-access-button duet-access-quiet" id="exitRoomButton" type="button"
          aria-controls="connectionExitConfirm" aria-expanded={ui.exitOpen} hidden={ui.exitOpen} disabled={ui.exitDisabled}
          onClick={() => runRoomAction("requestExit")}><span>Выйти из общего режима</span><DuetIcon name="chevron" size={16} /></button>
        <div id="connectionExitConfirm" hidden={!ui.exitOpen} role="group" aria-labelledby="connectionExitTitle" aria-describedby="connectionExitCopy"
          onKeyDown={event => {if(event.key==="Escape" && !ui.disconnectBusy){event.preventDefault();runRoomAction("cancelExit");}}}>
          <strong id="connectionExitTitle">Отключиться от списка?</strong>
          <p className="connection-exit-copy" id="connectionExitCopy">Только на этом устройстве. Все желания сохранятся, а у партнёра останется доступ.</p>
          <div className="duet-access-buttons">
            <button className="duet-access-button duet-access-primary" id="cancelExitRoomButton" type="button" disabled={ui.disconnectBusy}
              onClick={() => runRoomAction("cancelExit")}>Остаться</button>
            <button className="duet-access-button duet-access-outline" id="confirmExitRoomButton" type="button" disabled={ui.exitDisabled}
              onClick={() => runRoomAction("exit")}>Выйти</button>
          </div>
        </div>
      </div>
    </section>
  </section>;
}
