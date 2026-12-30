import { translate } from "../../i18n.js";
import React, { useId, useState } from "react";
import { ChevronDown, BarChart3 } from "lucide-react";

export function CollapsibleChartSection({
  title = translate("Analytics & Visualizations"),
  subtitle = translate("Interactive charts and trends"),
  icon: Icon = BarChart3,
  storageKey,
  defaultOpen = true,
  chartCount,
  children,
  style = {},
}) {
  const contentId = useId();
  const [isOpen, setIsOpen] = useState(() => {
    try {
      const stored = storageKey ? localStorage.getItem(storageKey) : null;
      return stored === null ? defaultOpen : stored === "true";
    } catch {
      return defaultOpen;
    }
  });

  const toggle = () => {
    const next = !isOpen;
    setIsOpen(next);
    try {
      if (storageKey) localStorage.setItem(storageKey, String(next));
    } catch {
      // Charts remain usable when browser storage is unavailable.
    }
  };

  return (
    <section
      className={`collapsible-charts-container ${isOpen ? "is-open" : "is-collapsed"}`}
      style={{ marginBottom: "2rem", ...style }}
    >
      <h2 className="collapsible-charts-heading">
        <button
          type="button"
          className="collapsible-charts-header-card"
          onClick={toggle}
          aria-expanded={isOpen}
          aria-controls={contentId}
        >
          <Icon size={18} aria-hidden="true" />
          <span className="collapsible-charts-label">
            <span className="collapsible-charts-title">
              {title}
              {chartCount !== undefined && <span className="chart-count">{chartCount} {chartCount === 1 ? translate("chart") : translate("charts")}</span>}
            </span>
            {subtitle && <span className="collapsible-charts-subtitle">{subtitle}</span>}
          </span>
          <span className="collapsible-charts-action">{isOpen ? translate("Hide charts") : translate("Show charts")}</span>
          <ChevronDown size={16} className="collapsible-charts-chevron" aria-hidden="true" />
        </button>
      </h2>
      <div id={contentId} className="collapsible-charts-content" hidden={!isOpen}>
        {isOpen && children}
      </div>
    </section>
  );
}
