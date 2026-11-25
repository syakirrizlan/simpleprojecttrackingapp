import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { requestPersistentStorage } from "./db/db";
import { seedIfFirstRun } from "./db/seed";
import "./styles/tokens.css";
import "./styles/app.css";

registerSW({ immediate: true });
void requestPersistentStorage();
void seedIfFirstRun().catch((e) => console.error("Sample data could not be added", e));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
