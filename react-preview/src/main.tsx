import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./generated/app.css";

const host = document.getElementById("react-root");
if (!host) throw new Error("Missing OurWishlist React entry point");

// The compatibility controller is started after React's full shell is mounted.
// Until its operations are ported to hooks, it attaches the existing data and Telegram flows.
const root = createRoot(host);
flushSync(() => root.render(<App />));
void import("./generated/controller.js");
