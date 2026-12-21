import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./app.css";

const host = document.getElementById("react-root");
if (!host) throw new Error("Missing OurWishlist React entry point");

// Render the React tree before connecting the transport and browser integration.
const root = createRoot(host);
flushSync(() => root.render(<App />));
void import("./app-controller.js");
