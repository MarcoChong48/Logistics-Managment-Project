// The QR label (MASTER 12.13, copied from AdminWebApp/src/components/QRLabel.tsx and extended for the Warehouse
// pages, MASTER 19.3): a real QR code that holds exactly the stored code (an order reference, a package code), the code under it and one line on what it is. The QR window shows the label large with
// "Print label", which prints only the label. The QR library loads only when a label is shown.

import { useEffect, useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import { Dialog } from "./Dialog";
import { Button } from "./ui";
import { cn } from "../lib/cn";

/** `children` take the place of the title and the caption (the package label). */
export function QRLabel({ payload, title, caption, size = "large", children }: { payload: string; title?: string; caption?: string; size?: "large" | "small"; children?: ReactNode }) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((QRCode) => QRCode.toString(payload, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#24201c", light: "#ffffff" } }))
      .then((text) => {
        if (alive) setSvg(text);
      });
    return () => {
      alive = false;
    };
  }, [payload]);
  const long = payload.length > 18;
  return (
    <div className="lms-print-area">
      <div className={cn("mx-auto flex w-full flex-col items-center gap-2.5 rounded-card border-2 border-ink text-center", size === "large" ? "max-w-[320px] px-6 py-6" : "max-w-[240px] px-4 py-4")}>
        <div role="img" aria-label={`QR code that holds ${payload}`} className={cn("[&>svg]:size-full", size === "large" ? "size-44" : "size-32")} dangerouslySetInnerHTML={{ __html: svg }} />
        {children ?? (
          <>
            <p className="text-[20px] font-bold leading-7">{title}</p>
            {caption && <p className="text-body">{caption}</p>}
          </>
        )}
        <p translate="no" className={cn("max-w-full font-mono text-ink-muted [overflow-wrap:anywhere]", long ? "text-[12.5px] leading-4" : "text-[14px] leading-5")}>
          {payload}
        </p>
      </div>
    </div>
  );
}

/** Prints only the label (`lms-print-label` of the base styles). */
export function printLabel() {
  const root = document.documentElement;
  root.classList.add("lms-print-label");
  const cleanUp = () => {
    root.classList.remove("lms-print-label");
    window.removeEventListener("afterprint", cleanUp);
  };
  window.addEventListener("afterprint", cleanUp);
  window.print();
}

export function QRWindow({ heading, payload, title, caption, note, onClose }: { heading: string; payload: string; title: string; caption?: string; note?: string; onClose: () => void }) {
  return (
    <Dialog
      title={heading}
      onClose={onClose}
      footer={
        <>
          <Button icon={<Printer aria-hidden="true" className="size-4" />} onClick={printLabel}>
            Print label
          </Button>
          <Button level="main" onClick={onClose}>
            Close
          </Button>
        </>
      }
    >
      <QRLabel payload={payload} title={title} caption={caption} />
      {note && <p className="text-small text-ink-muted">{note}</p>}
    </Dialog>
  );
}
