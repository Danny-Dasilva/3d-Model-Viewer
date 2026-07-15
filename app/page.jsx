"use client";

// Parametric Model Viewer — configure parametric templates (Gridfinity bins,
// baseplates, Gridfiniti nesting boxes), see live NPR-styled 3D, and export
// STL/OBJ/GLB. Fusion 360 .f3d templates can be dropped in: the archive is
// inspected client-side (preview thumbnail + recovered user parameters) and
// mapped onto a matching builtin builder for live preview; APS / Onshape
// connectors (app/api/*) handle true B-rep regeneration when configured.

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Atom,
  Box,
  Copy,
  Download,
  Layers,
  MoreVertical,
  Palette,
  PenTool,
  RotateCcw,
  Upload
} from "lucide-react";
import Viewer from "./components/Viewer";
import ParamPanel from "./components/ParamPanel";
import { TEMPLATES, getTemplate, defaultParams, matchF3dTemplate } from "./lib/templates";
import { EXPORTERS } from "./lib/export";
import { parseF3d } from "./lib/f3d";

const STORAGE_KEY = "pv:project-v1";

export const SAMPLE_CONFIGS = {
  bin: {
    name: "Gridfinity Bin 2×1",
    templateId: "gridfinity-bin",
    params: {}
  },
  baseplate: {
    name: "Gridfinity Baseplate 3×2",
    templateId: "gridfinity-baseplate",
    params: {}
  },
  nestbox: {
    name: "Gridfiniti Nesting Box",
    templateId: "nesting-box",
    params: { slotsWide: 4, slotsDeep: 3, slotsHigh: 1 }
  }
};

