import { apsConfigured } from "../../lib/server/aps";
import { onshapeConfigured } from "../../lib/server/onshape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/status
 * Reports which cloud-CAD connectors are configured on this deploy.
 * @returns {Response} JSON { aps: boolean, onshape: boolean }
 */
export async function GET() {
  return Response.json({
    aps: apsConfigured(),
    onshape: onshapeConfigured()
  });
}
