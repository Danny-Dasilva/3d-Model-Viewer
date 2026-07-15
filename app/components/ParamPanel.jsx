"use client";

// Schema-driven parameter panel: renders a template manifest's parameter list
// as grouped controls (slider+number for numerics, toggle for bools, select
// for enums). Visual language reuses the cabinet app's design-panel styling.

import { isParamVisible, coerceParam } from "../lib/templates";

function NumberParam({ param, value, values, onChange }) {
  const hasRange = param.min !== undefined && param.max !== undefined;
  const hint = typeof param.hint === "function" ? param.hint(value, values) : null;
  return (
    <label className="pv-param">
      <span className="pv-param-label">
        {param.label}
        <span className="pv-param-meta">
          {hint ? <b className="pv-param-hint">{hint}</b> : null}
          {param.unit ? <em className="pv-param-unit">{param.unit}</em> : null}
        </span>
      </span>
      <span className="pv-param-controls">
        {hasRange ? (
          <input
            type="range"
            min={param.min}
            max={param.max}
            step={param.step ?? 1}
            value={value}
            onChange={(e) => onChange(coerceParam(param, e.target.value))}
          />
        ) : null}
        <input
          className="pv-param-number"
          type="number"
          min={param.min}
          max={param.max}
          step={param.step ?? 1}
          value={value}
          onChange={(e) => onChange(coerceParam(param, e.target.value))}
        />
      </span>
    </label>
  );
}

function BoolParam({ param, value, onChange }) {
  return (
    <label className="pv-param pv-param-bool">
      <span className="pv-param-label">{param.label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={value}
        className={`pv-toggle${value ? " on" : ""}`}
        onClick={() => onChange(!value)}
      >
        <span className="pv-toggle-knob" />
      </button>
    </label>
  );
}

function EnumParam({ param, value, onChange }) {
  return (
    <label className="pv-param">
      <span className="pv-param-label">{param.label}</span>
      <select value={value} onChange={(e) => onChange(coerceParam(param, e.target.value))}>
        {param.options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function ParamPanel({ template, values, onChange, readOnly }) {
  if (!template) return null;
  const groups = template.groups?.length
    ? template.groups
    : [{ key: "params", label: "Parameters" }];

  const setValue = (key, v) => {
    if (readOnly) return;
    onChange({ ...values, [key]: v });
  };

  return (
    <div className={`pv-panel${readOnly ? " read-only" : ""}`}>
      {groups.map((group) => {
        const params = template.parameters.filter(
          (p) => (p.group || "params") === group.key && isParamVisible(p, values)
        );
        if (!params.length) return null;
        return (
          <section className="pv-group" key={group.key}>
            <h3 className="pv-group-title">{group.label}</h3>
            {params.map((param) => {
              const value = values[param.key] ?? param.default;
              const onParamChange = (v) => setValue(param.key, v);
              if (param.type === "bool") {
                return (
                  <BoolParam key={param.key} param={param} value={value} onChange={onParamChange} />
                );
              }
              if (param.type === "enum") {
                return (
                  <EnumParam key={param.key} param={param} value={value} onChange={onParamChange} />
                );
              }
              return (
                <NumberParam
                  key={param.key}
                  param={param}
                  value={value}
                  values={values}
                  onChange={onParamChange}
                />
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
