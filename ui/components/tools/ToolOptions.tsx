"use client";

import { useId } from "react";

export type ToolOptionValues = Record<string, string>;

type Choice = { value: string; label: string };
type ChoiceField = { kind: "choice"; key: string; label: string; choices: Choice[]; defaultValue?: string; hint?: string };
type TextField = {
  kind: "text" | "textarea";
  key: string;
  label: string;
  placeholder: string;
  minLength?: number;
  maxLength: number;
  required?: boolean;
  hint?: string;
};
type ColorField = { kind: "color"; key: string; label: string; hint?: string };
type OptionField = ChoiceField | TextField | ColorField;

/**
 * The options each tool shows. They match the server's option models in api/services/tools/.
 * A choice defaults to defaultValue, or else its first choice; text and color start empty.
 */
const FIELDS: Record<string, OptionField[]> = {
  upscale: [
    {
      kind: "choice",
      key: "size",
      label: "New size",
      choices: [
        { value: "2x", label: "2×" },
        { value: "4x", label: "4×" },
        { value: "8k", label: "8K" },
      ],
    },
  ],
  cartoon: [
    {
      kind: "choice",
      key: "style",
      label: "Style",
      choices: [
        { value: "cartoon", label: "Cartoon" },
        { value: "anime", label: "Anime" },
        { value: "3d", label: "3D" },
        { value: "pixel", label: "Pixel" },
        { value: "comic", label: "Comic" },
        { value: "chibi", label: "Chibi" },
      ],
    },
  ],
  logo: [
    { kind: "text", key: "name", label: "Business name", placeholder: "Sunny Bakery", minLength: 1, maxLength: 40, required: true },
    { kind: "textarea", key: "about", label: "Describe your business (optional)", placeholder: "Fresh bread and cakes, baked daily. Family owned, warm and friendly.", maxLength: 500, hint: "The logos are made from this description." },
    {
      kind: "choice",
      key: "style",
      label: "Style",
      choices: [
        { value: "modern", label: "Modern" },
        { value: "playful", label: "Playful" },
        { value: "elegant", label: "Elegant" },
        { value: "bold", label: "Bold" },
        { value: "minimal", label: "Minimal" },
        { value: "vintage", label: "Vintage" },
      ],
    },
    { kind: "color", key: "color", label: "Main color (optional)" },
    { kind: "textarea", key: "specifications", label: "Specifications (optional)", placeholder: "Include a wheat icon, round badge shape, no gradients", maxLength: 500, hint: "Anything the logo must have or avoid." },
  ],
  collage: [
    {
      kind: "textarea",
      key: "prompt",
      label: "What should the collage look like?",
      placeholder: "A birthday collage with a pink background and balloons",
      minLength: 3,
      maxLength: 1000,
      required: true,
    },
    {
      kind: "choice",
      key: "shape",
      label: "Shape",
      choices: [
        { value: "square", label: "Square" },
        { value: "portrait", label: "Portrait" },
        { value: "landscape", label: "Landscape" },
      ],
    },
  ],
  vectorize: [
    {
      kind: "choice",
      key: "colors",
      label: "Colors",
      choices: [
        { value: "color", label: "Color" },
        { value: "bw", label: "Black & white" },
      ],
    },
    {
      kind: "choice",
      key: "detail",
      label: "Detail",
      defaultValue: "medium",
      choices: [
        { value: "simple", label: "Simple" },
        { value: "medium", label: "Medium" },
        { value: "detailed", label: "Detailed" },
      ],
      hint: "Simple gives smaller files with fewer shapes. Detailed keeps more of the picture.",
    },
  ],
};

export function defaultOptions(slug: string): ToolOptionValues {
  return Object.fromEntries(
    (FIELDS[slug] ?? []).map((field) => [field.key, field.kind === "choice" ? field.defaultValue ?? field.choices[0].value : ""]),
  );
}

export function hasOptions(slug: string) {
  return Boolean(FIELDS[slug]?.length);
}

/** The first problem with the text fields, in the words the page shows, or "" when all is well. */
export function optionsError(slug: string, values: ToolOptionValues) {
  for (const field of FIELDS[slug] ?? []) {
    if (field.kind !== "text" && field.kind !== "textarea") continue;
    const value = (values[field.key] ?? "").trim();
    if (field.required && !value) return `Fill in "${field.label}".`;
    if (value && field.minLength && value.length < field.minLength) return `"${field.label}" needs at least ${field.minLength} characters.`;
  }
  return "";
}

/** What is sent to the server: text trimmed, and empty optional fields left out. */
export function optionsForServer(values: ToolOptionValues) {
  return Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value !== ""));
}

type Props = {
  slug: string;
  values: ToolOptionValues;
  disabled?: boolean;
  onChange: (values: ToolOptionValues) => void;
};

export default function ToolOptions({ slug, values, disabled, onChange }: Props) {
  const id = useId();
  const set = (key: string, value: string) => onChange({ ...values, [key]: value });

  return (
    <>
      {(FIELDS[slug] ?? []).map((field) => {
        const fieldId = `${id}-${field.key}`;
        if (field.kind === "choice") {
          return (
            <fieldset className="tool-field" key={field.key} disabled={disabled}>
              <legend>{field.label}</legend>
              <div className="tool-choices">
                {field.choices.map((choice) => (
                  <label key={choice.value} className={`tool-choice${values[field.key] === choice.value ? " is-on" : ""}`}>
                    <input
                      type="radio"
                      name={fieldId}
                      value={choice.value}
                      checked={values[field.key] === choice.value}
                      onChange={() => set(field.key, choice.value)}
                    />
                    {choice.label}
                  </label>
                ))}
              </div>
              {field.hint && <small className="tool-hint">{field.hint}</small>}
            </fieldset>
          );
        }
        if (field.kind === "color") {
          const value = values[field.key] ?? "";
          return (
            <div className="tool-field" key={field.key}>
              <label className="tool-label" htmlFor={fieldId}>{field.label}</label>
              <div className="tool-color">
                <input
                  id={fieldId}
                  type="color"
                  value={value || "#6747d9"}
                  disabled={disabled}
                  onChange={(event) => set(field.key, event.target.value)}
                />
                <span>{value ? value.toUpperCase() : "Let the AI choose"}</span>
                {value && (
                  <button type="button" className="text-link" disabled={disabled} onClick={() => set(field.key, "")}>
                    Clear
                  </button>
                )}
              </div>
            </div>
          );
        }
        const value = values[field.key] ?? "";
        const common = {
          id: fieldId,
          value,
          placeholder: field.placeholder,
          maxLength: field.maxLength,
          required: field.required,
          disabled,
        };
        return (
          <div className="tool-field" key={field.key}>
            <label className="tool-label" htmlFor={fieldId}>{field.label}</label>
            {field.kind === "textarea" ? (
              <textarea {...common} className="tool-input is-area" rows={4} onChange={(event) => set(field.key, event.target.value)} />
            ) : (
              <input {...common} className="tool-input" type="text" onChange={(event) => set(field.key, event.target.value)} />
            )}
            {field.hint && <small className="tool-hint">{field.hint}</small>}
            <small className="tool-hint tool-count">{value.length} / {field.maxLength}</small>
          </div>
        );
      })}
    </>
  );
}
