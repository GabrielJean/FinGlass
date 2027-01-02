import { breakdownAmounts, BreakdownEditor, BreakdownSummary, itemLabel, seriesKey } from "../components/WorthBreakdown";
import { DataTable, TableBody } from "../components/DataTable";
import { SortHeader, useTableSort, CompactSort } from "../components/TableSort";
import { financialToday } from "../utils/financialCalendar.js";
import { locale, translate } from "../i18n.js";
import React, { useEffect, useState } from "react";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { EmptyState } from "../components/EmptyState";
import { FormDialog } from "../components/FormDialog";
import { formatMoney, formatDate, formatPercent } from "../utils/formatters";
import { Plus, Trash2, TrendingUp } from "lucide-react";
import { Line } from "react-chartjs-2";
import { formatCompactMoney, useChartTheme } from "../components/charts/chartSetup";
import { CollapsibleChartSection } from "../components/charts/CollapsibleChartSection";

// Match the currency formatter’s rounding for API values with sub-cent precision.
// This intermediate string is parsed as a number, so it always uses a decimal point.
const roundedDollars = new Intl.NumberFormat("en-CA", { useGrouping: false, maximumFractionDigits: 2 });

function snapshotAmount(item) {
  if (item?.amount == null || item.amount === "") return null;
  const value = Number(item.amount);
  return Number.isFinite(value) ? Number(roundedDollars.format(value)) : null;
}

function money(value) {
  return value == null ? translate("Not available") : formatMoney(value);
}

function WorthSummary({ latest, previous }) {
  const current = snapshotAmount(latest);
  const prior = snapshotAmount(previous);
  const amount = money(current);
  const change = current == null || prior == null ? null : (Math.round(current * 100) - Math.round(prior * 100)) / 100;
  return (
    <section className="registered-summary">
      <div className="registered-headline">
        <div className="registered-primary">
          <h2>{translate("Latest recorded net worth (CAD)")}</h2>
          <strong className="registered-amount" style={{ "--characters": amount.length }}>{amount}</strong>
          <time className="registered-status" dateTime={latest.entry_date}>{formatDate(latest.entry_date)}</time>
        </div>
        {previous ? <dl>
          <div>
            <dt>{translate("Previous snapshot on {date}", { date: formatDate(previous.entry_date) })}</dt>
            <dd>{money(prior)}</dd>
          </div>
          <div>
            <dt>{translate("Change Since Prior Snapshot")}</dt>
            <dd className={change > 0 ? "text-positive" : change < 0 ? "text-negative" : ""}>
              {change > 0 && "+"}{money(change)}
            </dd>
          </div>
          {change != null && prior > 0 && <div>
            <dt>{translate("Percentage change")}</dt>
            <dd>{formatPercent(change / prior * 100)}</dd>
          </div>}
        </dl> : <span className="registered-status">{translate("Record another snapshot on a different date to see the change.")}</span>}
      </div>
      {change != null && prior <= 0 && <p>{translate("Only the dollar change is shown because the previous balance was zero or negative.")}</p>}
    </section>
  );
}

