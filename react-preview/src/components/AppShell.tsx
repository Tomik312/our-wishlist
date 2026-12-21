import { NetworkBanner } from "./SystemMessages";
import { Sidebar } from "./Sidebar";
import { WishesScreen } from "./WishesScreen";
import { ConnectionScreen } from "./ConnectionScreen";
import { SupportScreen } from "./SupportScreen";

export function AppShell() {
  return (
    <main className={"app-shell"} id={"appShell"}>
      <Sidebar />
      <button className={"sidebar-backdrop"} id={"sidebarBackdrop"} type={"button"} aria-label={"Закрыть боковое меню"} hidden />
      <div className={"app-main"}>
        <header className={"app-topbar"}>
          <button className={"sidebar-toggle"} id={"sidebarToggle"} type={"button"} aria-label={"Открыть меню"} aria-controls={"appSidebar"} aria-expanded={"false"}>{"☰"}</button>
          <div className={"app-topbar-brand"} aria-label={"OurWishlist"}>
            <span className={"app-topbar-brand-mark"} aria-hidden={"true"}>{"✿"}</span>
            <strong>{"OurWishlist"}</strong>
            <span className={"app-topbar-brand-heart"} aria-hidden={"true"}>{"♡"}</span>
          </div>
        </header>
        <NetworkBanner />
        <div className={"app-content"}>
          <WishesScreen />
          <ConnectionScreen />
          <SupportScreen />
        </div>
      </div>
    </main>
  );
}
