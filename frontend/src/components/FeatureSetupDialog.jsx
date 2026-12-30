import { translate } from "../i18n.js";
import React, { useEffect, useRef, useState } from "react";
import { featureCatalog, featureGroups } from "../utils/featureCatalog";
import "./FeatureSetupDialog.css";

export function FeatureSetupDialog({ features, onComplete }) {
  const dialogRef = useRef(null);
  const headingRef = useRef(null);
  const [selected, setSelected] = useState(() => Object.fromEntries(
    featureCatalog.map(({ key }) => [key, key === "imports"]),
  ));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    headingRef.current.focus();
    return () => dialog.close();
  }, []);

  async function save(selection) {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await onComplete(selection);
    } catch (err) {
      setError(err?.message || translate("Couldn’t save your feature preferences. Try again."));
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="feature-setup"
      aria-labelledby="feature-setup-title"
      aria-describedby="feature-setup-intro"
      onCancel={(event) => event.preventDefault()}
    >
      <form onSubmit={(event) => { event.preventDefault(); save(selected); }}>
        <header className="feature-setup-heading">
          <h2 id="feature-setup-title" ref={headingRef} tabIndex={-1}>{translate("Choose your FinGlass features")}</h2>
          <p id="feature-setup-intro">
            {translate("See what each feature does and what you’ll need to get started. Import data is preselected. No uploads are needed now.")}
          </p>
        </header>

        <div className="feature-setup-options">
          {featureGroups.map((group) => (
            <fieldset key={group.label} disabled={saving}>
              <legend>{group.label}</legend>
              {group.features.map((feature) => (
                <label className="feature-setup-option" key={feature.key}>
                  <input
                    type="checkbox"
                    checked={selected[feature.key]}
                    aria-labelledby={`feature-setup-${feature.key}-name`}
                    aria-describedby={`feature-setup-${feature.key}-purpose feature-setup-${feature.key}-inputs`}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelected((current) => ({ ...current, [feature.key]: checked }));
                    }}
                  />
                  <span className="feature-setup-option-content">
                    <strong id={`feature-setup-${feature.key}-name`}>{feature.label}</strong>
                    <span className="feature-setup-purpose" id={`feature-setup-${feature.key}-purpose`}>
                      <span className="feature-setup-block-label">{translate("Description")}</span>
                      <span>{feature.desc}</span>
                    </span>
                    <span className="feature-setup-inputs" id={`feature-setup-${feature.key}-inputs`}>
                      <span className="feature-setup-block-label">{translate("Requirements")}</span>
                      <span><b>{feature.effort}.</b> {feature.inputs}</span>
                    </span>
                  </span>
                </label>
              ))}
            </fieldset>
          ))}
        </div>

        <footer className="feature-setup-footer">
          {error && <p className="error-banner" role="alert">{error}</p>}
          <p>{translate("You can change your selection any time in")} <strong>{translate("Settings & Features")}</strong>.</p>
          <div className="feature-setup-actions">
            <button type="button" className="secondary" disabled={saving} onClick={() => save(features)}>
              {translate("Keep current features")}
            </button>
            <button type="submit" disabled={saving}>{saving ? translate("Saving…") : translate("Save feature selections")}</button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
