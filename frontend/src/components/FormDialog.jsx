import React, { useId, useLayoutEffect, useRef } from "react";

export function FormDialog({ title, eyebrow, onClose, children }) {
  const titleId = useId();
  const dialog = useRef(null);

  useLayoutEffect(() => {
    const trigger = document.activeElement;
    dialog.current.focus();
    return () => trigger?.focus({ preventScroll: true });
  }, []);

  function handleKey(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
    if (event.key !== "Tab") return;
    const controls = dialog.current.querySelectorAll("input:enabled:not([type=hidden]), select:enabled, textarea:enabled, button:enabled, a[href]");
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.target === dialog.current || event.target === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first)?.focus();
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-dialog" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true"
        aria-labelledby={titleId} onClick={event => event.stopPropagation()} onKeyDown={handleKey}>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}