function WorthChart({ history }) {
  const { CHART_COLORS, commonTooltipOptions, commonScaleOptions } = useChartTheme();
  const [series, setSeries] = useState("");
  const choices = new Map(history.flatMap(row => (row.breakdown || []).map(item => [seriesKey(item), itemLabel(item)])));
  const label = choices.get(series) || translate("Net worth");
  const points = history.map(row => {
    const item = series && row.breakdown?.find(entry => seriesKey(entry) === series);
    const value = item ? Number(item.amount) * (item.kind === "debt" ? -1 : 1) : null;
    return { x: Date.parse(row.entry_date), y: series ? value : snapshotAmount(row) };
  });
  const data = {
    datasets: [{
      label,
      data: points,
      borderColor: CHART_COLORS.accent,
      pointBackgroundColor: CHART_COLORS.accent,
      pointBorderColor: CHART_COLORS.surface,
      pointRadius: points.length > 25 ? 2 : 4,
      pointHoverRadius: 6,
      clip: 8,
    }],
  };
  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        ...commonTooltipOptions,
        callbacks: {
          title: items => formatDate(history[items[0].dataIndex].entry_date),
          label: ctx => money(ctx.parsed.y),
        },
      },
    },
    scales: {
      x: {
        ...commonScaleOptions,
        type: "linear",
        min: points[0].x,
        max: points.at(-1).x,
        grid: { display: false },
        // Use actual snapshot dates as tick candidates, spaced by elapsed time.
        afterBuildTicks: scale => {
          const first = points[0].x;
          const last = points.at(-1).x;
          const spacing = (last - first) * 110 / Math.max(1, scale.width - 100);
          const ticks = [{ value: first }];
          for (const { x } of points) {
            if (x - ticks.at(-1).value >= spacing && last - x >= spacing) ticks.push({ value: x });
          }
          ticks.push({ value: last });
          scale.ticks = ticks;
        },
        ticks: {
          ...commonScaleOptions.ticks,
          maxRotation: 0,
          autoSkip: false,
          callback: value => formatDate(new Date(value).toISOString()),
        },
      },
      y: {
        ...commonScaleOptions,
        ticks: { ...commonScaleOptions.ticks, callback: formatCompactMoney },
      },
    },
  };
  return (
    <CollapsibleChartSection title={translate("Historical Net Worth")}
      subtitle={translate("Recorded amounts in Canadian dollars")}
      storageKey="finglass_collapse_networth_chart" icon={TrendingUp}>
      {choices.size > 0 && <label className="worth-series">{translate("Chart series")}
        <select value={series} onChange={e => setSeries(e.target.value)}>
          <option value="">{translate("Net worth")}</option>
          {[...choices].map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>}
      <div className="worth-chart">
        <Line data={data} options={options} aria-label={label} />
      </div>
    </CollapsibleChartSection>
  );
}

function SnapshotHistory({ history, busy, onDelete, onEdit }) {
  const sort = useTableSort(0);
  const sortLabels = [translate("Date"), translate("Net worth (CAD)"), translate("Notes / Milestone")];
  const count = history.length.toLocaleString(locale);
  return (
    <section className="worth-history">
      <h2>{history.length === 1 ? translate("1 snapshot") : translate("{count} snapshots", { count })}</h2>
      <DataTable tabIndex={0} role="region" aria-label={translate("Historical Net Worth")} controls={<CompactSort sort={sort} labels={sortLabels} />}>
        <thead>
          <tr>
            <SortHeader sort={sort} column={0}>{sortLabels[0]}</SortHeader>
            <SortHeader sort={sort} column={1} className="num">{sortLabels[1]}</SortHeader>
            <SortHeader sort={sort} column={2}>{sortLabels[2]}</SortHeader>
            <th scope="col">{translate("Actions")}</th>
          </tr>
        </thead>
        <TableBody rows={sort.ordered(history, [item => item.entry_date, snapshotAmount, item => item.note])}>
          {item => {
            const date = formatDate(item.entry_date);
            return (
              <tr key={item.id}>
                <td><time dateTime={item.entry_date}>{date}</time></td>
                <td className="num"><strong>{money(snapshotAmount(item))}</strong></td>
                <td className="worth-note">
                  {item.note}
                  {item.breakdown?.length > 0 && <details>
                    <summary>{translate("Assets and debts")}</summary>
                    <BreakdownSummary items={item.breakdown} showItems />
                  </details>}
                </td>
                <td>
                  <button type="button" className="link" disabled={busy}
                    aria-label={translate("Edit breakdown for {date}", { date })} onClick={() => onEdit(item)}>
                    {item.breakdown?.length ? translate("Edit breakdown") : translate("Add breakdown")}
                  </button>
                  <button type="button" className="link destructive" disabled={busy}
                    title={translate("Delete snapshot")} aria-label={translate("Delete snapshot from {date}", { date })}
                    onClick={() => onDelete(item)}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </td>
              </tr>
            );
          }}
        </TableBody>
      </DataTable>
    </section>
  );
}

