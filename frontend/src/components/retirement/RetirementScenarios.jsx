import { locale, translate } from "../../i18n.js";
import React, { useEffect, useMemo, useReducer, useState } from "react";
import { Copy, Plus, RotateCcw, Trash2 } from "lucide-react";
import { api } from "../../api";
import {
  appendScenario, inheritedWithdrawalPriority, maxAdditionalSavings,
  scenarioControls, scenarioDifferences, scenarioMetrics, scenarioPlan,
} from "../../utils/retirementScenarios";
import { ProjectionChart, ProjectionSwatch } from "./ProjectionChart";
import { useChartTheme } from "../charts/chartSetup";
import { ProjectionPeriod, percentage } from "./RetirementFigures";
import "./RetirementScenarios.css";

const dollars = new Intl.NumberFormat(locale, { style: "currency", currency: "CAD", maximumFractionDigits: 0 });
const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });

function formatAssumption(value, { unit, scale = 1 }) {
  if (typeof value === "string") return value;
  const displayed = value / scale;
  if (unit === "%") return percentage(displayed);
  return unit === "$" ? dollars.format(displayed) : number.format(displayed) + (unit || "");
}

function Slider({ field, value, onChange }) {
  const { label, min, max, step, scale } = field;
  const displayed = value / scale;
  const text = formatAssumption(value, field);
  return (
    <label className="scenario-slider">
      <span>{label}<strong>{text}</strong></span>
      {value !== field.base && <small>{translate("Base")} {formatAssumption(field.base, field)}</small>}
      <input type="range" aria-label={label} aria-valuetext={text} min={min} max={max} step={step}
        value={displayed} onChange={event => onChange(Number((Number(event.target.value) * scale).toFixed(6)))} />
    </label>
  );
}

const scenarioDashes = [[], [3, 3], [10, 4, 2, 4], [5, 3], [12, 4]];

function compareLabel(item, items) {
  const name = item.name.trim() || translate("Untitled");
  return name === translate("Base plan") || items.some((other) => other.id !== item.id && (other.name.trim() || translate("Untitled")) === name)
    ? `${name} ${translate("(scenario")} ${item.id})` : name;
}

