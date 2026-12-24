import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

type Coach = {
  open: boolean; index: number; total: number; finishTarget: "previous" | "connection" | "wishes";
  icon: string; kicker: string; title: string; description: string;
};

type Experience = {
  dark: boolean;
  toast: string;
  toastVisible: boolean;
  offline: boolean;
  coach: Coach;
};

let state: Experience = {
  dark: document.documentElement.dataset.theme === "dark",
  toast: "", toastVisible: false, offline: false,
  coach: {
    open: false, index: 0, total: 5, finishTarget: "previous", icon: "✿", kicker: "ПЕРВОЕ ЗНАКОМСТВО",
    title: "Мечты любят планы", description: "Покажем, как пользоваться OurWishlist."
  }
};
const subscribers = new Set<() => void>();
function subscribe(notify: () => void) {
  subscribers.add(notify);
  return () => { subscribers.delete(notify); };
}
export function useOffline() {
  return useSyncExternalStore(subscribe, () => state.offline);
}
export function useExperience() {
  return useSyncExternalStore(subscribe, () => state);
}
export function updateExperience(update: Partial<Experience>) {
  state = { ...state, ...update };
  flushSync(() => subscribers.forEach(notify => notify()));
}
export function updateCoach(update: Partial<Coach>) {
  updateExperience({ coach: { ...state.coach, ...update } });
}
type SettingsAction = "theme" | "replay" | "next" | "back" | "finish";
const actions: Partial<Record<SettingsAction, () => void>> = {};
export function bindExperience(action: SettingsAction, handler: () => void) {
  actions[action] = handler;
}
export function experienceAction(action: SettingsAction) {
  actions[action]?.();
}
