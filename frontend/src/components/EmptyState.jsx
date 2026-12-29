import React from "react";

export function EmptyState({ icon: Icon, children }) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon" aria-hidden="true"><Icon size={20} /></span>
      {children}
    </div>
  );
}
