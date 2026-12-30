import { translate } from "../../i18n.js";
import React from "react";
import { Line } from "react-chartjs-2";
import { formatDate, formatMoney } from "../../utils/formatters";

export function PortfolioSparkline({ history, chartTheme }) {
  if (history.length < 2) return null;

  const { CHART_COLORS, commonTooltipOptions } = chartTheme;
  const first = history[0];
  const last = history[history.length - 1];
  const data = {
    datasets: [{
      data: history.map(({ as_of, market_value }) => ({ x: Date.parse(as_of), y: market_value })),
      borderColor: CHART_COLORS.positive,
      borderWidth: 2,
      backgroundColor: CHART_COLORS.lineFill,
      fill: "start",
      pointRadius: history.map((point) => point === last ? 3 : 0),
      pointBackgroundColor: CHART_COLORS.positive,
      pointBorderWidth: 0,
    }],
  };
  const options = {
    animation: false,
    maintainAspectRatio: false,
    layout: { padding: 4 },
    interaction: { intersect: false, axis: "x" },
    scales: { x: { type: "linear", display: false }, y: { display: false } },
    plugins: {
      legend: { display: false },
      tooltip: {
        ...commonTooltipOptions,
        callbacks: {
          title: ([item]) => formatDate(history[item.dataIndex].as_of),
          label: (item) => formatMoney(item.parsed.y),
        },
      },
    },
  };

  return (
    <figure className="portfolio-sparkline">
      <figcaption>{translate("Recorded portfolio history")}</figcaption>
      <div className="portfolio-sparkline-plot">
        <Line
          data={data}
          options={options}
          role="img"
          aria-label={`${translate("Recorded portfolio value in Canadian dollars.")} ${formatMoney(first.market_value)} ${translate("on")} ${formatDate(first.as_of)} ${translate("and")} ${formatMoney(last.market_value)} ${translate("on")} ${formatDate(last.as_of)}.`}
        />
      </div>
    </figure>
  );
}
