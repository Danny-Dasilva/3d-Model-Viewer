import {
  onshapeConfigured,
  encodeConfiguration,
  exportStl,
  exportGltf
} from "../../../lib/server/onshape";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/onshape/export
 * JSON body: { did, wvm, wvmid, eid, format: "stl"|"gltf", parameters: {...} }
 * Encodes the supplied parameters into a configuration string, then exports the
 * Part Studio in the requested format and streams the bytes back.
 * @param {Request} request
 * @returns {Response} the exported model bytes
 */
export async function POST(request) {
  if (!onshapeConfigured()) {
    return Response.json({ error: "Onshape not configured" }, { status: 503 });
  }

  let body;
  try {
    body = await request.json();
  } catch (err) {
    return Response.json({ error: `invalid JSON: ${err.message}` }, { status: 400 });
  }

  const { did, wvm = "w", wvmid, eid, format = "stl", parameters } = body || {};
  if (!did || !wvmid || !eid) {
    return Response.json(
      { error: "did, wvmid and eid are required" },
      { status: 400 }
    );
  }
  if (format !== "stl" && format !== "gltf") {
    return Response.json(
      { error: "format must be 'stl' or 'gltf'" },
      { status: 400 }
    );
  }

  try {
    // Encode chosen parameters into a configuration query param (if any).
    let configuration;
    if (parameters && Object.keys(parameters).length > 0) {
      const params = Object.entries(parameters).map(([parameterId, value]) => ({
        parameterId,
        parameterValue: String(value)
      }));
      const encoded = await encodeConfiguration(did, eid, params);
      configuration = encoded.queryParam;
    }

    if (format === "gltf") {
      const glb = await exportGltf(did, wvm, wvmid, eid, { configuration });
      return new Response(glb, {
        status: 200,
        headers: {
          "Content-Type": "model/gltf-binary",
          "Cache-Control": "no-store"
        }
      });
    }

    const stl = await exportStl(did, wvm, wvmid, eid, { configuration });
    return new Response(stl, {
      status: 200,
      headers: {
        "Content-Type": "model/stl",
        "Content-Disposition": 'attachment; filename="part.stl"',
        "Cache-Control": "no-store"
      }
    });
  } catch (err) {
    console.error("onshape/export failed:", err);
    return Response.json({ error: err.message }, { status: 502 });
  }
}
