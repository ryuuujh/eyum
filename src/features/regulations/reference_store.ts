import "server-only";
import { createClient } from "@supabase/supabase-js";

export function regulation_reference_configured() {
  return process.env.NODE_ENV === "production" || Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.PRODUCT_WRITE_SERVICE_KEY);
}

// 공개 키에는 자료 원본을 열지 않는다. 이 함수의 반환값은 각 규제 경로가 용도에 맞게 검증한 뒤 사용한다.
export async function get_regulation_reference(country: "sg" | "fr", key: string): Promise<unknown | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.PRODUCT_WRITE_SERVICE_KEY;
  if (!url || !secret) throw new Error("regulation_reference_configuration");
  const db = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  const { data, error } = await db.from("regulation_reference_data").select("payload")
    .eq("country_code", country).eq("reference_key", key).maybeSingle();
  if (error) throw new Error("regulation_reference_read");
  return data?.payload ?? null;
}
