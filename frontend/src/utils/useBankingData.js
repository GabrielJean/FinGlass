import { useTableSort } from "../components/TableSort";
import { useCallback, useEffect, useState } from "react";

const PAGE_SIZE = 100;

function transactionRows(data) {
  return Array.isArray(data) ? data : (data?.transactions || data?.rows || []);
}

function appendTransactions(previous, page) {
  const loadedIds = new Set(previous.map((row) => row.id));
  return [...previous, ...page.filter((row) => !loadedIds.has(row.id))];
}

function useBankingRequest(load, scope, params, revision, cursor = null) {
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    const request = { scope, params, revision, cursor };

    load(params, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        if (!cursor) {
          setResult({ ...request, data });
          return;
        }
        const page = transactionRows(data);
        setResult((previous) => {
          if (previous?.scope !== scope || previous.revision !== revision) return previous;
          return {
            ...request,
            data: appendTransactions(transactionRows(previous.data), page),
            nextPageFrom: page.at(-1),
            exhausted: page.length < PAGE_SIZE,
          };
        });
      },
      (error) => {
        if (!controller.signal.aborted) {
          setResult((previous) => ({
            ...request,
            data: previous?.scope === scope && (cursor || previous.params === params) ? previous.data : undefined,
            nextPageFrom: previous?.scope === scope ? previous.nextPageFrom : undefined,
            error,
          }));
        }
      },
    );

    return () => controller.abort();
  }, [load, scope, params, revision, cursor]);

  const matching = result?.scope === scope ? result : null;
  const settled = matching?.params === params && matching.revision === revision && matching.cursor === cursor;
  return {
    data: matching?.data,
    error: settled ? matching.error : null,
    pending: !settled,
    nextPageFrom: matching?.nextPageFrom,
    exhausted: settled && matching.exhausted,
  };
}

export function useBankingData(bank, getAccounts, filters) {
  const [dataRevision, setDataRevision] = useState(0);
  const [metadataRevision, setMetadataRevision] = useState(0);
  const sort = useTableSort(0);
  const params = new URLSearchParams(filters);
  const column = ["date", "description", "category", "account", "amount"][sort.index];
  params.set("sort", (sort.descending ? "-" : "") + column);
  const scope = params.toString();
  const [pagination, setPagination] = useState({ scope, cursor: null, firstPageLimit: PAGE_SIZE });
  if (pagination.scope !== scope) {
    setPagination({ scope, cursor: null, firstPageLimit: PAGE_SIZE });
  }
  const { cursor } = pagination;
  params.set("limit", String(cursor ? PAGE_SIZE : pagination.firstPageLimit));
  if (cursor) {
    params.set("before_date", cursor.transaction_date);
    params.set("before_id", String(cursor.id));
  }

  const loadMetadata = useCallback(
    (_, signal) => Promise.all([getAccounts(signal), bank.getCategories(signal)]),
    [bank, getAccounts],
  );
  const metadata = useBankingRequest(loadMetadata, "", "", metadataRevision);
  const dashboard = useBankingRequest(bank.getDashboard, filters, filters, dataRevision);
  const transactions = useBankingRequest(bank.getTransactions, filters, params.toString(), dataRevision, cursor);
  const [accounts, categories] = metadata.data || [];
  const rows = transactionRows(transactions.data);
  const refreshData = () => {
    setPagination({ scope, cursor: null, firstPageLimit: Math.max(PAGE_SIZE, rows.length) });
    setDataRevision((previous) => previous + 1);
  };
  const loadMore = () => {
    if (transactions.pending || transactions.exhausted || !rows.length) return;
    const { id, transaction_date } = transactions.nextPageFrom || rows.at(-1);
    setPagination({ ...pagination, cursor: { id, transaction_date } });
  };

  return {
    accounts: Array.isArray(accounts) ? accounts : (accounts?.accounts || accounts?.cards || []),
    categories: Array.isArray(categories) ? categories : (categories?.categories || []),
    dashboard: dashboard.data,
    transactions: rows,
    sort,
    loading: (dashboard.pending && !dashboard.data) || (transactions.pending && !transactions.data),
    loadingMore: transactions.pending && Boolean(transactions.data),
    hasMore: !transactions.exhausted && (Boolean(cursor) || rows.length >= pagination.firstPageLimit),
    readError: dashboard.error || (!rows.length && transactions.error) || metadata.error,
    transactionError: transactions.error,
    refreshData,
    refreshMetadata: () => setMetadataRevision((previous) => previous + 1),
    loadMore,
    retryTransactions: cursor ? loadMore : refreshData,
  };
}
