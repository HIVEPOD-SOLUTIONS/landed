import { Buffer } from "buffer";
// The Stellar SDK expects Buffer in the browser.
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { listenForNavigation } from "./push";
import "./fonts.css";
import "./styles.css";

listenForNavigation();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
