"use client";

export type ToolOptionValues = Record<string, string>;

type Choice = { value: string; label: string };
type OptionField = { key: string; label: string; choices: Choice[]; defaultValue?: string; hint?: string };

/** The options each tool shows. The default is defaultValue, or else the first choice. */
const FIELDS: Record<string, OptionField[]> = {
  vectorize: [
    {
      key: "colors",
      label: "Colors",
      choices: [
        { value: "color", label: "Color" },
        { value: "bw", label: "Black & white" },
      ],
    },
    {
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
  const fields = FIELDS[slug] ?? [];
  return Object.fromEntries(fields.map((field) => [field.key, field.defaultValue ?? field.choices[0].value]));
}

export function hasOptions(slug: string) {
  return Boolean(FIELDS[slug]?.length);
}

type Props = {
  slug: string;
  values: ToolOptionValues;
  disabled?: boolean;
  onChange: (values: ToolOptionValues) => void;
};

export default function ToolOptions({ slug, values, disabled, onChange }: Props) {
  return (
    <>
      {(FIELDS[slug] ?? []).map((field) => (
        <fieldset className="tool-field" key={field.key} disabled={disabled}>
          <legend>{field.label}</legend>
          <div className="tool-choices">
            {field.choices.map((choice) => (
              <label key={choice.value} className={`tool-choice${values[field.key] === choice.value ? " is-on" : ""}`}>
                <input
                  type="radio"
                  name={`${slug}-${field.key}`}
                  value={choice.value}
                  checked={values[field.key] === choice.value}
                  onChange={() => onChange({ ...values, [field.key]: choice.value })}
                />
                {choice.label}
              </label>
            ))}
          </div>
          {field.hint && <small className="tool-hint">{field.hint}</small>}
        </fieldset>
      ))}
    </>
  );
}
