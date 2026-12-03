// OWNER: B6 (integration). Picks the data source: the Python API by default,
// the in-browser MOCK services with ?mock=1 (UI development without a backend).
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { createHttpMarketData, createHttpSnapshotService } from "./api/httpService";
import { createMockMarketData } from "./ui/mock/mockCandles";
import { createMockService } from "./ui/mock/mockService";
import "./styles.css";

const useMock = new URLSearchParams(window.location.search).get("mock") === "1";
const service = useMock ? createMockService() : createHttpSnapshotService();
const marketData = useMock ? createMockMarketData() : createHttpMarketData();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App service={service} marketData={marketData} />
  </StrictMode>,
);
