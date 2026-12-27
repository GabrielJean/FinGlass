import React, { useCallback, useEffect, useRef, useState } from "react";
import { Activity, Download, FileSpreadsheet, RefreshCw, Sliders, Sparkles, TrendingUp } from "lucide-react";
import { api } from "../api";
import { RetirementSummary } from "../components/retirement/RetirementSummary";
import { RetirementCashFlow, RetirementScorecard } from "../components/retirement/RetirementDashboard";
import { RetirementMonteCarlo } from "../components/retirement/RetirementMonteCarlo";
import { RetirementAudit } from "../components/retirement/RetirementAudit";
import { RetirementInputs } from "../components/retirement/RetirementInputs";

export function RetirementView() {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [activeTab, setActiveTab] = useState("dashboard");
  const [viewMode, setViewMode] = useState("simple");
  const [plan, setPlan] = useState(null);
  const [planDetails, setPlanDetails] = useState(null);
  const [simulation, setSimulation] = useState(null);
  const simulationRequest = useRef(0);
  const mounted = useRef(false);

  const runSimulation = useCallback(async (planToSimulate) => {
    const request = ++simulationRequest.current;
    setSimulating(true);
    setError("");
    try {
      const result = await api.retirement.simulate({
        plan_data: planToSimulate,
        include_comparison: true,
        include_monte_carlo: true,
      });
      if (request === simulationRequest.current) {
        setSimulation({ plan: planToSimulate, result });
      }
    } catch (err) {
      if (request === simulationRequest.current) {
        setError(err.message || "Simulation failed.");
      }
    } finally {
      if (request === simulationRequest.current) setSimulating(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    mounted.current = true;
    async function loadPlan() {
      try {
        const saved = await api.retirement.getPlan();
        if (!active) return;
        setPlanDetails({ name: saved.name, spouseDefaults: saved.spouse_defaults });
        setPlan(saved.plan_data);
        await runSimulation(saved.plan_data);
      } catch (err) {
        if (active) setError(err.message || "Failed to load retirement plan.");
      } finally {
        if (active) setLoading(false);
      }
    }
    loadPlan();
    return () => {
      active = false;
      mounted.current = false;
      simulationRequest.current += 1;
    };
  }, [runSimulation]);

  const handleSavePlan = async () => {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.retirement.savePlan({ name: planDetails.name, plan_data: plan });
      if (!mounted.current) return;
      setPlan((draft) => draft === plan ? saved.plan_data : draft);
      setNotice("Retirement plan parameters saved successfully.");
      await runSimulation(saved.plan_data);
    } catch (err) {
      setError(err.message || "Failed to save plan.");
    } finally {
      setSaving(false);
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
    const next = updater(plan);
    setPlan(next);
    runSimulation(next);
  };

  const changeMaritalStatus = (status, calculate = false) => {
    const next = {
      ...plan,
      household: {
        ...plan.household,
        marital_status: status,
        spouse: status === "COUPLE"
          ? plan.household.spouse ?? planDetails.spouseDefaults
          : plan.household.spouse,
      },
    };
    setPlan(next);
    if (calculate) runSimulation(next);
  };

  if (loading) {
    return <div className="loading">Initializing Quebec Retirement Planning Engine...</div>;
  }
  if (!plan) {
    return <div className="error-banner">{error}</div>;
  }

  const result = simulation?.result;
  const calculatedPlan = simulation?.plan ?? plan;
  return (
    <div>
      {/* Top Bar */}
      <div className="top-bar">
        <div>
          <p className="eyebrow">
            {viewMode === "simple"
              ? "QUEBEC RETIREMENT PLANNER · MADE SIMPLE"
              : "QUEBEC STATUTORY RETIREMENT ENGINE · 2026"}
          </p>
          <h1>{viewMode === "simple" ? "My Retirement Plan" : "Retirement & Estate Optimizer"}</h1>
          <p>
            {viewMode === "simple"
              ? "Clear answers on your pensions, savings, and monthly spendable income."
              : "Comprehensive QPP, OAS, CRA/RQ Dual Tax, RRSP Meltdown, and Estate Simulation."}
          </p>
        </div>

        <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap", alignItems: "center" }}>
          <button
            type="button"
            className="secondary"
            onClick={() => runSimulation(plan)}
            disabled={simulating}
          >
            <RefreshCw size={14} className={simulating ? "spin" : ""} />
            {simulating ? "Calculating..." : "Recalculate"}
          </button>
          <button type="button" className="secondary" onClick={handleExportCsv} disabled={!simulation} title="Export the last calculated plan">
            <Download size={14} /> Export CSV
          </button>
          <button type="button" onClick={handleSavePlan} disabled={saving}>
            Save Plan
          </button>
        </div>
      </div>

      {/* View Mode Switcher */}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "1rem", marginTop: "1rem", marginBottom: "1rem" }}>
        <div className="view-mode-selector">
          <button
            type="button"
            className={`view-mode-btn ${viewMode === "simple" ? "active" : ""}`}
            onClick={() => setViewMode("simple")}
          >
            <Sparkles size={16} /> Simple Summary (Recommended)
          </button>
          <button
            type="button"
            className={`view-mode-btn ${viewMode === "advanced" ? "active" : ""}`}
            onClick={() => setViewMode("advanced")}
          >
            <Activity size={16} /> Advanced Financial View
          </button>
        </div>

        {viewMode === "simple" && (
          <span style={{ fontSize: "0.88rem", color: "var(--text-muted)" }}>
            ✨ Designed for retirees & seniors · Fast, clear, and easy
          </span>
        )}
      </div>

      {error && <div className="error-banner" style={{ marginBottom: "1rem" }}>{error}</div>}
      {notice && (
        <div className="success-banner" style={{ marginBottom: "1rem", display: "flex", justifyContent: "space-between" }}>
          <span>{notice}</span>
          <button type="button" className="link" onClick={() => setNotice("")}>Dismiss</button>
        </div>
      )}

      {viewMode === "simple" && (
        <RetirementSummary
          plan={plan}
          result={result}
          updateAndSimulate={updateAndSimulate}
          onMaritalStatusChange={(status) => changeMaritalStatus(status, true)}
          onShowAdvanced={() => setViewMode("advanced")}
          onSave={handleSavePlan}
          saving={saving}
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
              Scorecard & Inflows
            </button>
            <button
              type="button"
              className={`tab-btn ${activeTab === "monte_carlo" ? "active" : ""}`}
              onClick={() => setActiveTab("monte_carlo")}
            >
              <TrendingUp size={15} style={{ marginRight: 6, display: "inline-block", verticalAlign: "middle" }} />
              Monte Carlo & Sequence Stress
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
              Household & Assumptions
            </button>
          </div>

          <RetirementScorecard plan={calculatedPlan} result={result} />
          {activeTab === "dashboard" && <RetirementCashFlow plan={calculatedPlan} cashFlows={result?.cash_flow_series} />}
          {activeTab === "monte_carlo" && <RetirementMonteCarlo plan={calculatedPlan} monteCarlo={result?.monte_carlo} />}
          {activeTab === "audit" && (
            <RetirementAudit auditTable={result?.audit_table ?? []} onExport={handleExportCsv} canExport={!!simulation} />
          )}
          {activeTab === "inputs" && (
            <RetirementInputs
              plan={plan}
              onChange={setPlan}
              onMaritalStatusChange={changeMaritalStatus}
              onRecalculate={() => runSimulation(plan)}
              onSave={handleSavePlan}
              simulating={simulating}
              saving={saving}
            />
          )}
        </>
      )}
    </div>
  );
}
