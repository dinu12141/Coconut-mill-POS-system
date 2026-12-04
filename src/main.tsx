import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { captureError } from "@/lib/monitoring";
import { MillProvider } from "@/store/millStore";
import App from "./App";
import "./index.css";

if (typeof window !== "undefined") {
  window.addEventListener("error", (event) => {
    captureError(event.error ?? event.message, "window.error");
  });
  window.addEventListener("unhandledrejection", (event) => {
    event.preventDefault();
    captureError(event.reason, "window.unhandledrejection");
  });
}

const rootElement = document.getElementById("root");
if (rootElement) {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        <MillProvider>
          <App />
        </MillProvider>
      </ErrorBoundary>
    </StrictMode>
  );
}
