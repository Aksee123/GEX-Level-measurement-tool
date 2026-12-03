// OWNER: S4 (UI) in wave 1, S5 swaps the mock service for the real one in wave 2.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createSnapshotService } from "./services/snapshotService";
import { createMockService } from "./ui/mock/mockService";
import "./styles.css";

// Real (synthetic fixture) data by default. `?mock=1` keeps the S4 mock reachable for UI work.
const useMock = new URLSearchParams(window.location.search).get("mock") === "1";
const service = useMock ? createMockService() : createSnapshotService();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App service={service} />
  </StrictMode>,
);
