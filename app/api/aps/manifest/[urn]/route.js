import { apsConfigured, getManifest } from "../../../../lib/server/aps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/aps/manifest/[urn]
 * Pass-through poller for a Model Derivative translation manifest.
 * @param {Request} _request
 * @param {{ params: { urn: string } }} ctx
 * @returns {Response} the manifest JSON, or an error status
 */
export async function GET(_request, { params }) {
  if (!apsConfigured()) {
    return Response.json({ error: "APS not configured" }, { status: 503 });
  }

  try {
    const manifest = await getManifest(params.urn);
    return Response.json(manifest);
  } catch (err) {
    console.error("aps/manifest failed:", err);
    return Response.json({ error: err.message }, { status: 502 });
  }
}
