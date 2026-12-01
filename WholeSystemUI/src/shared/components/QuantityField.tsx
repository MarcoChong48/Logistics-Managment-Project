// The quantity field in a row (MASTER 12.16): a number field 96 px wide in a table (full width on a card),
// the number right-aligned and tabular, its limit as a help line, the error under its row.

import { AlertTriangle } from "lucide-react";
import { inputClass } from "./form";
import { cn } from "../lib/cn";

export function QuantityField({
  id,
  rowName,
  value,
  onChange,
  max,
  error,
  full = false,
  disabled = false,
}: {
  id: string;
  /** The thing of the row, for the field's name: "Quantity of Stoneware mug, 350 ml, oat". */
  rowName: string;
  value: string;
  onChange: (value: string) => void;
  max: number;
  error?: string | null;
  /** Full width (on a phone card). */
  full?: boolean;
  disabled?: boolean;
}) {
  const helpID = `${id}-help`;
  const errorID = `${id}-error`;
  return (
    <div className={cn("flex flex-col gap-1", full ? "w-full" : "w-24")}>
      <label htmlFor={id} className="sr-only">
        Quantity of {rowName}
      </label>
      <input
        id={id}
        name={id}
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value.replace(/[^\d]/g, "").slice(0, 9))}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${helpID} ${errorID}` : helpID}
        className={cn(inputClass, "text-right tabular", full ? "w-full" : "w-24")}
      />
      <p id={helpID} className="text-small tabular text-ink-muted">
        Up to {max.toLocaleString("en")}
      </p>
      {error && (
        <p id={errorID} className="flex items-start gap-1.5 text-small font-semibold text-danger">
          <AlertTriangle aria-hidden="true" className="mt-px size-4 shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
