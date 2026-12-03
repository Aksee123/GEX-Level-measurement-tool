// OWNER: B6 (integration) in wave B. Until then the UI runs on the mock service.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createMockService } from "./ui/mock/mockService";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App service={createMockService()} />
  </StrictMode>,
);
