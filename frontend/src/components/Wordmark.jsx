import React from "react";

export function Wordmark({ version }) {
  return (
    <div className="wordmark">
      <img src="/static/finglass-mark.png" alt="" width="32" height="32" />
      <span className="wordmark-name">Fin<span>Glass</span></span>
      {version && <span className="badge">v{version}</span>}
    </div>
  );
}
