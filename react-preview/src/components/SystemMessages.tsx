import { useExperience } from "../experience";

export function Toast() {
  const { toast, toastVisible } = useExperience();
  return <div className={toastVisible ? "toast show" : "toast"} id="toast" role="status" aria-live="polite">{toast}</div>;
}

export function NetworkBanner() {
  const { offline } = useExperience();
  return <div className="network-status" id="networkStatus" role="status" aria-live="polite" hidden={!offline}>
    {offline ? "Нет подключения к интернету. Изменения пока не синхронизируются." : ""}
  </div>;
}
