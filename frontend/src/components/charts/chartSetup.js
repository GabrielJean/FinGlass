import { locale } from "../../i18n.js";
import { useMemo } from "react";
import { useTheme } from "../../ThemeContext";
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from "chart.js";

// Register all required Chart.js modules
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

ChartJS.defaults.font.family = "'Manrope', system-ui, -apple-system, sans-serif";
ChartJS.defaults.locale = locale;
ChartJS.defaults.font.size = 12;

function withAlpha(hex, opacity) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}

// Resolve canvas colors from the same tokens as the UI. Recompute without
// remounting views, so switching themes preserves filters, forms, and data.
export function useChartTheme() {
  const { theme } = useTheme();
  return useMemo(() => {
    const styles = getComputedStyle(document.documentElement);
    const token = (name) => styles.getPropertyValue(name).trim();
    const accent = token("--accent");
    const positive = token("--positive");
    const negative = token("--negative");
    const secondary = token("--accent-secondary");
    const CHART_COLORS = {
      accent,
      accentFill: withAlpha(accent, 0.5),
      accentLineFill: withAlpha(accent, 0.08),
      positive,
      positiveFill: withAlpha(positive, 0.5),
      negative,
      negativeFill: withAlpha(negative, 0.5),
      secondary,
      secondaryFill: withAlpha(secondary, 0.5),
      warning: token("--warning-text"),
      rose: token("--rose"),
      lineFill: withAlpha(positive, 0.08),
      negativeLineFill: withAlpha(negative, 0.08),
      text: token("--text-muted"),
      surface: token("--bg-panel"),
      border: token("--border-panel"),
      grid: token("--chart-grid"),
    };
    const CHART_PALETTE = [
      accent, token("--accent-mint"), token("--accent-peach"), CHART_COLORS.rose, CHART_COLORS.warning,
      ...(theme === "light"
        ? ["#287aa1", "#347d7a", "#a65e5e", "#946c4d", "#487e9b", "#687b42", "#397d8a"]
        : ["#86c8e5", "#86b5b2", "#d3a29c", "#bd9e85", "#91b8ce", "#aab68d", "#8dc4ca"]),
    ];
    const commonTooltipOptions = {
      backgroundColor: token("--bg-subtle"),
      borderColor: token("--border-input"),
      borderWidth: 1,
      titleColor: token("--text-main"),
      titleFont: { weight: "700", size: 13 },
      bodyColor: CHART_COLORS.text,
      bodyFont: { size: 12 },
      padding: 10,
      cornerRadius: 8,
      boxPadding: 4,
      usePointStyle: true,
    };
    const commonScaleOptions = {
      grid: { color: CHART_COLORS.grid, tickColor: "transparent" },
      ticks: { color: CHART_COLORS.text, font: { size: 11 } },
      border: { color: CHART_COLORS.border },
    };
    return { CHART_COLORS, CHART_PALETTE, commonTooltipOptions, commonScaleOptions };
  }, [theme]);
}

export function formatCompactMoney(value) {
  const num = Number(value || 0);
  if (locale === "fr-CA") return num.toLocaleString(locale, { notation: "compact", style: "currency", currency: "CAD", maximumFractionDigits: 1 });
  if (Math.abs(num) >= 1000000) {
    return `$${(num / 1000000).toFixed(1)}M`;
  }
  if (Math.abs(num) >= 1000) {
    return `$${(num / 1000).toFixed(1)}k`;
  }
  return `$${num.toLocaleString(locale, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}
