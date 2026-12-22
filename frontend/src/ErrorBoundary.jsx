import React from "react";
import { api } from "./api";

/** Sends a screen crash to the server (which alerts the firm's channel). Never throws. */
export function reportScreenError(error, where = window.location.pathname) {
  try {
    api.reportClientError({ message: String(error?.message || error).slice(0, 300), stack: String(error?.stack || "").slice(0, 1500), where }).catch(() => {});
  } catch (e) { /* reporting must never cause a second failure */ }
}

/**
 * If part of the screen crashes, show a calm message with a reload button
 * instead of a blank white page, and report it so it gets fixed.
 */
export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error) {
    reportScreenError(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div role="alert" style={{ maxWidth: 480, margin: "80px auto", padding: 24, fontFamily: "system-ui, sans-serif", lineHeight: 1.5 }}>
        <h2 style={{ marginTop: 0 }}>Something went wrong on this screen</h2>
        <p>Nothing you've already saved has been lost. The problem has been reported automatically.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ padding: "8px 16px", cursor: "pointer" }}>Reload</button>
      </div>
    );
  }
}
