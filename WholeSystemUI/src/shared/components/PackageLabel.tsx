// The label on a packed box (MASTER 19.3): the QR of the package code, and the package ID as the largest text, because people
// read it from a shelf. printLabel() prints it alone.

import { QRLabel } from "./QRLabel";

export function PackageLabel({ packageID, packageCode, orderReference }: { packageID: string; packageCode: string; orderReference: string }) {
  return (
    <QRLabel payload={packageCode}>
      <p className="flex flex-col items-center">
        <span className="text-label font-semibold">Package ID </span>
        <span className="text-big-number font-bold tabular">{packageID} </span>
        <span>Order {orderReference}</span>
      </p>
    </QRLabel>
  );
}
