import { translate } from "../i18n.js";
import React, { useId, useState } from "react";
import { Lightbulb, X } from "lucide-react";
import "./FeatureTip.css";

export function FeatureTip({ tip, onDismiss, busy = false }) {
  const titleId = useId();
  const bannerId = useId();
  const [dismissing, setDismissing] = useState(false);
  const [dismissFailed, setDismissFailed] = useState(false);

  const dismiss = async () => {
    setDismissFailed(false);
    setDismissing(true);
    try {
      await onDismiss();
    } catch {
      setDismissFailed(true);
    } finally {
      setDismissing(false);
    }
  };

  return (
    <div className="feature-tip-action">
      <button type="button" className="secondary feature-tip-trigger" popoverTarget={bannerId}>
        <Lightbulb size={15} aria-hidden="true" /> {translate("Tips")}
      </button>
      <div className="feature-tip" id={bannerId} popover="auto" role="note" aria-labelledby={titleId}>
        <div className="feature-tip-copy">
          <p id={titleId} className="feature-tip-title">{tip.title}</p>
          <p className="feature-tip-text">{tip.text}</p>
          {dismissFailed && (
            <p className="feature-tip-error" role="alert">{translate("Couldn’t hide this tip. Try again.")}</p>
          )}
        </div>
        <div className="feature-tip-controls">
          <button
            type="button"
            className="link feature-tip-dismiss"
            disabled={dismissing || busy}
            onClick={dismiss}
          >
            {dismissing ? translate("Saving…") : translate("Don’t show me again")}
          </button>
          <button type="button" className="link feature-tip-close" popoverTarget={bannerId} popoverTargetAction="hide" aria-label={translate("Close tip")}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
