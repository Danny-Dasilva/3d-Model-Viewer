import {
  apsConfigured,
  defaultBucketKey,
  ensureBucket,
  uploadObject,
  submitTranslation
} from "../../../lib/server/aps";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * POST /api/aps/translate
 * Multipart form: field "file" (the source model), optional "formats" (JSON
 * array like [{"type":"obj"},{"type":"stl"}]). Uploads the file to OSS and
 * submits a Model Derivative translation job.
 * @returns {Response} JSON { urn } on success
 */
export async function POST(request) {
  if (!apsConfigured()) {
    return Response.json({ error: "APS not configured" }, { status: 503 });
  }

  let file;
  let formats;
  try {
    const form = await request.formData();
    file = form.get("file");
    const rawFormats = form.get("formats");
    formats = rawFormats ? JSON.parse(rawFormats) : [{ type: "obj" }];
  } catch (err) {
    return Response.json(
      { error: `invalid request: ${err.message}` },
      { status: 400 }
    );
  }

  if (!file || typeof file === "string") {
    return Response.json({ error: "missing file field" }, { status: 400 });
  }
  if (!Array.isArray(formats) || formats.length === 0) {
    return Response.json({ error: "formats must be a non-empty array" }, { status: 400 });
  }

  try {
    const bucketKey = defaultBucketKey();
    await ensureBucket(bucketKey);

    const buffer = Buffer.from(await file.arrayBuffer());
    const objectKey = file.name || `upload-${Date.now()}`;
    const { urn } = await uploadObject(bucketKey, objectKey, buffer);

    await submitTranslation(urn, formats);
    return Response.json({ urn });
  } catch (err) {
    console.error("aps/translate failed:", err);
    return Response.json({ error: err.message }, { status: 502 });
  }
}
