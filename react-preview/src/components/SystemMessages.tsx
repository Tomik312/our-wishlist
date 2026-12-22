import { useExperience } from "../experience";

export function Toast() {
  const { toast, toastVisible } = useExperience();
  return <div className={toastVisible ? "toast show" : "toast"} id="toast" role="status" aria-live="polite" aria-atomic="true">{toast}</div>;
}

export function NetworkBanner() {
  const { offline } = useExperience();
  return <div className="network-status" id="networkStatus" role="status" aria-live="polite" aria-atomic="true" hidden={!offline}>
    {offline && <div className="duet-network-note">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true" focusable="false">
        <circle cx="12" cy="12" r="8.5" /><path d="M12 7.8v5M12 16.1h.01" />
      </svg>
      <span>Нет подключения к интернету. Изменения пока не синхронизируются.</span>
    </div>}
  </div>;
}
