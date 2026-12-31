import { translate } from "../i18n.js";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Download, FileSpreadsheet, RefreshCw, Sliders, TrendingUp } from "lucide-react";
import { ActionNotice } from "../components/ActionNotice";
import { useActionNotice } from "../utils/useActionNotice";
import { api } from "../api";
import { appendScenario, normalizeScenarios } from "../utils/retirementScenarios";
import { applyLiveValues, restoreManualValues } from "../utils/retirementLiveData";
import { RetirementSummary } from "../components/retirement/RetirementSummary";
import { RetirementBasics } from "../components/retirement/RetirementBasics";
import { RetirementLiveData } from "../components/retirement/RetirementLiveData";
import { RetirementStrategy } from "../components/retirement/RetirementStrategy";
import { ProjectionChart } from "../components/retirement/ProjectionChart";
import { RetirementScenarios } from "../components/retirement/RetirementScenarios";
import { RetirementOptimizer } from "../components/retirement/RetirementOptimizer";
import { RetirementScorecard } from "../components/retirement/RetirementDashboard";
import { RetirementMonteCarlo } from "../components/retirement/RetirementMonteCarlo";
import { RetirementAudit } from "../components/retirement/RetirementAudit";
import { RetirementInputs } from "../components/retirement/RetirementInputs";
import { RetirementAdvancedSettings } from "../components/retirement/RetirementAdvancedSettings";

