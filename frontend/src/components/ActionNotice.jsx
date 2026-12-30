import { translate } from "../i18n.js";
import React from "react";
import { AlertTriangle, CheckCircle, Info } from "lucide-react";

const icons = { success: CheckCircle, warning: AlertTriangle, info: Info };

export function ActionNotice({ notice, onDismiss, children }) {
  const Icon = icons[notice?.tone] ?? Info;

  return (
    <div className={notice ? `action-notice action-notice-${notice.tone}` : "action-notice-idle"}>
      <div className="action-notice-status" role="status" aria-atomic="true">
        {notice && (
          <span className="action-notice-message" key={notice.revision}>
            <Icon size={17} aria-hidden="true" />
            <span>{notice.message}</span>
          </span>
        )}
      </div>
      {notice && (onDismiss || children) && (
        <div className="action-notice-controls">
          {children}
          {onDismiss && <button type="button" className="link" onClick={onDismiss}>{translate("Dismiss")}</button>}
        </div>
      )}
    </div>
  );
}