function Outcomes({ columns, today }) {
  const money = (value) => Number.isFinite(value) ? dollars.format(value) : "—";
  const results = columns.map((column) => column.simulation ? scenarioMetrics(column.simulation, today) : null);
  const metrics = [
    [translate("Deterministic projection"), [
      [translate("Lifetime taxes & clawbacks"), (result) => money(result.taxes)],
      [translate("After-tax estate"), (result) => money(result.estate)],
      [translate("First portfolio depletion"), (result) => result.depletionAge === undefined ? "—" : result.depletionAge != null
        ? `${translate("Age")} ${result.depletionAge} · ${result.depletionYear}` : translate("None in projection")],
    ]],
    [translate("Monte Carlo trials"), [
      [translate("Trials that funded spending"), (result) => Number.isFinite(result.success) ? percentage(result.success) : "—"],
    ]],
  ];
  return (
    <div className="scenario-outcomes">
      <div className="table-wrap scenario-comparison" tabIndex={0} role="region" aria-label={translate("Scenario comparison")}>
        <table>
          <caption>{translate("Scenario comparison ·")} {today ? translate("Today’s dollars") : translate("Future dollars")}</caption>
          <thead>
            <tr>
              <th scope="col">{translate("Metric")}</th>
              {columns.map(({ id, label, style, simulation, error }) => (
                <th key={id} scope="col" className="scenario-result-heading">
                  <ProjectionSwatch style={style} /> <span className="scenario-result-name">{label}</span>
                  {!simulation && <small>{error ? translate("Calculation failed") : translate("Calculating…")}</small>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">{translate("Retirement age")}</th>
              {columns.map(({ id, plan, differences }) => (
                <td key={id} data-changed={differences.some(({ id }) => id === "primary.retirement_age") || undefined}
                  className="num">{plan.household.primary.retirement_age}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">{translate("Monthly spending before age 75")}<br /><small>{translate("In today’s dollars")}</small></th>
              {columns.map(({ id, plan, differences }) => (
                <td key={id} data-changed={differences.some(({ id }) => id === "spending.go_go_spending") || undefined}
                  className="num">{money(plan.spending.go_go_spending / 12)}</td>
              ))}
            </tr>
            <tr>
              <th scope="row">{translate("Other changed assumptions")}</th>
              {columns.map(({ id, differences }) => {
                const other = differences.filter(({ id }) => !["primary.retirement_age", "spending.go_go_spending"].includes(id));
                return <td key={id}>
                  {other.length ? (
                    <ul className="scenario-differences">
                      {other.map((difference) => (
                        <li key={difference.id}>
                          <strong>{difference.label}</strong><br />
                          {formatAssumption(difference.value, difference)}<br />
                          <small>{translate("Base")} {formatAssumption(difference.original, difference)}</small>
                        </li>
                      ))}
                    </ul>
                  ) : "—"}
                </td>;
              })}
            </tr>
          </tbody>
          {metrics.map(([group, rows]) => (
            <tbody key={group}>
              <tr className="scenario-metric-group"><th scope="rowgroup" colSpan={columns.length + 1}>{group}</th></tr>
              {rows.map(([label, format]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {results.map((result, index) => <td key={columns[index].id} className="num">{result ? format(result) : "—"}</td>)}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
      <p className="fine">{translate("Lifetime totals cover the full projection. Monte Carlo trials share the same market draws. A trial succeeds when it funds each year’s permitted spending within $1 in today’s dollars.")}</p>
    </div>
  );
}

function useScenarioResults(baseline, queueKey, retry) {
  const cache = useMemo(() => new Map(), [baseline]);
  const [, refresh] = useReducer((count) => count + 1, 0);
  useEffect(() => {
    const controller = new AbortController();
    const queue = JSON.parse(queueKey);
    // Keep current results and a bounded history for recently viewed or edited plans.
    const inactive = [...cache.keys()].filter((key) => !queue.includes(key));
    inactive.slice(0, Math.max(0, inactive.length - 12)).forEach((key) => cache.delete(key));
    const timer = setTimeout(async () => {
      for (const key of queue) {
        if (controller.signal.aborted) break;
        if (cache.has(key)) continue;
        const plan = JSON.parse(key);
        try {
          const result = await api.retirement.simulate({
            plan_data: plan, include_comparison: false, include_monte_carlo: true,
          }, controller.signal);
          if (controller.signal.aborted) break;
          cache.set(key, { simulation: { plan, result } });
        } catch (err) {
          if (controller.signal.aborted) break;
          cache.set(key, { error: err.message || translate("Could not calculate this scenario.") });
        }
        refresh();
      }
    }, 180);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [cache, queueKey, retry]);
  return cache;
}

export function RetirementScenarios({
  baseline, library, onChange, onApply, saving, today, onTodayChange, selectedYear, onSelectedYearChange,
}) {
  const { items, activeId, selectedIds } = library;
  const active = items.find(({ id }) => id === activeId);
  const { changes } = active;
  const [renaming, setRenaming] = useState(false);
  const [exportError, setExportError] = useState("");
  const [retry, setRetry] = useState(0);
  const { CHART_COLORS } = useChartTheme();
  const base = baseline.plan;
  const baseKey = JSON.stringify(base);
  const baseColumn = {
    id: "base", label: translate("Base plan"), plan: base, differences: [], simulation: baseline,
    style: { color: CHART_COLORS.text, dash: [8, 4] },
  };
  const scenarioColumns = items.filter(({ id }) => id === activeId || selectedIds.includes(id)).map((item) => {
    const plan = scenarioPlan(base, item.changes);
    const index = items.indexOf(item);
    return {
      id: item.id, label: compareLabel(item, items), plan, key: JSON.stringify(plan),
      differences: scenarioDifferences(base, plan),
      style: {
        color: item.id === activeId ? CHART_COLORS.accent : CHART_COLORS.secondary,
        dash: scenarioDashes[index % scenarioDashes.length],
      },
    };
  });
  const activeColumn = scenarioColumns.find(({ id }) => id === activeId);
  const keys = [activeColumn, ...scenarioColumns].map(({ key }) => key).filter((key) => key !== baseKey);
  const queueKey = JSON.stringify([...new Set(keys)]);
  const cache = useScenarioResults(baseline, queueKey, retry);
  const resolve = (column) => ({
    ...column, ...(column.key === baseKey ? { simulation: baseline } : cache.get(column.key)),
  });
  const columns = [baseColumn, ...scenarioColumns.filter(({ id }) => selectedIds.includes(id)).map(resolve)];
  const overlays = columns.filter(({ simulation }) => simulation);
  const { plan, simulation, error } = resolve(activeColumn);
  const unchanged = activeColumn.key === baseKey;
  const pending = !simulation && !error;
  const failed = scenarioColumns.filter(({ key }) => cache.get(key)?.error);

  const update = (patch) => onChange({ ...library, items: items.map((item) => item.id === activeId ? { ...item, ...patch } : item) });
  const add = (copy) => onChange(appendScenario(library, copy ? { ...changes } : {}, copy ? translate("{name} copy", { name: active.name }) : undefined));
  const remove = () => {
    if (window.confirm(translate("Delete this scenario from the draft?"))) {
      const next = items.filter(({ id }) => id !== activeId);
      const index = items.indexOf(active);
      onChange({
        items: next, activeId: next[Math.max(0, index - 1)].id, selectedIds: selectedIds.filter((id) => id !== activeId),
      });
    }
  };
  const toggleScenario = (id, checked) => {
    onChange({ ...library, selectedIds: checked ? [...selectedIds, id] : selectedIds.filter((selected) => selected !== id) });
  };
  const edit = (id, value, original) => {
    const next = { ...changes, [id]: value };
    if (value === original) delete next[id];
    update({ changes: next });
  };
  const sliders = scenarioControls(base).map(field => {
    const section = ["primary", "spouse"].includes(field.group) ? plan.household[field.group] : plan[field.group];
    return <Slider key={field.id} field={field} value={section[field.key]}
      onChange={value => edit(field.id, value, field.base)} />;
  });

  return (
    <section className="scenario-lab panel">
      <h2>{translate("Compare scenarios")} <ProjectionPeriod rows={baseline.result.audit_table} /></h2>
      <div className="scenario-tools">
        {renaming ? <input aria-label={translate("Scenario name")} placeholder={translate("Scenario name")} maxLength={60}
          autoFocus onFocus={e => e.target.select()} value={active.name}
          onKeyDown={e => { if (e.key === "Enter") setRenaming(false); }}
          onChange={e => update({ name: e.target.value })} /> :
        <select aria-label={translate("Scenario to edit")} value={activeId} onChange={e => onChange({ ...library, activeId: Number(e.target.value) })}>
          {items.map((item) => <option key={item.id} value={item.id}>{compareLabel(item, items)}</option>)}
        </select>}
        <button type="button" className="secondary" onClick={() => setRenaming(!renaming)}>{renaming ? translate("Done") : translate("Rename")}</button>
        <button type="button" className="secondary" onClick={() => add(false)}><Plus size={15}/>{translate("New")}</button>
        <button type="button" className="secondary" onClick={() => add(true)}><Copy size={15}/>{translate("Copy")}</button>
        <button type="button" className="secondary" disabled={items.length === 1} onClick={remove}><Trash2 size={15}/>{translate("Delete")}</button>
      </div>
      <div className="scenario-sliders">{sliders.slice(0, 4)}</div>
      <details>
        <summary>{translate("More assumptions")}</summary>
        <div className="scenario-sliders">
          {sliders.slice(4)}
          <label>{translate("Default investment mix")}
            <select value={changes.equities ?? ""} onChange={e => edit("equities", Number(e.target.value), 0)}>
              <option value="">{translate("Base allocation")}</option>
              {[30, 60, 80].map(value => <option key={value} value={value / 100}>{value}{translate("% stocks ·")} {95 - value}{translate("% bonds · 5% cash")}</option>)}
            </select>
          </label>
          <label>{translate("Withdrawal strategy")}
            <select value={plan.strategy.mode} onChange={e => edit("mode", e.target.value, base.strategy.mode)}>
              <option value="STANDARD">{translate("Standard")}</option><option value="RRSP_MELTDOWN">{translate("RRSP meltdown")}</option>
            </select>
          </label>
          <label>{translate("Withdrawal order")}
            <select value={plan.strategy.withdrawal_priority ?? "STANDARD"}
              onChange={e => edit("withdrawal_priority", e.target.value, inheritedWithdrawalPriority(base, changes.mode))}>
              <option value="STANDARD">{translate("Standard order")}</option>
              <option value="CLAWBACK_SHIELD">{translate("OAS clawback shield")}</option>
            </select>
          </label>
          {plan.strategy.mode === "RRSP_MELTDOWN" && (
            <label>{translate("RRSP meltdown ceiling")}
              <select value={plan.strategy.target_taxable_ceiling_type ?? "BRACKET_2"}
                onChange={e => edit("target_taxable_ceiling_type", e.target.value, base.strategy.target_taxable_ceiling_type)}>
                <option value="BRACKET_2">{translate("Top of the first Québec tax bracket")}</option>
                <option value="OAS_CLAWBACK">{translate("OAS recovery threshold")}</option>
              </select>
            </label>
          )}
          <label>{translate("Additional upfront non-registered savings ($)")}
            <input type="number" min={0} max={maxAdditionalSavings} step="0.01" value={changes.additional_savings ?? 0}
              onChange={e => edit("additional_savings", Math.min(maxAdditionalSavings, Math.max(0, Number(e.target.value))), 0)} />
          </label>
        </div>
      </details>
      <div className="scenario-status">
        <span role="status">{error ? translate("Scenario calculation failed") : pending ? translate("Updating projection…") : unchanged ? translate("Matches base plan") : translate("Projection updated")}</span>
        <button type="button" className="secondary" disabled={!Object.keys(changes).length} onClick={() => update({ changes: {} })}><RotateCcw size={14}/>{translate("Reset")}</button>
      </div>
      <fieldset className="scenario-selection">
        <legend>{translate("Compare scenarios")}</legend>
        {items.map((item) => (
          <label key={item.id}>
            <input type="checkbox" checked={selectedIds.includes(item.id)}
              onChange={(event) => toggleScenario(item.id, event.target.checked)} />
            {compareLabel(item, items)}
          </label>
        ))}
      </fieldset>
      {failed.length > 0 && (
        <div className="error-banner" role="alert">
          <ul>{failed.map(({ id, label, key }) => <li key={id}>{label} · {cache.get(key).error}</li>)}</ul>
          <button type="button" className="secondary" onClick={() => {
            failed.forEach(({ key }) => cache.delete(key));
            setRetry((count) => count + 1);
          }}>{translate("Retry calculations")}</button>
        </div>
      )}
      <ProjectionChart simulation={baseline} overlays={overlays} today={today} onTodayChange={onTodayChange}
        selectedYear={selectedYear} onSelectedYearChange={onSelectedYearChange} />
      <Outcomes columns={columns} today={today} />
      {exportError && <p role="alert" className="error-banner">{exportError}</p>}
      <div className="scenario-footer">
        <p>{translate("Save Plan keeps your named scenarios. Each follows the base plan except for the assumptions you change.")}</p>
        <button type="button" className="secondary" disabled={!simulation} onClick={async () => {
          setExportError("");
          try { await api.retirement.exportCsv(simulation.plan); }
          catch (err) { setExportError(err.message || translate("Could not export this scenario.")); }
        }}>{translate("Export scenario CSV")}</button>
        <button type="button" disabled={unchanged || !simulation || saving} onClick={() => onApply(plan)}>{translate("Use as base plan")}</button>
      </div>
    </section>
  );
}
