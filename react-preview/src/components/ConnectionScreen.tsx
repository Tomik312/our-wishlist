import { screenProps, useScreen } from "../navigation";
import { runRoomAction, useRoomUi } from "../room-ui";
import { useOffline } from "../experience";
import { DuetIcon } from "./DuetIcon";

export function ConnectionScreen() {
  const screen = useScreen();
  const ui = useRoomUi();
  const offline = useOffline() && ui.connected;
  const inviteBusy = ui.disabled || ui.copying || ui.sharing;

  return <section className="app-view duet-connection" id="viewConnection" data-app-view="connection"
    aria-labelledby="connectionHeading" {...screenProps("connection", screen)}>
    <header className="page-heading duet-access-heading">
      <p className="duet-access-kicker">Для двоих</p>
      <h1 id="connectionHeading" tabIndex={-1}>Общий доступ</h1>
    </header>
    <section className="connection-card duet-access-body" aria-label="Подключение общего списка">
      <div className="duet-access-state">
        <span id="connectionStatus" data-state={offline ? "idle" : ui.phase} aria-live="polite" aria-atomic="true">
          {offline ? "Нет сети" : ui.status}
        </span>
        <p id="connectionHelp">{offline ? "Общий список сохранён. Чтобы снова синхронизировать изменения, подключитесь к интернету." : ui.hint}</p>
      </div>

      <div className="duet-access-section duet-access-start" id="connectionActions" hidden={ui.connected}>
        <button className="duet-access-button duet-access-primary" id="createRoomButton" type="button" disabled={ui.disabled}
          onClick={() => runRoomAction("create")}><DuetIcon name="plus" size={17} /><span>{ui.creating ? "Создаём список…" : "Создать общий список"}</span></button>
        <form className="duet-access-join" onSubmit={event => {
          event.preventDefault();
          if (!ui.disabled) runRoomAction("join");
        }}>
          <label htmlFor="inviteInput">Код приглашения</label>
          <div className="duet-access-join-row">
            <input id="inviteInput" type="text" maxLength={12} placeholder="Введите код" aria-label="Код приглашения"
              autoCapitalize="characters" autoComplete="off" spellCheck={false} enterKeyHint="go"
              onPaste={event => {
                const invitation = event.clipboardData.getData("text");
                const code = invitation.match(/(?:^|\n)[ \t]*Код приглашения:[ \t]*(?:\r?\n[ \t]*)?([A-F0-9]{10})(?=[ \t]*(?:\r?\n|$))/i)?.[1];
                if (code) {
                  event.preventDefault();
                  event.currentTarget.value = code.toUpperCase();
                }
              }}
              onInput={event => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }} />
            <button className="duet-access-button" id="joinRoomButton" type="submit" disabled={ui.disabled}>
              <span>{ui.joining ? "Подключаемся…" : "Войти"}</span><DuetIcon name="arrow" size={16} />
            </button>
          </div>
        </form>
      </div>

      <section className="duet-access-section" id="inviteCodeWrap" aria-labelledby="duetInviteTitle" hidden={!ui.connected || !ui.code}>
        <h2 id="duetInviteTitle">Код для второго участника</h2>
        <div className="duet-access-invitation">
          <strong id="inviteCodeText" dir="ltr">{ui.code}</strong>
          <div className="duet-access-buttons">
            <button className="duet-access-button" id="copyInviteButton" type="button" disabled={inviteBusy}
              onClick={() => runRoomAction("copy")}><DuetIcon name="copy" size={16} /><span>{ui.copying ? "Копируем…" : "Копировать"}</span></button>
            <button className="duet-access-button duet-access-primary" id="shareInviteButton" type="button" disabled={inviteBusy}
              onClick={() => runRoomAction("share")}><DuetIcon name="share" size={17} /><span>{ui.sharing ? "Открываем…" : "Поделиться"}</span></button>
          </div>
        </div>
      </section>

      <section className="connection-members duet-access-section" aria-labelledby="connectionMembersTitle">
        <div className="duet-access-members-heading">
          <h2 id="connectionMembersTitle">Участники списка</h2><span id="connectionParticipantsCount">0 из 2</span>
        </div>
        <div id="connectionParticipantList">
          <span className="home-presence-empty">Участники появятся после подключения общего списка</span>
        </div>
      </section>

      <div className="duet-access-section duet-access-exit" id="connectionExitActions" hidden={!ui.connected}>
        <button className="duet-access-button duet-access-quiet" id="exitRoomButton" type="button"
          aria-controls="connectionExitConfirm" aria-expanded={ui.exitOpen} hidden={ui.exitOpen} disabled={ui.exitDisabled}
          onClick={() => runRoomAction("requestExit")}>Выйти из общего режима</button>
        <div id="connectionExitConfirm" hidden={!ui.exitOpen} role="group" aria-labelledby="connectionExitTitle" aria-describedby="connectionExitCopy">
          <strong id="connectionExitTitle">Отключиться от этого списка?</strong>
          <p className="connection-exit-copy" id="connectionExitCopy">Список и все желания останутся сохранены. Второй участник сможет продолжить пользоваться общим списком. Отключение произойдёт только на этом устройстве.</p>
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
