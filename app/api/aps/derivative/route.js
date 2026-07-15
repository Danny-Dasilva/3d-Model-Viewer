import { apsConfigured, fetchDerivative } from "../../../lib/server/aps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/aps/derivative?urn=<base64urn>&derivative=<derivativeUrn>
 * Streams a single translated derivative file back to the client.
 * @param {Request} request
 * @returns {Response} the derivative bytes as application/octet-stream
 */
export async function GET(request) {
  if (!apsConfigured()) {
    return Response.json({ error: "APS not configured" }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const urn = searchParams.get("urn");
  const derivative = searchParams.get("derivative");
  if (!urn || !derivative) {
    return Response.json(
      { error: "urn and derivative query params are required" },
      { status: 400 }
    );
  }

  try {
    const upstream = await fetchDerivative(urn, derivative);
    const contentLength = upstream.headers.get("content-length");
    return new Response(upstream.body, {
      status: 200,
      headers: {
        "Content-Type": "application/octet-stream",
        "Cache-Control": "no-store",
        ...(contentLength ? { "Content-Length": contentLength } : {})
      }
    });
  } catch (err) {
    console.error("aps/derivative failed:", err);
    return Response.json({ error: err.message }, { status: 502 });
  }
}
