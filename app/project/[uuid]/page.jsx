"use client";

import { useParams } from "next/navigation";
import { Editor, makeStarter } from "../../page";

export default function PrivateProjectPage() {
  const { uuid } = useParams();
  const project = { id: uuid, ...makeStarter("closet"), name: "Closet (remix)" };
  return <Editor project={project} mode="private" />;
}
