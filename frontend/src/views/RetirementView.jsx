import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Download, FileSpreadsheet, RefreshCw, Sliders, TrendingUp } from "lucide-react";
import { api } from "../api";
import { RetirementSummary } from "../components/retirement/RetirementSummary";
import { RetirementBasics } from "../components/retirement/RetirementBasics";
import { RetirementStrategy } from "../components/retirement/RetirementStrategy";
import { RetirementCashFlow, RetirementScorecard } from "../components/retirement/RetirementDashboard";
import { RetirementMonteCarlo } from "../components/retirement/RetirementMonteCarlo";
import { RetirementAudit } from "../components/retirement/RetirementAudit";
import { RetirementInputs } from "../components/retirement/RetirementInputs";
import { RetirementAdvancedSettings } from "../components/retirement/RetirementAdvancedSettings";

export function RetirementView() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState("dashboard");
  const [viewMode, setViewMode] = useState("overview");
  const [isExample, setIsExample] = useState(false);
  const [plan, setPlan] = useState(null);
  const [planDetails, setPlanDetails] = useState(null);
  const [simulation, setSimulation] = useState(null);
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
        setError(err.message || "Simulation failed.");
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
        setDraft(saved.plan_data);
        runSimulation(saved.plan_data);
      } catch (err) {
        if (!request.signal.aborted) setError(err.message || "Failed to load retirement plan.");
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
      const saved = await api.retirement.savePlan({ name: planDetails.name, plan_data: submitted });
      if (!mounted.current) return;
      setIsExample(Boolean(saved.is_example));
      if (draft.current === submitted) {
        setDraft(saved.plan_data);
        setNotice("Retirement plan parameters saved successfully.");
        await runSimulation(saved.plan_data);
      } else {
        setNotice("Plan saved. Newer edits are still unsaved.");
      }
    } catch (err) {
      if (mounted.current) setError(err.message || "Failed to save plan.");
    } finally {
      if (mounted.current) setSaving(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      await api.retirement.exportCsv(simulation.plan);
    } catch (err) {
      setError(err.message || "Failed to export CSV.");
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
    return <div className="loading">Initializing Quebec Retirement Planning Engine...</div>;
  }
  if (!plan) {
    return <div className="error-banner">{error}</div>;
  }

  const result = simulation?.result;
  const calculatedPlan = simulation?.plan ?? plan;
  const changeView = (next, tab) => {
    if (tab) setActiveTab(tab);
    setViewMode(next);
  };
  const tabs = [
    ["overview", "Overview"], ["setup", "Build my plan"],
    ["strategy", "RRSP meltdown"], ["advanced", "Details & analysis"],
  ];
  return (
    <div className="retirement-page">
      <header className="retirement-page-header">
        <div>
          <h1>Retirement planner</h1>
          <p>{isExample ? "Example plan" : planDetails.name}</p>
        </div>
        <div className="retirement-page-actions">
          <button type="button" className="secondary" onClick={() => runSimulation(draft.current)} disabled={simulating}>
            <RefreshCw size={14} className={simulating ? "spin" : ""} aria-hidden="true" />
            {simulating ? "Calculating…" : "Recalculate"}
          </button>
          <button type="button" className="secondary" onClick={handleExportCsv} disabled={!simulation} title="Export the last calculated plan">
            <Download size={14} aria-hidden="true" /> Export CSV
          </button>
          <button type="button" onClick={handleSavePlan} disabled={saving}>{saving ? "Saving…" : "Save Plan"}</button>
        </div>
      </header>
      <nav className="retirement-nav" aria-label="Retirement planner">
        {tabs.map(([key, label]) => (
          <button type="button" key={key} aria-current={viewMode === key ? "page" : undefined}
            onClick={() => changeView(key)}>{label}</button>
        ))}
      </nav>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      {simulation && simulation.plan !== plan && (
        <p className="notice" role="status">Results and CSV exports use the last calculation. Recalculate to include your latest edits.</p>
      )}
      {notice && (
        <div className="success-banner" style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between" }}>
          <span>{notice}</span>
          <button type="button" className="link" onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}

      {viewMode === "overview" && (
        <RetirementSummary
          plan={calculatedPlan}
          result={result}
          isExample={isExample}
          onSetup={() => changeView("setup")}
          onStrategy={() => changeView("strategy")}
          onAnalysis={() => changeView("advanced", "audit")}
        />
      )}

      {viewMode === "setup" && (
        <RetirementBasics
          plan={plan}
          onChange={setDraft}
          onMaritalStatusChange={changeMaritalStatus}
          onComplete={() => { changeView("overview"); runSimulation(draft.current); }}
          onAdvanced={() => changeView("advanced", "inputs")}
        />
      )}

      {viewMode === "strategy" && (
        <RetirementStrategy
          plan={plan}
          comparison={result?.comparison}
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
          <div className="tabs" style={{ marginTop: "1.25rem", marginBottom: "1.5rem" }}>
            <button
              type="button"
              className={`tab-btn ${activeTab === "dashboard" ? "active" : ""}`}
              onClick={() => setActiveTab("dashboard")}
            >
              <Activity size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              Income & taxes
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "monte_carlo" ? "active" : ""}`}
              onClick={() => setActiveTab("monte_carlo")}
            >
              <TrendingUp size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              Market scenarios
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "audit" ? "active" : ""}`}
              onClick={() => setActiveTab("audit")}
            >
              <FileSpreadsheet size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              Year-by-Year Audit
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "inputs" ? "active" : ""}`}
              onClick={() => setActiveTab("inputs")}
            >
              <Sliders size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              Detailed assumptions
            </button>
          </div>

          {activeTab === "dashboard" && (
            <>
              <RetirementScorecard plan={calculatedPlan} result={result} />
              <RetirementCashFlow plan={calculatedPlan} cashFlows={result?.cash_flow_series} />
            </>
          )}
          {activeTab === "monte_carlo" && <RetirementMonteCarlo plan={calculatedPlan} monteCarlo={result?.monte_carlo} />}
          {activeTab === "audit" && (
            <RetirementAudit auditTable={result?.audit_table ?? []} onExport={handleExportCsv} canExport={!!simulation} />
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
