import { createRemoteJWKSet, jwtVerify } from "npm:jose@6.1.3";

const issuer = "https://token.actions.githubusercontent.com";
const keys = createRemoteJWKSet(new URL(issuer + "/.well-known/jwks"));
const repo = "editaahn/kidswear-lab";
const ref = "refs/heads/main";
const endpoint = Deno.env.get("SUPABASE_URL")!;
const audience = endpoint + "/functions/v1/daily-collection";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response(null, {status:405});
  let job: string;
  try {
    const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) throw Error();
    const {payload:p} = await jwtVerify(token, keys, {
      issuer, audience, algorithms:["RS256"], maxTokenAge:"5m", requiredClaims:["exp","iat"],
    });
    if (p.repository_id !== "1490940734" || p.repository_owner_id !== "41330862" ||
        p.repository !== repo || p.ref !== ref ||
        p.workflow_ref !== repo+"/.github/workflows/daily-collection.yml@"+ref ||
        !["schedule","workflow_dispatch","push"].includes(String(p.event_name))) throw Error();
    job = p.run_id+"-"+p.run_attempt;
  } catch {
    return new Response(null,{status:401});
  }
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const body = await req.text();
  if (body.length > 2000000) return new Response(null,{status:413});
  const res = await fetch(endpoint+"/rest/v1/rpc/daily_collection", {
    method:"POST", headers:{apikey:key, Authorization:"Bearer "+key,"Content-Type":"application/json"},
    body:JSON.stringify({job_id:job,batch:JSON.parse(body)}),
  });
  if(!res.ok) {
    console.error("collection RPC",res.status,(await res.json()).code);
    return new Response(null,{status:502});
  }
  return Response.json(await res.json(),{headers:{"Cache-Control":"no-store"}});
});
