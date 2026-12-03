// OWNER: S4 (UI) in wave 1, S5 swaps the mock service for the real one in wave 2.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
