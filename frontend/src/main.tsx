import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./auth";
import { App } from "./App";
import { applyTheme, readStoredTheme } from "./theme";
import { initAccessibility } from "./accessibility";
import "./styles.css";
import "./customer-theme.css";
import "./light-shared.css";
import "./light-customer.css";

applyTheme(readStoredTheme());
initAccessibility();

createRoot(document.getElementById("root")!).render(
    <StrictMode><BrowserRouter><AuthProvider><App /></AuthProvider></BrowserRouter></StrictMode>
);
