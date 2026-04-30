"use client";

import { useParams, notFound } from "next/navigation";
import { Editor, SAMPLE_PROJECTS, makeStarter } from "../../page";

export default function PublicProjectPage() {
  const { shortId } = useParams();
  const sample = SAMPLE_PROJECTS[shortId];
  if (!sample) {
    notFound();
  }
  const project = { id: shortId, ...makeStarter(sample.templateId), name: sample.name };
  return <Editor project={project} mode="public" />;
}
