import { onshapeConfigured, getConfiguration } from "../../../lib/server/onshape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/onshape/configuration?did=&wvm=&wvmid=&eid=
 * Returns the configuration parameter definition for a Part Studio element.
 * @param {Request} request
 * @returns {Response} the configuration JSON
 */
export async function GET(request) {
  if (!onshapeConfigured()) {
    return Response.json({ error: "Onshape not configured" }, { status: 503 });
  }

  const { searchParams } = new URL(request.url);
  const did = searchParams.get("did");
  const wvm = searchParams.get("wvm") || "w";
  const wvmid = searchParams.get("wvmid");
  const eid = searchParams.get("eid");
  if (!did || !wvmid || !eid) {
    return Response.json(
      { error: "did, wvmid and eid query params are required" },
      { status: 400 }
    );
  }

  try {
    const config = await getConfiguration(did, wvm, wvmid, eid);
    return Response.json(config);
  } catch (err) {
    console.error("onshape/configuration failed:", err);
    return Response.json({ error: err.message }, { status: 502 });
  }
}
