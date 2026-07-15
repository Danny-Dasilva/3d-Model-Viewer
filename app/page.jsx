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
  Redo2,
  Undo2,
  Upload
} from "lucide-react";
import Viewer from "./components/Viewer";
import ParamPanel from "./components/ParamPanel";
import {
  TEMPLATES,
  getTemplate,
  defaultParams,
  matchF3dTemplate,
  suggestF3dKey,
  coerceParam
} from "./lib/templates";
import { EXPORTERS } from "./lib/export";
import { computeMetrics } from "./lib/metrics";
import { parseF3d } from "./lib/f3d";

const STORAGE_KEY = "pv:project-v1";
const HISTORY_LIMIT = 50;
const HISTORY_COALESCE_MS = 600;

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

/** Editable mapping row state for the .f3d import card. */
function initialMapping(parameters) {
  const rows = [];
  for (const p of parameters || []) {
    rows.push({ name: p.name, raw: p.raw, value: p.value, unit: p.unit, target: suggestF3dKey(p.name) });
  }
  return rows;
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
  const [mapping, setMapping] = useState(null); // editable f3d→param rows, or null
  const [cloud, setCloud] = useState({ aps: false, onshape: false });
  const [metrics, setMetrics] = useState(null);
  const [historyTick, setHistoryTick] = useState(0); // re-render for button states
  const viewerRef = useRef(null);
  const fileInputRef = useRef(null);
  const hydratedRef = useRef(false);
  const previewUrlRef = useRef(null);
  const historyRef = useRef({ past: [], future: [], lastPush: 0 });
  // Mirror of the latest project state so history bookkeeping can run OUTSIDE
  // React state updaters (StrictMode double-invokes updaters in dev, which
  // would double-push/double-pop the history stacks).
  const projectRef = useRef(project);
  useEffect(() => {
    projectRef.current = project;
  }, [project]);

  const template = getTemplate(project.templateId) || TEMPLATES[0];

  // --- undo/redo -------------------------------------------------------------
  const commitProject = (next) => {
    const prev = projectRef.current;
    const resolved = typeof next === "function" ? next(prev) : next;
    const h = historyRef.current;
    const now = Date.now();
    // Coalesce rapid slider ticks into one history entry.
    if (now - h.lastPush > HISTORY_COALESCE_MS) {
      h.past.push(prev);
      if (h.past.length > HISTORY_LIMIT) h.past.shift();
      h.future = [];
    }
    h.lastPush = now;
    projectRef.current = resolved;
    setProject(resolved);
    setHistoryTick((t) => t + 1);
  };

  const undo = () => {
    const h = historyRef.current;
    if (!h.past.length) return;
    const restored = h.past.pop();
    h.future.push(projectRef.current);
    h.lastPush = 0;
    projectRef.current = restored;
    setProject(restored);
    setHistoryTick((t) => t + 1);
  };

  const redo = () => {
    const h = historyRef.current;
    if (!h.future.length) return;
    const restored = h.future.pop();
    h.past.push(projectRef.current);
    h.lastPush = 0;
    projectRef.current = restored;
    setProject(restored);
    setHistoryTick((t) => t + 1);
  };

  useEffect(() => {
    if (isPublic) return undefined;
    const onKey = (e) => {
      if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== "z") return;
      const target = e.target;
      if (target && (target.tagName === "INPUT" || target.tagName === "SELECT" || target.tagName === "TEXTAREA")) {
        if (target.type !== "range") return; // let text inputs keep native undo
      }
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPublic]);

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

  // derived metrics (volume/weight/triangles) — debounced off the param stream
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        setMetrics(computeMetrics(template, project.params));
      } catch {
        setMetrics(null);
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [template, project.params]);

  // revoke the f3d preview blob URL on replace/unmount
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const setTemplateId = (templateId) => {
    const t = getTemplate(templateId);
    if (!t) return;
    commitProject((prev) => ({
      ...prev,
      name: t.name,
      templateId,
      params: defaultParams(t)
    }));
    setF3dInfo(null);
    setMapping(null);
  };

  const setParams = (params) => {
    commitProject((prev) => ({ ...prev, params }));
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
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    let previewUrl = null;
    if (result.previewPng && result.previewPng.length) {
      previewUrl = URL.createObjectURL(new Blob([result.previewPng], { type: "image/png" }));
      previewUrlRef.current = previewUrl;
    }
    const match = result.ok !== false ? matchF3dTemplate(result.parameters || []) : null;
    setF3dInfo({ fileName: file.name, result, previewUrl, match });
    setMapping(null);
  };

  const openF3dAsTemplate = () => {
    if (!f3dInfo?.match) return;
    const { template: t, values } = f3dInfo.match;
    commitProject((prev) => ({
      ...prev,
      name: f3dInfo.result.docName || f3dInfo.fileName.replace(/\.f3d$/i, ""),
      templateId: t.id,
      params: values
    }));
  };

  const applyMapping = () => {
    if (!mapping) return;
    const t = getTemplate("nesting-box");
    const values = defaultParams(t);
    for (const row of mapping) {
      if (!row.target || row.value === null || row.value === undefined) continue;
      const def = t.parameters.find((p) => p.key === row.target);
      if (def) values[row.target] = coerceParam(def, row.value);
    }
    commitProject((prev) => ({
      ...prev,
      name: f3dInfo?.result?.docName || prev.name,
      templateId: t.id,
      params: values
    }));
    setMapping(null);
  };

  const runExport = (key) => {
    setExportOpen(false);
    const exporter = EXPORTERS[key];
    if (exporter) exporter.run(template, project.params, project.name);
  };

  const derived = template.derive ? template.derive(project.params) : [];
  const warnings = template.warnings ? template.warnings(project.params) : [];
  const canUndo = historyRef.current.past.length > 0 && historyTick >= 0;
  const canRedo = historyRef.current.future.length > 0;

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
                  commitProject((prev) => ({ ...prev, name: e.target.value || prev.name }));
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
            {!isPublic ? (
              <div className="tool-strip" title="History">
                <button
                  type="button"
                  className="icon-button"
                  onClick={undo}
                  disabled={!canUndo}
                  title="Undo (⌘Z)"
                >
                  <Undo2 size={15} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  onClick={redo}
                  disabled={!canRedo}
                  title="Redo (⇧⌘Z)"
                >
                  <Redo2 size={15} />
                </button>
              </div>
            ) : null}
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

            {derived.length || metrics ? (
              <div className="pv-readouts">
                {derived.map((d) => (
                  <div className="pv-readout" key={d.label}>
                    <span className="pv-readout-label">{d.label}</span>
                    <span className="pv-readout-value">{d.value}</span>
                  </div>
                ))}
                {metrics ? (
                  <>
                    <div className="pv-readout">
                      <span className="pv-readout-label">Volume</span>
                      <span className="pv-readout-value">
                        {metrics.volumeCm3.toFixed(1)} cm³
                      </span>
                    </div>
                    <div className="pv-readout">
                      <span className="pv-readout-label">Weight (PLA, solid)</span>
                      <span className="pv-readout-value">{Math.round(metrics.weightG)} g</span>
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {warnings.length ? (
              <div className="pv-warnings">
                {warnings.map((w) => (
                  <p key={w}>{w}</p>
                ))}
              </div>
            ) : null}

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
                    {mapping ? (
                      <div className="pv-map">
                        {mapping.map((row, i) => (
                          <div className="pv-map-row" key={row.name}>
                            <code title={row.raw || ""}>{row.name}</code>
                            <span className="pv-map-value">{row.raw ?? "—"}</span>
                            <select
                              value={row.target}
                              onChange={(e) => {
                                const next = mapping.slice();
                                next[i] = { ...row, target: e.target.value };
                                setMapping(next);
                              }}
                            >
                              <option value="">ignore</option>
                              {getTemplate("nesting-box").parameters
                                .filter((p) => p.type === "int" || p.type === "number")
                                .map((p) => (
                                  <option key={p.key} value={p.key}>
                                    {p.label}
                                  </option>
                                ))}
                            </select>
                          </div>
                        ))}
                        <div className="pv-map-actions">
                          <button type="button" className="action-pill" onClick={applyMapping}>
                            Apply mapping
                          </button>
                          <button
                            type="button"
                            className="title-pill-btn"
                            onClick={() => setMapping(null)}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <ul className="pv-f3d-params">
                          {(f3dInfo.result.parameters || []).slice(0, 12).map((p) => (
                            <li key={p.name}>
                              <code>{p.name}</code>
                              {p.raw ? <span> = {p.raw}</span> : null}
                            </li>
                          ))}
                        </ul>
                        <div className="pv-map-actions">
                          {f3dInfo.match ? (
                            <button
                              type="button"
                              className="action-pill pv-f3d-open"
                              onClick={openF3dAsTemplate}
                            >
                              Open as {f3dInfo.match.template.name}
                            </button>
                          ) : null}
                          {!isPublic ? (
                            <button
                              type="button"
                              className="title-pill-btn"
                              onClick={() =>
                                setMapping(initialMapping(f3dInfo.result.parameters))
                              }
                            >
                              Edit mapping
                            </button>
                          ) : null}
                        </div>
                        {!f3dInfo.match ? (
                          <p className="pv-f3d-note">
                            No builtin builder matches these parameters — geometry regeneration
                            needs the cloud connector (
                            {cloud.aps ? "APS configured ✓" : "APS not configured"}).
                          </p>
                        ) : null}
                      </>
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
