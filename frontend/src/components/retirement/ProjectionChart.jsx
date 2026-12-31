import { locale, translate } from "../../i18n.js";
import React, { useMemo, useState } from "react";
import { BarController, Chart as ChartJS, LineController } from "chart.js";
import { Chart } from "react-chartjs-2";
import { useTheme } from "../../ThemeContext";
import { getProjectionSeries, projectionModes } from "../../utils/projectionSeries";
import { formatCompactMoney, useChartTheme } from "../charts/chartSetup";
import "./ProjectionChart.css";

ChartJS.register(BarController, LineController);

const money = new Intl.NumberFormat(locale, {
  style: "currency",
  currency: "CAD",
  maximumFractionDigits: 0,
});
const difference = new Intl.NumberFormat(locale, { style: "currency", currency: "CAD", signDisplay: "exceptZero", maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
const formatValue = (value, unit) => (unit === "percent" ? percent : money).format(value);

const selectedYearGuide = {
  id: "selectedProjectionYear",
  afterDatasetsDraw(chart, _args, { yearIndex, color, hoverColor }) {
    const { ctx, chartArea, scales } = chart;
    const hovered = chart.getActiveElements()[0]?.index;
    const draw = (index, stroke, dash) => {
      if (index == null || index < 0 || index >= chart.data.labels.length) return;
      const x = scales.x.getPixelForValue(index);
      ctx.strokeStyle = stroke;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(x, chartArea.top);
      ctx.lineTo(x, chartArea.bottom);
      ctx.stroke();
    };
    ctx.save();
    draw(yearIndex, color, [3, 4]);
    if (hovered !== yearIndex) draw(hovered, hoverColor, [2, 3]);
    ctx.restore();
  },
};
const chartPlugins = [selectedYearGuide];
const yearLabel = ({ age, year }) => age == null ? String(year) : `${translate("Age")} ${age} · ${year}`;
const primarySeries = {
  income: "gross", spending: "spending", netWorth: "netWorth", accounts: "portfolio",
  taxes: "tax", withdrawals: "totalWithdrawals", risk: "median", estate: "afterTaxEstate",
};
const seriesPalettes = {
  dark: {
    employment: "#8ca2b9", qpp: "#61b5b1", oasGis: "#9ec6e5", pension: "#8296aa",
    investment: "#b6c9cf", registered: "#5599c2", nonRegistered: "#b1c3d9", tfsa: "#84ceb9", other: "#a6aebb",
  },
  light: {
    employment: "#526b80", qpp: "#267c78", oasGis: "#5686a8", pension: "#45687a",
    investment: "#6b8195", registered: "#195e87", nonRegistered: "#627285", tfsa: "#328374", other: "#687388",
  },
};

function getDataset(entry, colors, palette, sources, index, mode) {
  const seriesColors = {
    gross: colors.accent,
    tax: colors.negative,
    base: colors.text,
    ...sources,
    spending: colors.accent,
    cash: colors.positive,
    shortfall: colors.negative,
    netWorth: colors.accent,
    portfolio: mode === "accounts" ? colors.accent : sources.registered,
    assets: colors.positive,
    liabilities: colors.negative,
    tfsaBalance: sources.tfsa,
    tfsaWithdrawals: sources.tfsa,
    rrspBalance: sources.registered,
    rrspWithdrawals: sources.registered,
    rrifBalance: sources.oasGis,
    rrifWithdrawals: sources.oasGis,
    lifBalance: sources.qpp,
    lifWithdrawals: sources.qpp,
    nonRegBalance: sources.nonRegistered,
    nonRegWithdrawals: sources.nonRegistered,
    federalTax: sources.oasGis,
    quebecTax: sources.registered,
    oasClawback: colors.warning,
    effectiveTaxRate: colors.text,
    totalWithdrawals: colors.accent,
    grossEstate: sources.oasGis,
    terminalTaxes: colors.negative,
    afterTaxEstate: colors.positive,
    upper: sources.oasGis,
    median: colors.accent,
    lower: sources.oasGis,
  };
  const color = entry.style?.color ?? seriesColors[entry.id] ?? palette[index % palette.length];
  const shared = {
    id: entry.id, label: entry.label, data: entry.values, borderColor: color, backgroundColor: color,
    yAxisID: entry.unit === "percent" ? "rate" : "y", hidden: entry.hidden,
  };
  if (entry.kind === "bar") {
    return {
      ...shared, type: "bar", stack: "income", order: 3, borderRadius: 3,
      hoverBackgroundColor: color, maxBarThickness: 28, categoryPercentage: 0.76, barPercentage: 1,
    };
  }
  const primary = entry.id === primarySeries[mode];
  const bound = entry.kind === "line" && (entry.id === "upper" || entry.id === "lower");
  const linePatterns = [[3, 3], [8, 3], [10, 3, 2, 3], [2, 4], [12, 4]];
  const dash = entry.kind === "comparison" || entry.unit === "percent" ? [6, 5]
    : bound && entry.id === "lower" ? [3, 4]
    : primary || bound ? [] : linePatterns[index % linePatterns.length];
  return {
    ...shared,
    type: "line",
    borderWidth: primary ? 2.75 : bound ? 1.25 : 2,
    borderJoinStyle: "round",
    borderCapStyle: "round",
    borderDash: entry.style?.dash ?? dash,
    fill: false,
    order: ["comparison", "overlay"].includes(entry.kind) ? 0 : primary ? 1 : 2,
    pointRadius: entry.values.filter((value) => value != null).length === 1 ? 3 : 0,
    pointHoverRadius: 4,
    pointHoverBorderColor: colors.surface,
    pointHoverBorderWidth: 2,
    tension: 0,
  };
}

export function ProjectionSwatch({ style: { color, dash = [] }, type = "line" }) {
  let background = "currentColor";
  if (dash.some((length) => length > 0)) {
    // Canvas repeats odd-length dash arrays before alternating strokes and gaps.
    const pattern = dash.length % 2 ? [...dash, ...dash] : dash;
    let offset = 0;
    const stops = pattern.map((length, index) => {
      const start = offset;
      offset += length;
      return `${index % 2 ? "transparent" : "currentColor"} ${start}px ${offset}px`;
    });
    background = `repeating-linear-gradient(to right, ${stops.join(", ")})`;
  }
  return <span aria-hidden="true" className="projection-chart-swatch" data-type={type} style={{ color, background }} />;
}

export function DollarBasisToggle({ today, onTodayChange }) {
  return (
    <div className="projection-chart-segments" role="group" aria-label={translate("Dollar basis")}>
      <button type="button" aria-pressed={Boolean(today)} onClick={() => onTodayChange(true)}>{translate("Today’s dollars")}</button>
      <button type="button" aria-pressed={!today} onClick={() => onTodayChange(false)}>{translate("Future dollars")}</button>
    </div>
  );
}

export function ProjectionChart({
  simulation, baseline, today, onTodayChange, overlays, selectedYear, onSelectedYearChange, initialMode = "income",
}) {
  const [mode, setMode] = useState(initialMode);
  const [hiddenByMode, setHiddenByMode] = useState({});
  const [zoom, setZoom] = useState(null);
  const { theme: colorMode } = useTheme();
  const theme = useChartTheme();
  const { CHART_COLORS: colors, CHART_PALETTE: palette, commonTooltipOptions, commonScaleOptions } = theme;
  const { entries, years, measure } = useMemo(
    () => getProjectionSeries(simulation, baseline, today, mode, overlays),
    [simulation, baseline, today, mode, overlays],
  );
  const retirementAge = (simulation ?? overlays?.[0]?.simulation)?.plan?.household?.primary?.retirement_age;
  const activeYear = years.find(({ year }) => year === selectedYear)
    ?? years.find(({ age }) => age >= retirementAge)
    ?? years[0];
  const yearIndex = years.indexOf(activeYear);
  const span = Math.min(years.length, zoom?.span ?? years.length);
  const minimumSpan = Math.min(3, years.length);
  const centerIndex = years.findIndex(({ year }) => year === zoom?.centerYear);
  const start = Math.max(0, Math.min(years.length - span, (centerIndex < 0 ? yearIndex : centerIndex) - Math.floor(span / 2)));
  // An age chosen from the full year menu stays in view even when zoomed in.
  const first = Math.max(0, Math.min(yearIndex, Math.max(start, yearIndex - span + 1)));
  const visibleYears = useMemo(() => years.slice(first, first + span), [years, first, span]);
  const useAge = years.every(({ age }) => age != null);
  const hidden = hiddenByMode[mode];
  const setSeriesVisibility = (id) => setHiddenByMode((previous) => {
    const next = new Set(previous[mode]);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return { ...previous, [mode]: next };
  });
  const data = useMemo(() => {
    const datasets = entries.map((entry, index) => getDataset({
      ...entry, values: entry.values.slice(first, first + span), hidden: hidden?.has(entry.id) ?? false,
    }, colors, palette, seriesPalettes[colorMode], index, mode));
    const upper = !measure && datasets.find((dataset) => dataset.id === "upper" && !dataset.hidden);
    if (upper) {
      const lowerIndex = datasets.findIndex((dataset) => dataset.id === "lower" && !dataset.hidden);
      if (lowerIndex !== -1) upper.fill = { target: lowerIndex, above: colors.accentLineFill };
    }
    return { labels: visibleYears.map(({ age, year }) => String(useAge ? age : year)), datasets };
  }, [entries, visibleYears, first, span, measure, colors, palette, hidden, colorMode, mode, useAge]);
  const showsRate = data.datasets.some(({ hidden, yAxisID }) => !hidden && yAxisID === "rate");
  const showsDollars = data.datasets.some(({ hidden, yAxisID }) => !hidden && yAxisID === "y");
  const options = useMemo(() => ({
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    layout: { padding: { top: 6, right: 4 } },
    interaction: { mode: "index", intersect: false, axis: "x" },
    onClick: (event, _hits, chart) => {
      const index = chart.scales.x.getValueForPixel(event.x);
      if (visibleYears[index]) onSelectedYearChange(visibleYears[index].year);
    },
    plugins: {
      legend: { display: false },
      filler: { propagate: false },
      selectedProjectionYear: { yearIndex: yearIndex - first, color: colors.accent, hoverColor: colors.text },
      tooltip: {
        ...commonTooltipOptions,
        backgroundColor: colors.surface,
        bodyColor: commonTooltipOptions.titleColor,
        bodySpacing: 6,
        titleMarginBottom: 10,
        padding: 12,
        caretSize: 0,
        caretPadding: 10,
        boxWidth: 8,
        boxHeight: 8,
        callbacks: {
          title: (items) => items.length ? yearLabel(visibleYears[items[0].dataIndex]) : "",
          label: ({ dataset, raw }) => `${dataset.label}: ${formatValue(raw, dataset.yAxisID === "rate" ? "percent" : undefined)}`,
          labelPointStyle: () => ({ pointStyle: "rectRounded", rotation: 0 }),
        },
        itemSort: (a, b) => a.datasetIndex - b.datasetIndex,
        filter: (item) => item.raw != null && (item.dataset.type !== "bar" || item.raw !== 0),
      },
    },
    scales: {
      x: {
        ...commonScaleOptions,
        offset: true,
        stacked: true,
        grid: { display: false },
        border: { display: false },
        ticks: { ...commonScaleOptions.ticks, maxRotation: 0, autoSkipPadding: 24, maxTicksLimit: 8, padding: 7 },
        title: { display: true, text: useAge ? translate("Age") : translate("Year"), color: colors.text, font: { size: 11, weight: "600" } },
      },
      y: {
        ...commonScaleOptions,
        display: showsDollars,
        beginAtZero: true,
        grace: "5%",
        border: { display: false },
        grid: { ...commonScaleOptions.grid, drawTicks: false, color: ({ tick }) => tick?.value === 0 ? colors.border : colors.grid },
        ticks: { ...commonScaleOptions.ticks, maxTicksLimit: 6, padding: 9,
          callback: value => `${value < 0 ? "−" : ""}${formatCompactMoney(Math.abs(value)).replace(/\.0([kM])$/, "$1")}` },
      },
      ...(showsRate || mode === "taxes" ? {
        rate: {
          ...commonScaleOptions,
          axis: "y",
          position: "right",
          display: showsRate,
          beginAtZero: true,
          border: { display: false },
          grid: { ...commonScaleOptions.grid, drawOnChartArea: !showsDollars, drawTicks: false },
          ticks: { ...commonScaleOptions.ticks, maxTicksLimit: 6, padding: 9, callback: value => percent.format(value) },
        },
      } : {}),
    },
  }), [visibleYears, yearIndex, first, colors, commonTooltipOptions, commonScaleOptions,
    onSelectedYearChange, mode, showsDollars, showsRate, useAge]);
  const changeZoom = (nextSpan) => setZoom(nextSpan >= years.length ? null : { span: nextSpan, centerYear: activeYear.year });
  const baseValue = measure ? entries.find(entry => entry.id === "base")?.values[yearIndex] : null;
  const yearValues = entries.filter(({ id, values }) =>
    !hidden?.has(id) && values[yearIndex] != null);

  return (
    <div className="projection-chart">
      <div className="projection-chart-controls">
        <div className="projection-chart-segments" role="group" aria-label={translate("Projection measure")}>
          {projectionModes.map(([id, label]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
          ))}
        </div>
        <DollarBasisToggle today={today} onTodayChange={onTodayChange} />
      </div>
      <p className="projection-chart-measure">
        {measure ?? translate("Base plan")} · {today ? translate("Today’s dollars (CAD)") : translate("Future dollars (CAD)")}
      </p>
      {entries.length > 0 ? (
        <>
          <div className="projection-chart-plot">
            <div className="projection-chart-zoom">
              <span aria-live="polite">{visibleYears[0]?.year}–{visibleYears.at(-1)?.year}</span>
              {years.length > minimumSpan && (
                <div className="projection-chart-segments" role="group" aria-label={translate("Chart zoom")}>
                  <button type="button" disabled={span <= minimumSpan} onClick={() => changeZoom(Math.max(minimumSpan, Math.ceil(span / 2)))}>{translate("Zoom in")}</button>
                  <button type="button" disabled={!zoom} onClick={() => changeZoom(span * 2)}>{translate("Zoom out")}</button>
                  <button type="button" disabled={!zoom} onClick={() => setZoom(null)}>{translate("Reset zoom")}</button>
                </div>
              )}
            </div>
            {typeof window.CanvasRenderingContext2D !== "undefined" && (
              <div className="projection-chart-canvas" aria-hidden="true">
                <Chart type="line" data={data} options={options} plugins={chartPlugins} datasetIdKey="id" />
              </div>
            )}
            <ul className="projection-chart-legend" aria-label={translate("Chart series")}>
              {data.datasets.map((dataset) => {
                const swatch = <ProjectionSwatch type={dataset.type} style={{ color: dataset.borderColor, dash: dataset.borderDash }} />;
                return (
                  <li key={dataset.id}>
                    {measure && dataset.id === "base" ? (
                      <span className="projection-chart-series">{swatch}{dataset.label}</span>
                    ) : (
                      <button className="projection-chart-series" type="button" aria-pressed={!dataset.hidden}
                        onClick={() => setSeriesVisibility(dataset.id)}>{swatch}{dataset.label}</button>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
          <div className="projection-chart-detail">
            <label className="projection-chart-year">
              {translate("Projection year")}
              <select value={activeYear.year} onChange={(event) => onSelectedYearChange(Number(event.target.value))}>
                {years.map((year) => <option key={year.year} value={year.year}>{yearLabel(year)}</option>)}
              </select>
            </label>
            {yearValues.length ? (
              <dl className="projection-chart-values" aria-live="polite" aria-atomic="true">
                {yearValues.map(({ id, label, unit, values }) => (
                  <div key={id}>
                    <dt>{label}</dt>
                    <dd>
                      {formatValue(values[yearIndex], unit)}
                      {id !== "base" && Number.isFinite(baseValue) && (
                        <small>{translate("{change} vs. base", { change: difference.format(values[yearIndex] - baseValue) })}</small>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : <p className="projection-chart-measure" role="status">{translate("No visible values for this year.")}</p>}
          </div>
        </>
      ) : (
        <p className="projection-chart-empty" role="status">
          {mode === "risk" ? translate("Market risk results are currently unavailable.") : translate("Projection data is currently unavailable.")}
        </p>
      )}
    </div>
  );
}
