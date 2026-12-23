import { openSharedAccess } from "../navigation";
import { DuetIcon } from "./DuetIcon";
import { NetworkBanner } from "./SystemMessages";
import { Sidebar } from "./Sidebar";
import { MemoriesScreen } from "./MemoriesScreen";
import { WishesScreen } from "./WishesScreen";
import { ConnectionScreen } from "./ConnectionScreen";
import { SupportScreen } from "./SupportScreen";

export function AppShell() {
  return (
    <main className={"app-shell"} id={"appShell"}>
      <Sidebar />
      <button className={"sidebar-backdrop"} id={"sidebarBackdrop"} type={"button"} aria-label={"Закрыть боковое меню"} inert />
      <div className={"app-main"}>
        <header className={"app-topbar"}>
          <button className={"sidebar-toggle"} id={"sidebarToggle"} type={"button"} aria-label={"Открыть меню"} aria-controls={"appSidebar"} aria-expanded={"false"}><DuetIcon name="menu" /></button>
          <div className={"app-topbar-brand"} aria-label={"OurWishlist"}>
            <span className="app-topbar-brand-mark" aria-hidden="true"><DuetIcon name="leaf" size={17} /></span>
            <strong>Наш вишлист</strong>
          </div>
          <button type="button" className="duet-share" aria-label="Открыть общий доступ" onClick={openSharedAccess}><DuetIcon name="share" size={21} /></button>
        </header>
        <NetworkBanner />
        <div className={"app-content"}>
          <WishesScreen />
          <MemoriesScreen />
          <ConnectionScreen />
          <SupportScreen />
        </div>
      </div>
    </main>
  );
}
