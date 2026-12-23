import type { InviteOutcome } from "./room-invite";
import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

type RoomUi = {
  status: string;
  phase: "idle" | "loading" | "connected" | "error";
  hint: string;
  connected: boolean;
  exitOpen: boolean;
  code: string;
  disabled: boolean;
  exitDisabled: boolean;
  disconnectBusy: boolean;
  creating: boolean;
  joining: boolean;
  actionError: { action: "create" | "join"; message: string } | null;
  inviteOutcome: InviteOutcome;
  copying: boolean;
  sharing: boolean;
};
type RoomActions = Record<"create" | "join" | "copy" | "share" | "requestExit" | "cancelExit" | "exit", () => void>;
let state: RoomUi = {
  status: "Не подключено", phase: "idle", hint: "Создай список для двоих или войди по коду партнёра.",
  connected: false, exitOpen: false, code: "", disabled: true, exitDisabled: true,
  actionError: null, inviteOutcome: "none",
  disconnectBusy: false, creating: false, joining: false, copying: false, sharing: false
};
const listeners = new Set<() => void>();
let actions: Partial<RoomActions> = {};
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function useRoomUi() {
  return useSyncExternalStore(subscribe, () => state);
}
export function updateRoomUi(update: Partial<RoomUi>) {
  state = { ...state, ...update };
  flushSync(() => listeners.forEach(notify => notify()));
}
export function bindRoomActions(next: RoomActions) {
  actions = next;
}
export function runRoomAction(action: keyof RoomActions) {
  actions[action]?.();
}
