// Curator session status and sign-out (src/integrations/curator).
//   GET    -> { access: "open" | "locked" | "off" }
//   DELETE -> clears the curator cookie
import { curatorAccess, curatorCookie } from "@/integrations/curator";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return Response.json({ access: await curatorAccess(request) });
}

export function DELETE(request: Request) {
  const secure = new URL(request.url).protocol === "https:";
  return Response.json(
    { ok: true },
    { headers: { "set-cookie": curatorCookie("", secure) } },
  );
}