export function RetirementView() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useActionNotice();
  const [activeTab, setActiveTab] = useState("dashboard");
  const [viewMode, setViewMode] = useState("overview");
  const [isExample, setIsExample] = useState(false);
  const [plan, setPlan] = useState(null);
  const [planDetails, setPlanDetails] = useState(null);
  const [simulation, setSimulation] = useState(null);
  const [library, setLibrary] = useState({ items: [{ id: 1, name: translate("Scenario {number}", { number: 1 }), changes: {} }], activeId: 1, selectedIds: [1] });
  const [today, setToday] = useState(true);
  const [selectedYear, setSelectedYear] = useState(null);
  const savedItems = useRef(library.items);
  const draft = useRef(null);
  const simulationRequest = useRef(null);
  const mounted = useRef(false);

  const setDraft = useCallback((next) => {
    if (simulationRequest.current) {
      simulationRequest.current.abort();
      simulationRequest.current = null;
      setSimulating(false);
    }
    draft.current = next;
    setPlan(next);
  }, []);

  const runSimulation = useCallback(async (planToSimulate) => {
    simulationRequest.current?.abort();
    const request = new AbortController();
    simulationRequest.current = request;
    setSimulating(true);
    setError("");
    try {
      const result = await api.retirement.simulate({
        plan_data: planToSimulate,
        include_comparison: true,
        include_monte_carlo: true,
      }, request.signal);
      if (!request.signal.aborted) {
        setSimulation({ plan: planToSimulate, result });
      }
    } catch (err) {
      if (!request.signal.aborted) {
        setError(err.message || translate("Simulation failed."));
      }
    } finally {
      if (!request.signal.aborted) {
        simulationRequest.current = null;
        setSimulating(false);
      }
    }
  }, []);

  useEffect(() => {
    const request = new AbortController();
    mounted.current = true;
    async function loadPlan() {
      try {
        const saved = await api.retirement.getPlan(request.signal);
        if (request.signal.aborted) return;
        setPlanDetails({ name: saved.name, spouseDefaults: saved.spouse_defaults });
        setIsExample(Boolean(saved.is_example));
        const { scenarios, ...base } = saved.plan_data;
        const items = normalizeScenarios(scenarios);
        if (items.length) {
          const activeId = items[0].id;
          savedItems.current = items;
          setLibrary({ items, activeId, selectedIds: [activeId] });
        }
        setDraft(base);
        runSimulation(base);
      } catch (err) {
        if (!request.signal.aborted) setError(err.message || translate("Failed to load retirement plan."));
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }
    loadPlan();
    return () => {
      request.abort();
      mounted.current = false;
      simulationRequest.current?.abort();
    };
  }, [runSimulation, setDraft]);

  const handleSavePlan = async () => {
    const submitted = draft.current;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.retirement.savePlan({
        name: planDetails.name, plan_data: { ...submitted, scenarios: library.items },
      });
      if (!mounted.current) return;
      setIsExample(Boolean(saved.is_example));
      savedItems.current = library.items;
      if (draft.current === submitted) {
        const { scenarios, ...base } = saved.plan_data;
        setDraft(base);
        setNotice(translate("Retirement plan saved."));
        await runSimulation(base);
      } else {
        setNotice(translate("Plan saved. Newer edits are still unsaved."), "warning");
      }
    } catch (err) {
      if (mounted.current) setError(err.message || translate("Failed to save plan."));
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      await api.retirement.exportCsv(simulation.plan);
    } catch (err) {
      setError(err.message || translate("Failed to export CSV."));
    }
  };

  const updateAndSimulate = (updater) => {
    const next = updater(draft.current);
    setDraft(next);
    runSimulation(next);
  };

  const changeMaritalStatus = (status) => {
    const current = draft.current;
    const next = {
      ...current,
      household: {
        ...current.household,
        marital_status: status,
        spouse: status === "COUPLE"
          ? current.household.spouse ?? planDetails.spouseDefaults
          : current.household.spouse,
      },
    };
    setDraft(next);
  };

  if (loading) {
    return <div className="loading">{translate("Initializing Quebec Retirement Planning Engine...")}</div>;
  }
  if (!plan) {
    return <div className="error-banner">{error}</div>;
  }

  const result = simulation?.result;
  const calculatedPlan = simulation?.plan ?? plan;
  const changeView = (next, tab) => {
    if (next === "scenarios" && simulation?.plan !== plan && !simulating) runSimulation(plan);
    if (tab) setActiveTab(tab);
    setViewMode(next);
  };
  const tabs = [
    ["overview", translate("Overview")], ["setup", translate("Build my plan")], ["sources", translate("Data sources")], ["scenarios", translate("Scenarios")], ["optimizer", translate("Optimizer")],
    ["strategy", translate("RRSP meltdown")], ["advanced", translate("Details & analysis")],
  ];
  return (
    <div className="retirement-page">
      <header className="retirement-page-header">
        <div>
          <h1>{translate("Retirement planner")}</h1>
          <p>{isExample ? translate("Example plan") : planDetails.name === "My Quebec Retirement Plan" ? translate("My Quebec Retirement Plan") : planDetails.name}</p>
        </div>
        <div className="retirement-page-actions">
          {library.items !== savedItems.current && <small>{translate("Unsaved scenarios")}</small>}
          <button type="button" className="secondary" onClick={() => runSimulation(draft.current)} disabled={simulating}>
            <RefreshCw size={14} className={simulating ? "spin" : ""} aria-hidden="true" />
            {simulating ? translate("Calculating…") : translate("Recalculate")}
          </button>
          <button type="button" className="secondary" onClick={handleExportCsv} disabled={!simulation} title={translate("Export the last calculated plan")}>
            <Download size={14} aria-hidden="true" /> {viewMode === "scenarios" ? translate("Export base CSV") : translate("Export CSV")}
          </button>
          <button type="button" onClick={handleSavePlan} disabled={saving}>{saving ? translate("Saving…") : translate("Save Plan")}</button>
        </div>
      </header>
      <nav className="retirement-nav" aria-label={translate("Retirement planner")}>
        {tabs.map(([key, label]) => (
          <button type="button" key={key} aria-current={viewMode === key ? "page" : undefined}
            onClick={() => changeView(key)}>{label}</button>
        ))}
      </nav>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      {simulation && simulation.plan !== plan && (
        <p className="notice" role="status">{translate("Results and CSV exports use the last calculation. Recalculate to include your latest edits.")}</p>
      )}
      <ActionNotice notice={notice} onDismiss={() => setNotice("")} />

      {viewMode === "overview" && (
        <RetirementSummary
          simulating={simulating}
          plan={calculatedPlan}
          result={result}
          isExample={isExample}
          onSetup={() => changeView("setup")}
          onStrategy={() => changeView("strategy")}
          onAnalysis={() => changeView("advanced", "audit")}
        />
      )}

      {viewMode === "scenarios" && (simulation?.plan === plan ? (
        <RetirementScenarios baseline={simulation} library={library} saving={saving} today={today} onTodayChange={setToday}
          selectedYear={selectedYear} onSelectedYearChange={setSelectedYear}
          onChange={setLibrary}
          onApply={next => {
            setDraft(next);
            runSimulation(next);
            setNotice(translate("Scenario applied to the base plan. Save Plan to keep the new base."), "info");
            changeView("overview");
          }}
        />
      ) : <p role="status">{simulating ? translate("Calculating base plan…") : translate("Recalculate your base plan to compare scenarios.")}</p>)}

      {viewMode === "optimizer" && (
        <RetirementOptimizer plan={plan} onInspect={(changes, name) => {
          setLibrary((current) => appendScenario(current, changes, name));
          changeView("scenarios");
        }} />
      )}

      {viewMode === "setup" && (
        <RetirementBasics
          plan={plan}
          onChange={setDraft}
          onMaritalStatusChange={changeMaritalStatus}
          onComplete={() => { changeView("overview"); runSimulation(draft.current); }}
          onAdvanced={() => changeView("advanced", "inputs")}
          onSources={() => changeView("sources")}
        />
      )}

      {viewMode === "sources" && (
        <RetirementLiveData
          plan={plan}
          onApply={(values) => {
            updateAndSimulate(current => applyLiveValues(current, values));
            setNotice(translate("Selected FinGlass values applied. Save Plan to keep them."), "info");
          }}
          onManual={() => {
            updateAndSimulate(restoreManualValues);
            setNotice(translate("Manual assumptions restored. Save Plan to keep them."), "info");
          }}
          onEditManual={() => changeView("setup")}
          onContributions={() => changeView("advanced", "inputs")}
        />
      )}

      {viewMode === "strategy" && (
        <RetirementStrategy
          plan={plan}
          comparison={simulation?.plan === plan ? result?.comparison : null}
          simulating={simulating}
          onCalculate={() => runSimulation(draft.current)}
          onTargetChange={(target) => updateAndSimulate((current) => ({
            ...current, strategy: { ...current.strategy, target_taxable_ceiling_type: target },
          }))}
          onApply={(mode) => updateAndSimulate((current) => ({
            ...current, strategy: { ...current.strategy, mode, withdrawal_priority: mode === "RRSP_MELTDOWN" ? "CLAWBACK_SHIELD" : "STANDARD" },
          }))}
        />
      )}

      {viewMode === "advanced" && (
        <>
          {/* Tabs */}
          <div className="tabs retirement-analysis-tabs">
            <button
              type="button"
              className={`tab-btn ${activeTab === "dashboard" ? "active" : ""}`}
              aria-pressed={activeTab === "dashboard"}
              onClick={() => setActiveTab("dashboard")}
            >
              <Activity size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              {translate("Income & taxes")}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "monte_carlo" ? "active" : ""}`}
              aria-pressed={activeTab === "monte_carlo"}
              onClick={() => setActiveTab("monte_carlo")}
            >
              <TrendingUp size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              {translate("Market scenarios")}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "audit" ? "active" : ""}`}
              aria-pressed={activeTab === "audit"}
              onClick={() => setActiveTab("audit")}
            >
              <FileSpreadsheet size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              {translate("Year-by-Year Audit")}
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "inputs" ? "active" : ""}`}
              aria-pressed={activeTab === "inputs"}
              onClick={() => setActiveTab("inputs")}
            >
              <Sliders size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              {translate("Detailed assumptions")}
            </button>
          </div>

          {activeTab === "dashboard" && (
            <>
              {simulation ? <section className="panel">
                <ProjectionChart simulation={simulation} today={today} onTodayChange={setToday}
                  selectedYear={selectedYear} onSelectedYearChange={setSelectedYear} />
              </section> : <p role="status">{simulating ? translate("Calculating base plan…") : translate("Recalculate to see your projection.")}</p>}
              <RetirementScorecard result={result} />
            </>
          )}
          {activeTab === "monte_carlo" && (
            <RetirementMonteCarlo
              simulation={simulation}
              selectedYear={selectedYear}
              onSelectedYearChange={setSelectedYear}
              cashReserveYears={calculatedPlan.strategy.cash_wedge_years}
              today={today}
              onTodayChange={setToday}
            />
          )}
          {activeTab === "audit" && (
            <RetirementAudit auditTable={result?.audit_table ?? []} selectedYear={selectedYear} />
          )}
          {activeTab === "inputs" && (
            <div className="stack">
              <RetirementInputs
                plan={plan}
                onChange={setDraft}
                onMaritalStatusChange={changeMaritalStatus}
                onRecalculate={() => runSimulation(plan)}
                onSave={handleSavePlan}
                simulating={simulating}
                saving={saving}
              />
              <RetirementAdvancedSettings plan={plan} onChange={setDraft} />
            </div>
          )}
        </>
      )}
    </div>
  );
}
