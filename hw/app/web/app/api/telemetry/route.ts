import { errorResponse, requireRole } from "../../../lib/auth";
import { telemetry } from "../../../lib/telemetry";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await requireRole("admin");
    return Response.json(await telemetry(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return errorResponse(e);
  }
}
