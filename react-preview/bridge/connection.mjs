export const updateConnectionUI = String.raw`
      function updateConnectionUI(connected) {
        updateRoomUi({
          status: connected ? "Подключено 💗" : "Не подключено",
          phase: connected ? "connected" : "idle",
          hint: connected
            ? "Это общий список. Изменения будут видны обоим участникам."
            : "Создай общий список и отправь код приглашения второму человеку.",
          connected, code: connected ? inviteCode || "" : "", exitOpen: false
        });
        updateActionButtons();
      }`;

export const bindConnection = String.raw`
      bindRoomActions({
        create: createRoom, join: joinRoom, copy: copyInvite, share: shareInvite,
        requestExit() {
          if (!roomId || disconnectBusy || busy) return;
          updateRoomUi({ exitOpen: true });
          elements.confirmExitRoom.focus();
        },
        cancelExit() {
          if (disconnectBusy) return;
          updateRoomUi({ exitOpen: false });
          elements.exitRoom.focus();
        },
        exit: disconnectFromRoom
      });`;

export function adaptConnection(controller) {
  const patch = (pattern, replacement) => {
    if (!pattern.test(controller)) throw new Error("Cannot identify React room control: " + pattern);
    controller = controller.replace(pattern, replacement);
  };
  patch(/elements\.create\.disabled = disabled;[\s\S]*?elements\.shareInvite\.textContent = [^;]*;/,
    `updateRoomUi({ disabled, exitDisabled, disconnectBusy, creating: busy && busyAction === "create",
          joining: busy && busyAction === "join", copying: copyBusy, sharing: shareBusy });`);
  patch(/elements\.status\.textContent = "Подключаемся…";[\s\S]*?elements\.status\.setAttribute\("aria-live", "polite"\);/,
    'updateRoomUi({ status: "Подключаемся…", phase: "loading", hint: "Проверяем подключение и загружаем общий список.", connected: false });');
  patch(/elements\.status\.textContent = "Ошибка подключения";[\s\S]*?elements\.actions\.hidden = false;/,
    'updateRoomUi({ status: "Ошибка подключения", phase: "error", hint: friendlyMessage, connected: false });');
  patch(/elements\.help\.textContent = ("[^"]+");/g, "updateRoomUi({ hint: $1 });");
  patch(/elements\.shareInvite\.addEventListener\("click", shareInvite\);\s*elements\.copyInvite\.addEventListener\("click", async \(\) => \{/,
    "async function copyInvite() {");
  patch(/\n      \}\);\n      elements\.inviteInput\.addEventListener\("input", [\s\S]*?\n      \}\);/, "\n      }");
  return controller;
}
