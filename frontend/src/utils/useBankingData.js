import { useCallback, useEffect, useState } from "react";

const PAGE_SIZE = 100;

function useBankingRequest(load, scope, params, revision) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const request = { scope, params, revision };

    load(params, controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setResult({ ...request, data });
      },
      (error) => {
        if (!controller.signal.aborted) {
          setResult((previous) => ({
            ...request,
            data: previous?.scope === scope ? previous.data : undefined,
            error,
          }));
        }
      },
    );

    return () => controller.abort();
  }, [load, scope, params, revision]);

  const matching = result?.scope === scope ? result : null;
  const settled = matching?.params === params && matching.revision === revision;
  return { data: matching?.data, error: settled ? matching.error : null, pending: !settled };
}

export function useBankingData(bank, getAccounts, filters) {
  const [dataRevision, setDataRevision] = useState(0);
  const [metadataRevision, setMetadataRevision] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const params = new URLSearchParams(filters);
  params.set("limit", String(limit));

  const loadMetadata = useCallback(
    (_, signal) => Promise.all([getAccounts(signal), bank.getCategories(signal)]),
    [bank, getAccounts],
  );
  const metadata = useBankingRequest(loadMetadata, "", "", metadataRevision);
  const dashboard = useBankingRequest(bank.getDashboard, filters, filters, dataRevision);
  const transactions = useBankingRequest(bank.getTransactions, filters, params.toString(), dataRevision);
  const [accounts, categories] = metadata.data || [];
  const rows = transactions.data;

  return {
    accounts: Array.isArray(accounts) ? accounts : (accounts?.accounts || accounts?.cards || []),
    categories: Array.isArray(categories) ? categories : (categories?.categories || []),
    dashboard: dashboard.data,
    transactions: Array.isArray(rows) ? rows : (rows?.transactions || rows?.rows || []),
    loading: (dashboard.pending && !dashboard.data) || (transactions.pending && !rows),
    loadingMore: !dashboard.pending && transactions.pending && Boolean(rows) && limit > PAGE_SIZE,
    readError: dashboard.error || transactions.error || metadata.error,
    refreshData: () => setDataRevision((previous) => previous + 1),
    refreshMetadata: () => setMetadataRevision((previous) => previous + 1),
    loadMore: () => setLimit((previous) => previous + PAGE_SIZE),
  };
}
