import { translate } from "../i18n.js";
import React, { useEffect, useEffectEvent, useRef } from "react";

export function TransactionPagination({ loading, error, onLoadMore, onRetry }) {
  const sentinel = useRef(null);
  const loadMore = useEffectEvent(onLoadMore);

  useEffect(() => {
    if (loading || error || typeof IntersectionObserver === "undefined") return;

    let active = true;
    const observer = new IntersectionObserver((entries) => {
      if (!active || !entries.some((entry) => entry.isIntersecting)) return;
      active = false;
      observer.disconnect();
      loadMore();
    }, { rootMargin: "0px 0px 320px 0px" });
    observer.observe(sentinel.current);

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [loading, error]);

  return (
    <div className="transaction-pagination" ref={sentinel}>
      <div role="status">{loading && translate("Loading more transactions…")}</div>
      {error && (
        <>
          <p role="alert">{error.message}</p>
          <button type="button" className="secondary" onClick={onRetry}>{translate("Retry loading transactions")}</button>
        </>
      )}
    </div>
  );
}
