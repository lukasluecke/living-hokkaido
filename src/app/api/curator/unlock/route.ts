// Checks the curator password and sets an HttpOnly cookie
// (src/integrations/curator). The password never goes to the client.
// worker.ts rate limits this route.
import { sameToken } from "@/integrations/museum-assets";
import { curatorCookie, curatorToken } from "@/integrations/curator";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const expected = process.env.CURATOR_PASSWORD;
  if (!expected)
    return Response.json(
      { error: "Curator tools are not set up here." },
      { status: 503 },
    );
  const raw = await request.text().catch(() => "");
  if (raw.length > 1_000)
    return Response.json({ error: "Request too large." }, { status: 413 });
  let password = "";
  try {
    const body: unknown = JSON.parse(raw);
    if (body && typeof body === "object" && "password" in body)
      password = String((body as { password: unknown }).password ?? "");
  } catch {}
  const token = await curatorToken(password);
  if (!sameToken(token, await curatorToken(expected)))
    return Response.json({ error: "Wrong password." }, { status: 401 });
  const secure = new URL(request.url).protocol === "https:";
  return Response.json(
    { ok: true },
    { headers: { "set-cookie": curatorCookie(token, secure) } },
  );
}
