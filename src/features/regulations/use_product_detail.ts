"use client";

import { useEffect, useState } from "react";
import type { SharedProduct } from "@/features/products/share";

type DetailState =
  | { code: string; attempt: number; status: "failed" }
  | { code: string; attempt: number; status: "ready"; product: SharedProduct };

// 선택한 제품의 규제용 정보를 제품 관리 API에서 읽는다. 다른 제품이나 이전 시도의 결과는 돌려주지 않는다.
export function useProductDetail(product_code: string) {
  const [attempt, set_attempt] = useState(0);
  const [detail, set_detail] = useState<DetailState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const url = `/api/products/${encodeURIComponent(product_code)}?for=${encodeURIComponent("규제")}&external=1`;
    fetch(url, { signal: controller.signal, cache: "no-store" })
      .then((response) => {
        if (!response.ok) throw new Error("product_detail_failed");
        return response.json() as Promise<SharedProduct>;
      })
      .then((product) => set_detail({ code: product_code, attempt, status: "ready", product }))
      .catch(() => {
        if (!controller.signal.aborted) set_detail({ code: product_code, attempt, status: "failed" });
      });
    return () => controller.abort();
  }, [product_code, attempt]);

  const current = detail?.code === product_code && detail.attempt === attempt ? detail : null;
  return { detail: current, retry: () => set_attempt((value) => value + 1) };
}
