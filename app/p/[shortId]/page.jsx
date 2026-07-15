"use client";

import { useParams, notFound } from "next/navigation";
import { ViewerApp, SAMPLE_CONFIGS } from "../../page";
import { getTemplate, defaultParams } from "../../lib/templates";

export default function PublicProjectPage() {
  const { shortId } = useParams();
  const sample = SAMPLE_CONFIGS[shortId];
  if (!sample) {
    notFound();
  }
  const template = getTemplate(sample.templateId);
  const project = {
    id: shortId,
    name: sample.name,
    templateId: sample.templateId,
    params: { ...defaultParams(template), ...sample.params }
  };
  return <ViewerApp project={project} mode="public" />;
}
