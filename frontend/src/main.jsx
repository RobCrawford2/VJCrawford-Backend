import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ErrorBoundary, reportScreenError } from "./ErrorBoundary";

// Errors outside React's rendering (e.g. in a click handler that wasn't caught).
window.addEventListener("error", (e) => reportScreenError(e.error || e.message));
window.addEventListener("unhandledrejection", (e) => {
  // A failed save is already shown to the person; only report genuine code errors.
  if (e.reason instanceof TypeError || e.reason instanceof ReferenceError) reportScreenError(e.reason);
});

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
