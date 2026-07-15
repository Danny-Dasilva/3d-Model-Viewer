"use client";

import { useParams } from "next/navigation";
import { ViewerApp } from "../../page";
import { getTemplate, defaultParams } from "../../lib/templates";

export default function PrivateProjectPage() {
  const { uuid } = useParams();
  const template = getTemplate("gridfinity-bin");
  const project = {
    id: uuid,
    name: `${template.name} (remix)`,
    templateId: template.id,
    params: defaultParams(template)
  };
  return <ViewerApp project={project} mode="private" />;
}
