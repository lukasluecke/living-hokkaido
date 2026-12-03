import { curatorAccess } from "@/integrations/curator";
import { memoryProvider, voiceCloneAllowed } from "./shared";

export const dynamic = "force-dynamic";

/** Which provider is active. Never returns the key. */
export async function GET(request: Request) {
  return Response.json({
    provider: memoryProvider().id,
    curator: await curatorAccess(request),
    voiceClone: voiceCloneAllowed(),
  });
}
