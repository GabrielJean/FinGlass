import { translate } from "../i18n.js";
import React from "react";
import { Upload } from "lucide-react";

export function ImportButton({ onClick, className = "" }) {
  if (!onClick) return null;
  return (
    <button type="button" className={`secondary ${className}`.trim()} onClick={() => onClick()}>
      <Upload size={15} aria-hidden="true" /> {translate("Import data")}
    </button>
  );
}
