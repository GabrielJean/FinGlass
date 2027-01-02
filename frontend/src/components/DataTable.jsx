import React, { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { translate } from "../i18n.js";

const batchSize = 50;

function useLoadMore(getTarget, enabled, onLoadMore) {
  const loadMore = useEffectEvent(onLoadMore);

  // Sorting or expanding details can replace the last row without changing the count.
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === "undefined") return;
    let active = true;
    const observer = new IntersectionObserver(entries => {
      if (!active || !entries.some(entry => entry.isIntersecting)) return;
      active = false;
      observer.disconnect();
      loadMore();
    }, { rootMargin: "0px 0px 320px 0px" });
    observer.observe(getTarget());

    return () => {
      active = false;
      observer.disconnect();
    };
  });
}

// Horizontal overflow creates a separate sticky scroll container. Only wide
// tables need a manual vertical offset. Keep the original, sortable header.
function useStickyHeader() {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const table = ref.current;
    const frame = table.parentElement;
    const head = table.tHead;
    if (!head || typeof ResizeObserver === "undefined") return;

    function positionHeader() {
      const { top, height } = table.getBoundingClientRect();
      const offset = Math.max(0, Math.min(-top, height - head.offsetHeight));
      head.style.translate = offset ? `0 ${offset}px` : "";
    }

    function measure() {
      const wide = table.offsetWidth > frame.clientWidth;
      frame.toggleAttribute("data-wide", wide);
      if (wide && getComputedStyle(head).position === "sticky") {
        window.addEventListener("scroll", positionHeader, true);
        positionHeader();
      } else {
        window.removeEventListener("scroll", positionHeader, true);
        head.style.translate = "";
      }
    }

    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(table);
    measure();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", positionHeader, true);
    };
  }, []);
  return ref;
}

export function DataTable({ className = "", controls, tableLabel, children, pagination, ...props }) {
  const table = useStickyHeader();
  return (
    <>
      <div className={`table-wrap ${className}`.trim()} {...props}>
        {controls}
        <table ref={table} aria-label={tableLabel}>{children}</table>
      </div>
      {pagination && <TablePagination {...pagination} />}
    </>
  );
}

// Sort and filter before slicing so every row participates, including unseen rows.
export function TableBody({ rows, children }) {
  const [limit, setLimit] = useState(batchSize);
  const visible = typeof IntersectionObserver === "undefined" ? rows : rows.slice(0, limit);
  const body = useRef(null);
  useLoadMore(() => body.current.lastElementChild, visible.length < rows.length, () => setLimit(count => count + batchSize));
  return <tbody ref={body}>{visible.map(children)}</tbody>;
}

function TablePagination({ loading, error, onLoadMore, onRetry }) {
  const sentinel = useRef(null);
  useLoadMore(() => sentinel.current, !loading && !error, onLoadMore);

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
