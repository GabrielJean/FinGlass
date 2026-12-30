import { translate } from "../../i18n.js";
import React from "react";
import { ChartNoAxesColumn } from "lucide-react";
import { EmptyState } from "../EmptyState";

export function ChartCard({
  title,
  subtitle,
  badge,
  action,
  height = 260,
  empty = false,
  emptyIcon = ChartNoAxesColumn,
  emptyMessage = translate("No data available to display."),
  children,
  className = "",
  style = {},
}) {
  return (
    <div
      className={`chart-card ${className}`}
      style={{
        background: "var(--bg-panel)",
        border: "1px solid var(--border-panel)",
        borderRadius: "var(--radius-lg)",
        padding: "1.25rem",
        display: "flex",
        flexDirection: "column",
        minWidth: 0,
        ...style,
      }}
    >
      <div
        className="chart-card-header"
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "flex-start",
          marginBottom: "1rem",
          gap: "0.75rem",
          flexWrap: "wrap",
        }}
      >
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <h4
              style={{
                margin: 0,
                fontSize: "0.9rem",
                fontWeight: 600,
                color: "var(--text-main)",
                letterSpacing: "-0.01em",
              }}
            >
              {title}
            </h4>
            {badge && (
              <span
                style={{
                  fontSize: "0.72rem",
                  padding: "0.15rem 0.5rem",
                  borderRadius: "var(--radius-pill)",
                  background: "var(--bg-hover)",
                  color: "var(--text-muted)",
                  fontWeight: 500,
                  border: "1px solid var(--border-dim)",
                }}
              >
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <p
              style={{
                margin: "0.25rem 0 0",
                fontSize: "0.8rem",
                color: "var(--text-muted)",
              }}
            >
              {subtitle}
            </p>
          )}
        </div>
        {action && <div>{action}</div>}
      </div>

      <div
        className="chart-card-body"
        style={{
          height: empty ? "auto" : `${height}px`,
          flex: empty ? 1 : undefined,
          position: "relative",
          width: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: empty ? Math.min(height, 128) : 0,
        }}
      >
        {empty ? (
          <EmptyState icon={emptyIcon}><p>{emptyMessage}</p></EmptyState>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
