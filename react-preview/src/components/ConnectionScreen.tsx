import { screenProps, useScreen } from "../navigation";
import { runRoomAction, useRoomUi } from "../room-ui";
import { useOffline } from "../experience";

export function ConnectionScreen() {
  const screen = useScreen();
  const ui = useRoomUi();
  const offline = useOffline() && ui.connected;
  return <section className="app-view" id="viewConnection" data-app-view="connection" {...screenProps("connection", screen)}>
    <header className="page-heading">
      <p className="page-eyebrow">СИНХРОНИЗАЦИЯ</p><h1 id="connectionHeading" tabIndex={-1}>Общий доступ</h1>
      <p>Подключите второго участника и делитесь желаниями</p>
    </header>
    <section className="panel connection-card" aria-label="Подключение общего списка">
      <div className="section-heading">
        <h2>Ваш общий список</h2>
        <span className="tiny-label connection-status" id="connectionStatus" data-state={offline ? "idle" : ui.phase} aria-live="polite">{offline ? "Нет сети" : ui.status}</span>
      </div>
      <p className="connection-help" id="connectionHelp">{offline ? "Общий список сохранён. Чтобы снова синхронизировать изменения, подключитесь к интернету." : ui.hint}</p>
      <section className="connection-members" aria-labelledby="connectionMembersTitle">
        <div className="connection-members-heading">
          <h3 id="connectionMembersTitle">Участники списка</h3><span id="connectionParticipantsCount">0 из 2</span>
        </div>
        <div className="connection-member-list" id="connectionParticipantList">
          <span className="home-presence-empty">Участники появятся после подключения общего списка</span>
        </div>
      </section>
      <div className="connection-actions" id="connectionActions" hidden={ui.connected}>
        <button className="connection-button" id="createRoomButton" type="button" disabled={ui.disabled}
          onClick={() => runRoomAction("create")}>{ui.creating ? "Создаём список…" : "Создать общий список"}</button>
        <div className="join-row">
          <input className="wish-input" id="inviteInput" type="text" maxLength={12} placeholder="Код приглашения" aria-label="Код приглашения"
            onPaste={event => {
              const invitation = event.clipboardData.getData("text");
              const code = invitation.match(/(?:^|\n)[ \t]*Код приглашения:[ \t]*(?:\r?\n[ \t]*)?([A-F0-9]{10})(?=[ \t]*(?:\r?\n|$))/i)?.[1];
              if (code) {
                event.preventDefault();
                event.currentTarget.value = code.toUpperCase();
              }
            }}
            onInput={event => { event.currentTarget.value = event.currentTarget.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); }} />
          <button className="connection-button secondary" id="joinRoomButton" type="button" disabled={ui.disabled}
            onClick={() => runRoomAction("join")}>{ui.joining ? "Подключаемся…" : "Войти"}</button>
        </div>
      </div>
      <div className="invite-code-wrap" id="inviteCodeWrap" hidden={!ui.connected || !ui.code}>
        <span className="tiny-label">Код для второго участника</span>
        <div className="invite-code-row">
          <strong id="inviteCodeText">{ui.code}</strong>
          <div className="invite-actions">
            <button className="connection-button secondary" id="copyInviteButton" type="button" disabled={ui.disabled || ui.copying || ui.sharing}
              onClick={() => runRoomAction("copy")}>{ui.copying ? "Копируем…" : "Копировать"}</button>
            <button className="connection-button secondary" id="shareInviteButton" type="button" disabled={ui.disabled || ui.copying || ui.sharing}
              onClick={() => runRoomAction("share")}>{ui.sharing ? "Открываем…" : "Поделиться"}</button>
          </div>
        </div>
      </div>
      <div className="connection-exit-actions" id="connectionExitActions" hidden={!ui.connected}>
        <button className="connection-button secondary connection-exit-trigger" id="exitRoomButton" type="button"
          hidden={ui.exitOpen} disabled={ui.exitDisabled} onClick={() => runRoomAction("requestExit")}>Выйти из общего режима</button>
        <div className="connection-exit-confirm" id="connectionExitConfirm" hidden={!ui.exitOpen}
          role="group" aria-labelledby="connectionExitTitle">
          <strong id="connectionExitTitle">Отключиться от этого списка?</strong>
          <p className="connection-exit-copy">Список и все желания останутся сохранены. Второй участник сможет продолжить пользоваться общим списком. Отключение произойдёт только на этом устройстве.</p>
          <div className="connection-exit-confirm-actions">
            <button className="connection-button secondary" id="cancelExitRoomButton" type="button" disabled={ui.disconnectBusy}
              onClick={() => runRoomAction("cancelExit")}>Остаться</button>
            <button className="connection-button" id="confirmExitRoomButton" type="button" disabled={ui.exitDisabled}
              onClick={() => runRoomAction("exit")}>Выйти</button>
          </div>
        </div>
      </div>
    </section>
  </section>;
}
