import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./app.css";
import "./duet.css";
import "./duet-sidebar.css";
import "./duet-connection.css";
import "./duet-support.css";
import "./duet-wishes.css";
import "./duet-home-editorial.css";
import "./components/wish-entry.css";
import "./duet-guidance.css";
import "./completion-feedback.css";

const host = document.getElementById("react-root");
if (!host) throw new Error("Missing OurWishlist React entry point");

// Render the React tree before connecting the transport and browser integration.
const root = createRoot(host);
flushSync(() => root.render(<App />));
void import("./app-controller.js").catch((error: unknown) => {
  console.error("Не удалось запустить OurWishlist:", error);
  root.render(
    <main className="app-content" role="alert">
      <section className="panel connection-card">
        <h1>Не удалось загрузить OurWishlist</h1>
        <p>Обновите приложение и попробуйте снова.</p>
        <button className="connection-button" type="button" onClick={() => window.location.reload()}>
          Повторить загрузку
        </button>
      </section>
    </main>,
  );
});
