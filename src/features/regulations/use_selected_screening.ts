"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Country } from "@/lib/workspace_navigation";
import type { SharedProduct } from "@/features/products/share";
import { read_product, type ReviewProduct, type ReviewReferences } from "./screening";
import { screening_requests } from "./screening_requests";
import type { SgHsLookup } from "./sg_hs_lookup";
import { sg_hs_view } from "./sg_hs_view";

export type ProductDetailState = { status: "loading" } | { status: "failed" } | { status: "ready"; product: ReviewProduct };

async function get_detail(code: string, signal: AbortSignal) {
  const url = `/api/products/${encodeURIComponent(code)}?for=${encodeURIComponent("규제")}&external=1`;
  const response = await fetch(url, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("product_detail_failed");
  const product: SharedProduct = await response.json();
  if (product.code !== code) throw new Error("product_code_mismatch");
  return read_product(product);
}

async function get_hs(hs6: string, signal: AbortSignal): Promise<SgHsLookup> {
  const response = await fetch(`/api/regulations/sg_hs_candidates?hs6=${hs6}`, { signal, cache: "no-store" });
  if (!response.ok) throw new Error("sg_hs_request_failed");
  return response.json();
}

// 화면이 지금 쓰는 키만 요청을 유지한다. 빠진 키는 취소하고 늦게 도착한 응답은 버린다(screening_requests).
export function useRequests<T>(keys: readonly string[], load: (key: string, signal: AbortSignal) => Promise<T>) {
  const [requests] = useState(() => screening_requests(load));
  const results = useSyncExternalStore(requests.subscribe, requests.snapshot, requests.snapshot);
  useEffect(() => { requests.select(keys); }, [requests, keys]);
  useEffect(() => () => requests.select([]), [requests]);
  return { results, reload: requests.reload };
}

export function useSelectedScreening(products: readonly { code: string }[], country?: Country, references?: ReviewReferences) {
  const details = useRequests(products.map((product) => product.code), get_detail);
  const reviewed = useMemo(() => {
    const entries = new Map<string, ReviewProduct>();
    for (const [code, detail] of details.results) {
      if (detail.status === "ready") entries.set(code, references ? { ...detail.value, ...references } : detail.value);
    }
    return entries;
  }, [details.results, references]);
  const hs_codes: string[] = [];
  if (country?.code === "sg") {
    for (const { code } of products) {
      const detail = details.results.get(code);
      if (detail?.status === "ready" && detail.value.hs6) hs_codes.push(detail.value.hs6);
    }
  }
  const candidates = useRequests(hs_codes, get_hs);

  function detail_for(code: string): ProductDetailState {
    const product = reviewed.get(code);
    if (product) return { status: "ready", product };
    return { status: details.results.get(code)?.status === "failed" ? "failed" : "loading" };
  }

  function sg_view_for(hs6: string | null) {
    const result = hs6 ? candidates.results.get(hs6) : undefined;
    if (result?.status === "ready") return sg_hs_view(hs6, result.value);
    return sg_hs_view(hs6, result?.status === "failed" ? "request_failed" : "loading");
  }

  return { detail_for, sg_view_for, reload_detail: details.reload, retry_hs: candidates.reload };
}