export function NetWorthView() {
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [history, setHistory] = useState(null);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [form, setForm] = useState(null);
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    api.netWorth.getHistory(controller.signal).then(res => {
      if (controller.signal.aborted) return;
      const entries = Array.isArray(res) ? res : res.history ?? res.rows;
      setHistory([...entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date)));
    }).catch(err => {
      if (!controller.signal.aborted) setError(err.message || translate("Failed to load net worth history."));
    });
    return () => controller.abort();
  }, [historyRevision]);

  function refresh() {
    setError("");
    setHistory(null);
    setHistoryRevision(previous => previous + 1);
  }

  function openForm() {
    const today = financialToday();
    setForm({ entry_date: today, amount: "", note: "", breakdown: [] });
    setFormError("");
  }

  function closeForm() {
    if (!busy) setForm(null);
  }

  async function handleSave(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFormError("");
    try {
      if (form.id) {
        await api.netWorth.updateBreakdown(form.id, form.breakdown);
        setNotice(translate("Breakdown saved."));
      } else {
        await api.netWorth.createEntry({ ...form, amount: form.breakdown.length ? breakdownAmounts(form.breakdown).net : form.amount });
        setNotice(translate("Net worth snapshot recorded."));
      }
      setForm(null);
      refresh();
    } catch (err) {
      setFormError(err.message || translate("Failed to save entry."));
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(item) {
    if (busy || !window.confirm(translate("Delete the snapshot of {amount} from {date}?", {
      amount: money(snapshotAmount(item)), date: formatDate(item.entry_date),
    }))) return;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      await api.netWorth.deleteEntry(item.id);
      setNotice(translate("Snapshot deleted."));
      refresh();
    } catch (err) {
      setError(err.message || translate("Failed to delete entry."));
    } finally {
      setBusy(false);
    }
  }

  const calculated = form?.breakdown.length ? breakdownAmounts(form.breakdown).net : null;
  const record = <button type="button" disabled={busy} onClick={openForm}>
    <Plus size={16} aria-hidden="true" />{translate("Record snapshot")}
  </button>;

  return (
    <div className="worth-view">
      <header className="top-bar">
        <div><h1>{translate("Net worth")}</h1></div>
        {history?.length > 0 && record}
      </header>
      {error && <div role="alert" className="error-banner">
        {error}
        {!history && <button type="button" className="secondary" onClick={refresh}>{translate("Try again")}</button>}
      </div>}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />
      {!history && !error && <p role="status">{translate("Loading net worth data...")}</p>}
      {history?.length === 0 && <section className="panel">
        <EmptyState icon={TrendingUp}>
          <h2>{translate("No net worth snapshots yet")}</h2>
          <p>{translate("Record your assets minus liabilities to start tracking your net worth over time.")}</p>
          {record}
        </EmptyState>
      </section>}
      {history?.length > 0 && <>
        <WorthSummary latest={history.at(-1)} previous={history.at(-2)} />
        {history.length > 1 && <WorthChart history={history} />}
        <SnapshotHistory history={history} busy={busy} onDelete={handleDelete}
          onEdit={item => {
            setFormError("");
            setForm({ ...item, breakdown: item.breakdown || [] });
          }} />
      </>}
      {form && <FormDialog title={form.id ? translate("Edit breakdown") : translate("Record Net Worth")} onClose={closeForm}>
        <form onSubmit={handleSave} className="stack">
          {form.id ? <>
            <strong>{translate("Recorded on {date}: {amount}", { date: formatDate(form.entry_date), amount: money(snapshotAmount(form)) })}</strong>
            {!form.breakdown.length && <p>{translate("Saving without items keeps the recorded total.")}</p>}
          </> : <>
            <p>{translate("Enter a total or add items below to calculate it automatically.")}</p>
            <div className="form-grid-2">
              <label>
                <span>{translate("Net Worth Total (CAD)")}</span>
                {calculated !== null ? <output className="worth-calculated">{money(calculated)}</output> : <input
                  type="number"
                  step="0.01"
                  required
                  placeholder={translate("e.g. 150000.00")}
                  value={form.amount}
                  onChange={(e) => setForm({ ...form, amount: e.target.value })}
                />}
              </label>

              <label>
                <span>{translate("Snapshot Date")}</span>
                <input
                  type="date"
                  required
                  value={form.entry_date}
                  onChange={(e) => setForm({ ...form, entry_date: e.target.value })}
                />
              </label>
            </div>

            <label>
              <span>{translate("Milestone Note (optional)")}</span>
              <input
                type="text"
                placeholder={translate("e.g. Year-end financial review")}
                value={form.note}
                onChange={(e) => setForm({ ...form, note: e.target.value })}
              />
            </label>
          </>}
          <BreakdownEditor items={form.breakdown}
            previous={history.findLast(row => row.entry_date < form.entry_date && row.breakdown?.length)}
            onChange={breakdown => setForm({ ...form, breakdown })} />
          {formError && <div className="error-banner" role="alert">{formError}</div>}
          <div className="modal-footer">
            <button type="button" className="secondary" disabled={busy} onClick={closeForm}>{translate("Cancel")}</button>
            <button type="submit" disabled={busy}>{form.id ? translate("Save breakdown") : translate("Record snapshot")}</button>
          </div>
        </form>
      </FormDialog>}
    </div>
  );
}
