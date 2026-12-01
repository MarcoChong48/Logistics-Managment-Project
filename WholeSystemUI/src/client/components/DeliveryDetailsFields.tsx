// The three delivery fields (recipient name, contact phone, full delivery address), used by Place an order,
// Account settings and the window "Change delivery details". Labels and rules: client/api/rules.ts.

import type { Ref } from "react";
import { TextAreaField, TextField } from "../../shared/components/form";
import { LIMITS, type DeliveryField } from "../api/rules";

export type DeliveryValues = Record<DeliveryField, string>;
export type DeliveryErrors = Partial<Record<DeliveryField, string | null>>;

export function DeliveryDetailsFields({
  idPrefix,
  values,
  errors,
  onChange,
  optional = false,
  disabled = false,
  firstRef,
}: {
  idPrefix: string;
  values: DeliveryValues;
  errors: DeliveryErrors;
  onChange: (field: DeliveryField, value: string) => void;
  optional?: boolean;
  disabled?: boolean;
  firstRef?: Ref<HTMLInputElement>;
}) {
  return (
    <div className="grid gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id={`${idPrefix}RecipientName`}
          inputRef={firstRef}
          label="Recipient name"
          optional={optional}
          value={values.recipientName}
          onChange={(v) => onChange("recipientName", v)}
          error={errors.recipientName}
          maxLength={LIMITS.recipientName * 2}
          autoComplete="off"
          disabled={disabled}
          placeholder="e.g. Mei Lam"
        />
        <TextField
          id={`${idPrefix}ContactPhone`}
          label="Contact phone"
          optional={optional}
          type="tel"
          inputMode="tel"
          value={values.contactPhone}
          onChange={(v) => onChange("contactPhone", v)}
          error={errors.contactPhone}
          help="7 to 15 digits."
          maxLength={LIMITS.contactPhone * 2}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          placeholder="e.g. 5550 1234"
        />
      </div>
      <TextAreaField
        id={`${idPrefix}DeliveryAddress`}
        label="Full delivery address"
        optional={optional}
        rows={3}
        value={values.deliveryAddress}
        onChange={(v) => onChange("deliveryAddress", v)}
        error={errors.deliveryAddress}
        help="Flat, floor, building and street."
        maxLength={LIMITS.deliveryAddress * 2}
        disabled={disabled}
      />
    </div>
  );
}
