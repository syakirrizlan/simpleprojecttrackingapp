import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { requestPersistentStorage } from "./db/db";
import { seedIfFirstRun } from "./db/seed";
import { initPwa } from "./lib/pwa";
import "./styles/tokens.css";
import "./styles/app.css";

initPwa();
void requestPersistentStorage();
void seedIfFirstRun().catch((e) => console.error("Sample data could not be added", e));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </StrictMode>,
);