function uuid() {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Math.random().toString(36).slice(2, 10)}`;
}

function encodeState(state) {
  try {
    return btoa(unescape(encodeURIComponent(JSON.stringify(state))));
  } catch {
    return null;
  }
}

function decodeState(fragment) {
  try {
    return JSON.parse(decodeURIComponent(escape(atob(fragment))));
  } catch {
    return null;
  }
}

function makeProject(templateId, name) {
  const template = getTemplate(templateId) || TEMPLATES[0];
  return {
    id: uuid(),
    name: name || template.name,
    templateId: template.id,
    params: defaultParams(template)
  };
}

export function ViewerApp({ project: initialProject, mode = "private" }) {
  const isPublic = mode === "public";
  const [project, setProject] = useState(
    () => initialProject || makeProject("gridfinity-bin")
  );
  const [renderMode, setRenderMode] = useState("solid");
  const [exploded, setExploded] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [f3dInfo, setF3dInfo] = useState(null); // parseF3d result + blob url + match
  const [cloud, setCloud] = useState({ aps: false, onshape: false });
  const viewerRef = useRef(null);
  const fileInputRef = useRef(null);
  const hydratedRef = useRef(false);

  const template = getTemplate(project.templateId) || TEMPLATES[0];

  // hydrate from #state= fragment or localStorage (private mode only)
  useEffect(() => {
    if (isPublic || initialProject || hydratedRef.current) return;
    hydratedRef.current = true;
    const hash = window.location.hash;
    if (hash.startsWith("#state=")) {
      const decoded = decodeState(hash.slice(7));
      if (decoded && getTemplate(decoded.templateId)) {
        setProject((prev) => ({
          ...prev,
          name: decoded.name || prev.name,
          templateId: decoded.templateId,
          params: { ...defaultParams(getTemplate(decoded.templateId)), ...decoded.params }
        }));
        return;
      }
    }
    try {
      const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
      if (saved && getTemplate(saved.templateId)) {
        setProject((prev) => ({ ...prev, ...saved }));
      }
    } catch {
      /* corrupted storage — start fresh */
    }
  }, [isPublic, initialProject]);

  // persist
  useEffect(() => {
    if (isPublic) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
    } catch {
      /* storage full/unavailable */
    }
  }, [project, isPublic]);

  // cloud connector availability
  useEffect(() => {
    fetch("/api/status", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j) setCloud({ aps: Boolean(j.aps), onshape: Boolean(j.onshape) });
      })
      .catch(() => {});
  }, []);

  const setTemplateId = (templateId) => {
    const t = getTemplate(templateId);
    if (!t) return;
    setProject((prev) => ({
      ...prev,
      name: t.name,
      templateId,
      params: defaultParams(t)
    }));
    setF3dInfo(null);
  };

  const setParams = (params) => {
    setProject((prev) => ({ ...prev, params }));
  };

  const shareUrl = useMemo(() => {
    if (typeof window === "undefined") return "";
    const state = encodeState({
      name: project.name,
      templateId: project.templateId,
      params: project.params
    });
    return state ? `${window.location.origin}/#state=${state}` : window.location.href;
  }, [project]);

  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy link:", shareUrl);
    }
  };

  const onF3dFile = async (file) => {
    if (!file) return;
    const buf = await file.arrayBuffer();
    const result = await parseF3d(buf);
    let previewUrl = null;
    if (result.previewPng && result.previewPng.length) {
      previewUrl = URL.createObjectURL(new Blob([result.previewPng], { type: "image/png" }));
    }
    const match = result.ok !== false ? matchF3dTemplate(result.parameters || []) : null;
    setF3dInfo({ fileName: file.name, result, previewUrl, match });
  };

  const openF3dAsTemplate = () => {
    if (!f3dInfo?.match) return;
    const { template: t, values } = f3dInfo.match;
    setProject((prev) => ({
      ...prev,
      name: f3dInfo.result.docName || f3dInfo.fileName.replace(/\.f3d$/i, ""),
      templateId: t.id,
      params: values
    }));
  };

  const runExport = (key) => {
    setExportOpen(false);
    const exporter = EXPORTERS[key];
    if (exporter) exporter.run(template, project.params, project.name);
  };

  return (
    <main className="page-shell">
      <div className="app-frame">
        <header className="chrome">
          <div className="title-pill">
            {renaming && !isPublic ? (
              <input
                className="title-pill-name-input"
                defaultValue={project.name}
                autoFocus
                onBlur={(e) => {
                  setProject((prev) => ({ ...prev, name: e.target.value || prev.name }));
                  setRenaming(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                  if (e.key === "Escape") setRenaming(false);
                }}
              />
            ) : (
              <button
                type="button"
                className="title-pill-btn"
                onClick={() => !isPublic && setRenaming(true)}
                title={isPublic ? project.name : "Rename"}
              >
                <span className="title-pill-name">{project.name}</span>
              </button>
            )}
          </div>

          <div className="chrome-right">
            <div className="tool-strip" title="Assembly">
              <button
                type="button"
                className={`icon-button${!exploded ? " active" : ""}`}
                onClick={() => setExploded(false)}
                title="Normal"
              >
                <Box size={15} />
              </button>
              <button
                type="button"
                className={`icon-button${exploded ? " active" : ""}`}
                onClick={() => setExploded(true)}
                title="Exploded"
              >
                <Atom size={15} />
              </button>
            </div>
            <div className="tool-strip" title="Render mode">
              <button
                type="button"
                className={`icon-button${renderMode === "wire" ? " active" : ""}`}
                onClick={() => setRenderMode("wire")}
                title="Wireframe"
              >
                <PenTool size={15} />
              </button>
              <button
                type="button"
                className={`icon-button${renderMode === "solid" ? " active" : ""}`}
                onClick={() => setRenderMode("solid")}
                title="Solid"
              >
                <Palette size={15} />
              </button>
            </div>
            <div className="tool-strip">
              <button
                type="button"
                className="icon-button"
                onClick={() => viewerRef.current?.snap("reset")}
                title="Reset view"
              >
                <RotateCcw size={15} />
              </button>
              {!isPublic ? (
                <button
                  type="button"
                  className="icon-button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Import Fusion 360 .f3d"
                >
                  <Upload size={15} />
                </button>
              ) : null}
            </div>
            <div className="pv-export-wrap">
              <button
                type="button"
                className="action-pill"
                onClick={() => setExportOpen((v) => !v)}
              >
                <Download size={14} /> Export
              </button>
              {exportOpen ? (
                <div className="project-menu pv-export-menu">
                  {(template.exports || Object.keys(EXPORTERS)).map((key) =>
                    EXPORTERS[key] ? (
                      <button
                        key={key}
                        type="button"
                        className="project-menu-item"
                        onClick={() => runExport(key)}
                      >
                        {EXPORTERS[key].label}
                      </button>
                    ) : null
                  )}
                  <button
                    type="button"
                    className="project-menu-item"
                    disabled={!cloud.aps && !cloud.onshape}
                    title={
                      cloud.aps || cloud.onshape
                        ? "Cloud B-rep export"
                        : "Configure APS/Onshape credentials in .env to enable (see .env.example)"
                    }
                  >
                    STEP via cloud {cloud.aps || cloud.onshape ? "" : "(off)"}
                  </button>
                </div>
              ) : null}
            </div>
            {!isPublic ? (
              <button type="button" className="action-pill" onClick={copyShareLink}>
                <Copy size={14} /> {copied ? "Copied!" : "Share"}
              </button>
            ) : null}
          </div>
        </header>

        <section className="design-layout split">
          <aside className="design-panel pv-side">
            <div className="pv-templates">
              <h3 className="pv-group-title">Templates</h3>
              {TEMPLATES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`pv-template-item${t.id === template.id ? " is-selected" : ""}`}
                  onClick={() => !isPublic && setTemplateId(t.id)}
                  title={t.description}
                >
                  <Layers size={14} />
                  <span>{t.name}</span>
                </button>
              ))}
            </div>

            {f3dInfo ? (
              <div className="pv-f3d-card">
                <h3 className="pv-group-title">
                  {f3dInfo.fileName} <MoreVertical size={12} />
                </h3>
                {f3dInfo.previewUrl ? (
                  <img className="pv-f3d-preview" src={f3dInfo.previewUrl} alt="Fusion preview" />
                ) : null}
                {f3dInfo.result.ok === false ? (
                  <p className="pv-f3d-note">Could not read this archive: {f3dInfo.result.error}</p>
                ) : (
                  <>
                    <p className="pv-f3d-note">
                      {f3dInfo.result.parameters?.length || 0} user parameters ·{" "}
                      {f3dInfo.result.bodyCount} bodies · {f3dInfo.result.configurationCount}{" "}
                      configuration{f3dInfo.result.configurationCount === 1 ? "" : "s"}
                    </p>
                    <ul className="pv-f3d-params">
                      {(f3dInfo.result.parameters || []).slice(0, 12).map((p) => (
                        <li key={p.name}>
                          <code>{p.name}</code>
                          {p.raw ? <span> = {p.raw}</span> : null}
                        </li>
                      ))}
                    </ul>
                    {f3dInfo.match ? (
                      <button type="button" className="action-pill pv-f3d-open" onClick={openF3dAsTemplate}>
                        Open as {f3dInfo.match.template.name}
                      </button>
                    ) : (
                      <p className="pv-f3d-note">
                        No builtin builder matches these parameters — geometry regeneration
                        needs the cloud connector ({cloud.aps ? "APS configured ✓" : "APS not configured"}).
                      </p>
                    )}
                  </>
                )}
              </div>
            ) : null}

            <ParamPanel
              template={template}
              values={project.params}
              onChange={setParams}
              readOnly={isPublic}
            />
          </aside>

          <div className="pv-stage-wrap">
            <Viewer
              ref={viewerRef}
              template={template}
              params={project.params}
              renderMode={renderMode}
              exploded={exploded}
            />
          </div>
        </section>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".f3d"
        style={{ display: "none" }}
        onChange={(e) => {
          onF3dFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </main>
  );
}

export default function Home() {
  return <ViewerApp />;
}
