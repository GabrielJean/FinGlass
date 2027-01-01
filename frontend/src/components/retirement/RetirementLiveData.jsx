import { SortHeader, useTableSort } from "../TableSort";
import { formatDate } from "../../utils/formatters";
import { locale, translate } from "../../i18n.js";
import React, { useEffect, useState } from "react";
import { api } from "../../api";
import { liveFieldLabels, liveFieldValue } from "../../utils/retirementLiveData";
import "./RetirementLiveData.css";

const currency = new Intl.NumberFormat(locale, { style: "currency", currency: "CAD" });
const format = (value) => value == null || value === "" ? "—" : currency.format(value);
const housingFields = ["primary_residence_value", "mortgage_balance", "secondary_property_value"];
const choice = (path) => path.startsWith("accounts.non_reg_") ? "accounts.non_reg" : path;

function HousingRecord({ housing, onSaved }) {
  const [values, setValues] = useState(housing ?? {});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const save = async (event) => {
    event.preventDefault();
    setBusy(true);
    setMessage("");
    try {
      const { housing: saved } = await api.retirement.saveHousing({
        as_of: values.as_of,
        ...Object.fromEntries(housingFields.map(field => [
          field, values[field] === "" || values[field] == null ? null : values[field],
        ])),
      });
      setValues(saved ?? {});
      onSaved();
      setMessage(translate("Housing record saved. Review any new values above."));
    } catch (error) {
      setMessage(error.message || translate("Could not save the housing record."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="retirement-detail">
      <summary>{translate("Property and mortgage record")}</summary>
      <p>{translate("Enter values from a property estimate or mortgage statement. Leave a field blank if the amount is unknown, or enter zero if it does not apply.")}</p>
      <form onSubmit={save}>
        <div className="retirement-fields">
          <label>{translate("Statement or valuation date")}
            <input type="date" value={values.as_of ?? ""}
              onChange={event => setValues({ ...values, as_of: event.target.value })} />
          </label>
          {housingFields.map(field => (
            <label key={field}>{liveFieldLabels[`accounts.${field}`]} ($)
              <input type="number" min="0" step="0.01" value={values[field] ?? ""}
                onChange={event => setValues({ ...values, [field]: event.target.value })} />
            </label>
          ))}
        </div>
        <button type="submit" className="secondary" disabled={busy}>{busy ? translate("Saving…") : translate("Save housing record")}</button>
        {message && <p role="status">{message}</p>}
      </form>
    </details>
  );
}

export function RetirementLiveData({ plan, onApply, onManual, onEditManual, onContributions }) {
  const sort = useTableSort();
  const reviewed = Object.entries(plan.live_data ?? {}).filter(([path, record]) => (
    Object.hasOwn(liveFieldLabels, path) && Number.isFinite(record?.value)
  ));
  const hasReviewed = reviewed.length > 0;
  const [mode, setMode] = useState(hasReviewed ? "live" : "manual");
  const [source, setSource] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [selected, setSelected] = useState(new Set());

  useEffect(() => {
    if (mode !== "live") return;
    const request = new AbortController();
    setLoading(true);
    setSelected(new Set());
    setError("");
    api.retirement.getLiveData(request.signal).then(data => {
      if (!request.signal.aborted) setSource(data);
    }).catch(err => {
      if (!request.signal.aborted) setError(err.message || translate("Could not load FinGlass data."));
    }).finally(() => {
      if (!request.signal.aborted) setLoading(false);
    });
    return () => request.abort();
  }, [mode, refresh]);

  const suggestions = (source?.suggestions ?? []).filter(({ path }) => Object.hasOwn(liveFieldLabels, path));
  const chosen = suggestions.filter(({ path }) => selected.has(choice(path)));
  const apply = () => {
    onApply(chosen);
    setSelected(new Set());
  };
  function switchMode(next) {
    if (next === "manual" && hasReviewed) onManual();
    if (next === "live") setSource(null);
    setMode(next);
  }
  return (
    <section className="panel retirement-live">
      <header className="retirement-section-heading">
        <div>
          <h2>{translate("Plan data sources")}</h2>
          <p>{translate("Review FinGlass records and choose which values to use in your projection.")}</p>
        </div>
      </header>
      <fieldset className="retirement-source-modes">
        <legend>{translate("Assumption source")}</legend>
        {[["manual", translate("Manual assumptions")], ["live", translate("Live financial data")]].map(([value, label]) => (
          <label key={value}>
            <input type="radio" name="retirement-data-mode" checked={mode === value}
              onChange={() => switchMode(value)} /> {label}
          </label>
        ))}
      </fieldset>
      {mode === "manual" ? (
        <button type="button" className="secondary" onClick={onEditManual}>{translate("Edit manual assumptions")}</button>
      ) : (
        <>
          <div className="retirement-live-actions">
            <button type="button" className="secondary" disabled={loading}
              onClick={() => { setLoading(true); setRefresh(value => value + 1); }}>
              {loading ? translate("Refreshing…") : translate("Refresh from FinGlass")}
            </button>
            <button type="button" className="secondary" onClick={onContributions}>{translate("Edit planned contributions")}</button>
          </div>
          {error && <p role="alert" className="error-banner">{error}</p>}
          {loading && <p role="status">{translate("Loading your FinGlass records…")}</p>}
          {source && (
            <>
              {suggestions.length === 0 && <p>{translate("No eligible values are available to review.")}</p>}
              {suggestions.length > 0 && (
                <div className="retirement-live-table table-scroll">
                  <table>
                    <caption>{translate("Values available to review")}</caption>
                    <thead>
                      <tr>
                        <th scope="col">{translate("Use")}</th>
                        <SortHeader sort={sort} column={0}>{translate("Assumption")}</SortHeader>
                        <SortHeader sort={sort} column={1}>{translate("In plan")}</SortHeader>
                        <SortHeader sort={sort} column={2}>{translate("FinGlass value")}</SortHeader>
                        <SortHeader sort={sort} column={3}>{translate("Source and date")}</SortHeader>
                      </tr>
                    </thead>
                    <tbody>
                      {sort.ordered(suggestions, [
                        row => liveFieldLabels[row.path], row => liveFieldValue(plan, row.path),
                        row => row.value, row => row.as_of,
                      ]).map(({ path, value, source: name, as_of, detail }) => {
                        const label = liveFieldLabels[path];
                        const included = selected.has(choice(path));
                        return (
                          <tr key={path}>
                            <td><input type="checkbox" aria-label={translate("Use {assumption}", { assumption: label })} checked={included} disabled={loading || Boolean(error)}
                              onChange={() => setSelected(current => {
                                const next = new Set(current);
                                if (included) next.delete(choice(path));
                                else next.add(choice(path));
                                return next;
                              })} /></td>
                            <th scope="row">{label}</th>
                            <td>{format(liveFieldValue(plan, path))}</td><td>{format(value)}</td>
                            <td>{translate(name)} · <time dateTime={as_of}>{formatDate(as_of)}</time>{detail && <small>{detail}</small>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              {(source.notes ?? []).map(note => <p key={note}>{translate(note)}</p>)}
              {suggestions.length > 0 && <button type="button" disabled={!chosen.length || loading || Boolean(error)}
                onClick={apply}>{translate("Apply selected values")}</button>}
              <HousingRecord housing={source.housing} onSaved={() => {
                setLoading(true);
                setRefresh(value => value + 1);
              }} />
            </>
          )}
          {hasReviewed && (
            <details className="retirement-detail">
              <summary>{translate("Applied sources")}</summary>
              <ul>
                {reviewed.map(([path, { source: name, as_of, value }]) => (
                    <li key={path}>{liveFieldLabels[path]} · {format(value)} · {translate(name)} · {formatDate(as_of)}
                      {liveFieldValue(plan, path) !== value && translate(" · edited in plan")}</li>
                  ))}
              </ul>
              <p>{translate("Switch to Manual assumptions to restore the values you entered before applying live data.")}</p>
            </details>
          )}
        </>
      )}
    </section>
  );
}
