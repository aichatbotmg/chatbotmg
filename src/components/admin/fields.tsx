import { fieldValue, type FieldDef } from "@/features/admin/knowledge-tables";
import { cn } from "@/lib/utils/cn";

import { input } from "./ui";

const WIDTH = {
  full: "sm:col-span-6",
  half: "sm:col-span-3",
  third: "sm:col-span-2",
} as const;

const label = (v: string) => v.replace(/_/g, " ");

/** Renders the inputs of a knowledge table form from its field definitions. */
export function Fields({
  fields,
  row,
  unitOptions,
  disabled = false,
}: {
  fields: readonly FieldDef[];
  row: Record<string, unknown> | null;
  unitOptions?: { id: string; label: string }[];
  disabled?: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
      {fields.map((f) => {
        const value = fieldValue(f, row);
        const common = { name: f.name, disabled, required: f.required };
        let control;
        switch (f.type) {
          case "textarea":
            control = <textarea {...common} defaultValue={value} rows={3} className={input} />;
            break;
          case "markdown":
            control = (
              <textarea
                {...common}
                defaultValue={value}
                rows={f.name === "content_md" ? 14 : 4}
                className={cn(input, "font-mono text-xs leading-relaxed")}
              />
            );
            break;
          case "select":
            control = (
              <select {...common} defaultValue={value} className={input}>
                {f.required ? null : <option value="">—</option>}
                {f.options?.map((o) => (
                  <option key={o} value={o}>
                    {label(o)}
                  </option>
                ))}
              </select>
            );
            break;
          case "unit_ref":
            control = (
              <select {...common} defaultValue={value} className={input}>
                <option value="">All units</option>
                {unitOptions?.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.label}
                  </option>
                ))}
              </select>
            );
            break;
          case "number":
          case "int":
            control = (
              <input
                {...common}
                defaultValue={value}
                inputMode="decimal"
                className={cn(input, "tabular-nums")}
              />
            );
            break;
          case "date":
            control = <input {...common} type="date" defaultValue={value} className={input} />;
            break;
          case "datetime":
            control = (
              <input {...common} type="datetime-local" defaultValue={value} className={input} />
            );
            break;
          case "url":
            control = (
              <input
                {...common}
                type="url"
                placeholder="https://"
                defaultValue={value}
                className={input}
              />
            );
            break;
          default:
            control = <input {...common} defaultValue={value} className={input} />;
        }
        return (
          <label key={f.name} className={cn("block", WIDTH[f.width ?? "third"])}>
            <span className="mb-1 block text-xs font-medium text-gray-700">
              {f.label}
              {f.required ? <span className="text-red-600"> *</span> : null}
            </span>
            {control}
            {f.help ? (
              <span className="mt-0.5 block text-[11px] text-gray-500">{f.help}</span>
            ) : null}
          </label>
        );
      })}
    </div>
  );
}

/** Compact display of a cell value in row lists. */
export function cellText(f: FieldDef, row: Record<string, unknown>, units?: Map<string, string>) {
  const v = row[f.name];
  if (v === null || v === undefined || v === "") return f.type === "unit_ref" ? "All units" : "—";
  if (f.type === "unit_ref") return units?.get(String(v)) ?? "(unit)";
  if (Array.isArray(v)) return v.join(", ");
  if (v instanceof Date)
    return f.type === "date"
      ? v.toISOString().slice(0, 10)
      : v.toISOString().slice(0, 16).replace("T", " ");
  if (f.type === "number" && typeof v === "string" && f.name.includes("price"))
    return `₹${new Intl.NumberFormat("en-IN").format(Number(v))}`;
  const s = String(v);
  const text = f.type === "select" ? label(s) : s;
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}
