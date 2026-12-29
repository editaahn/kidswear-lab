import { createClient } from "@supabase/supabase-js";
import { approved } from "../../lib/domain";
import type { Catalog, Row } from "./model";

export type PreviewConfig = { url: string; key: string };
type Input = {
  days?: number;
  before?: number;
  email?: string;
  password?: string;
  revision?: number;
  catalog?: Catalog;
  events?: Row[];
};
export function previewApi({ url, key }: PreviewConfig, expire: () => void) {
  const client = createClient(url, key, {
    auth: {
      persistSession: false,
      detectSessionInUrl: false,
      autoRefreshToken: false,
    },
  });
  return async function request(
    action: string,
    body: Input = {},
    db?: Catalog,
  ) {
    if (action === "login" || action === "signup") {
      const credentials = {
        email: body.email!.trim(),
        password: body.password!,
      };
      const { error } =
        action === "login"
          ? await client.auth.signInWithPassword(credentials)
          : await client.auth.signUp(credentials);
      if (error) {
        if (error.code === "invalid_credentials")
          throw Error("이메일 또는 비밀번호가 일치하지 않습니다.");
        if (error.code === "email_not_confirmed")
          throw Error("이메일 인증을 먼저 완료하세요.");
        if (error.status === 429)
          throw Error("요청이 많습니다. 잠시 후 다시 시도하세요.");
        throw Error(
          "Supabase 인증 요청 실패 · " +
            (error.status || "네트워크 연결을 확인하세요."),
        );
      }
      return;
    }
    if (action === "logout") {
      await client.auth.signOut({ scope: "local" });
      return;
    }
    if (action === "feedback") {
      const { data, error, status } = await client.rpc("list_feedback", { before_id: body.before ?? null });
      if (status === 401) expire();
      if (error || !Array.isArray(data)) throw Error("의견 조회 실패");
      return data;
    }
    if (action === "traffic") {
      const { data, error, status } = await client.rpc("traffic_report", { days: body.days });
      if (status === 401) expire();
      if (error || !data) throw Error("통계를 불러오지 못했어요. 운영자 권한과 연결을 확인하세요.");
      return data;
    }
    if (action === "inbox.json") {
      const {
        data: { session },
      } = await client.auth.getSession();
      if (!session) {
        expire();
        throw Error("다시 로그인하세요.");
      }
      const res = await fetch("/?view=admin&action=inbox.json", {
        cache: "no-store",
        redirect: "error",
        headers: { "X-Office-Session": session.access_token },
      });
      if (!res.ok)
        throw Error(
          "수집 결과를 가져오지 못했습니다. 운영실 로그인을 유지합니다.",
        );
      return res.json();
    }
    const payload =
      action === "publish"
        ? approved(body.events!, db!.brands)
        : (body.catalog ?? null);
    const { data, error, status } = await client.rpc("review_calendar", {
      op: action,
      expected: body.revision ?? 0,
      payload,
    });
    if (error) {
      if (status === 401) expire();
      if (status === 409)
        throw Error("목록이 변경됐습니다. 새로고침 후 다시 로그인하세요.");
      if (error.code === "42501" || status === 403) {
        expire();
        throw Error("운영자 권한을 확인하세요.");
      }
      throw Error("검수 목록 요청 실패 · " + (status || "네트워크 오류"));
    }
    if (action === "load" && !data?.catalog)
      throw Error("검수 목록을 불러오지 못했습니다.");
    if (action === "load") {
      const result = await client.rpc("list_brand_requests");
      return {...data, requests: result.data};
    }
    return data;
  };
}
