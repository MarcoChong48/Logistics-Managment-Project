// The stock numbers of a product as the sum they are (MASTER 19.3): "12 physical, minus 4 reserved, is 8 available". With a
// shortfall the sum turns round, so that it stays true: "4 reserved, minus 2 physical, is 2 short".

import { Fragment } from "react";

function sumOf(physical: number, reserved: number): Array<[sign: string, units: number, word: string]> {
  return reserved > physical
    ? [["", reserved, "reserved"], ["minus", physical, "physical"], ["is", reserved - physical, "short"]]
    : [["", physical, "physical"], ["minus", reserved, "reserved"], ["is", physical - reserved, "available"]];
}

export function StockSum({ physical, reserved }: { physical: number; reserved: number }) {
  return (
    <p className="flex flex-wrap items-start gap-x-5 gap-y-3">
      {sumOf(physical, reserved).map(([sign, units, word], index) => (
        <Fragment key={word}>
          {sign && <span className="pt-2.5 text-ink-muted">{sign} </span>}
          <span>
            <span className="block text-big-number font-bold tabular">{units.toLocaleString("en")} </span>
            <span className={index === 2 ? "block font-bold" : "block text-ink-muted"}>{word} </span>
          </span>
        </Fragment>
      ))}
    </p>
  );
}

/** The same sum in one line, for the stock windows: "12 physical, minus 4 reserved, is 8 available". */
export const stockSumText = (physical: number, reserved: number) =>
  sumOf(physical, reserved).map(([sign, units, word]) => `${sign} ${units.toLocaleString("en")} ${word}`.trim()).join(", ");
