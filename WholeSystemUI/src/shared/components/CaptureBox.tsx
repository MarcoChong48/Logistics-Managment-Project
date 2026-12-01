// The capture box (MASTER 12.15, built for the Delivery pages; MASTER 19.4): the place where photo or signature
// proof appears. A sunken box with a muted line while it is empty and the buttons that capture; after capture the
// picture fills the box whole (never cropped) with "Take again" and "Remove". A photo comes from a hidden file input
// (with capture="environment" a phone opens its back camera; "Choose a file" picks a saved picture); a signature is
// drawn in the signature window. Drawing needs a pointer, so the page always offers the photo as the other way
// (WCAG 2.5.7). The page decides what a capture means (onCapture) and shows the refusal in `error`.

import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Camera, FileImage, Loader2, PenLine, RotateCcw, Trash2 } from "lucide-react";
import { cn } from "../lib/cn";
import { formatClock, isoAttribute } from "../lib/format";
import { Dialog } from "./Dialog";
import { Button } from "./ui";

export interface CapturedImage {
  url: string;
  time: number;
}

export interface CaptureBoxProps {
  kind: "photo" | "signature";
  /** "Delivery photo", "Recipient signature". */
  label: string;
  image: CapturedImage | null;
  /** Saving the capture: the box shows "Saving…" with a spinner. */
  busy?: boolean;
  /** A refusal of the capture (wrong file type, too large, refused by the backend). */
  error?: string | null;
  /** Why the box cannot be used now (another change must be retried first). */
  blockedReason?: string | null;
  onCapture: (file: File) => void;
  onRemove: () => void;
  /** The help line under the label ("JPEG or PNG, up to 5 MB."). */
  help?: string;
}

export function CaptureBox({ kind, label, image, busy = false, error, blockedReason, onCapture, onRemove, help }: CaptureBoxProps) {
  const id = useId();
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [drawing, setDrawing] = useState(false);
  const blocked = Boolean(blockedReason) || busy;
  const describedBy = [help ? `${id}-help` : null, error ? `${id}-error` : null, blockedReason ? `${id}-blocked` : null].filter(Boolean).join(" ") || undefined;
  const noun = kind === "photo" ? "photo" : "signature";

  const take = () => {
    if (kind === "photo") cameraRef.current?.click();
    else setDrawing(true);
  };
  const picked = (input: HTMLInputElement | null) => {
    const file = input?.files?.[0];
    if (input) input.value = "";
    if (file) onCapture(file);
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5" role="group" aria-labelledby={`${id}-label`}>
      <p id={`${id}-label`} className="text-label font-semibold text-ink">
        {label}
      </p>
      {help && (
        <p id={`${id}-help`} className="-mt-1 text-small text-ink-muted">
          {help}
        </p>
      )}
      <div className={cn("relative flex min-h-[160px] flex-col items-center justify-center gap-3 rounded-control border border-field-line bg-sunken p-4 text-center", image && "bg-surface")}>
        {image ? (
          <>
            <img src={image.url} alt={`${kind === "photo" ? "Delivery photo" : "Recipient signature"} saved at ${formatClock(image.time)}`} width={400} height={300} className="h-auto max-h-[260px] w-full object-contain" />
            <p className="text-small text-ink-muted">
              Saved{" "}
              <time dateTime={isoAttribute(image.time)} className="tabular">
                {formatClock(image.time)}
              </time>
            </p>
          </>
        ) : (
          <p className="text-body text-ink-muted">{busy ? "Saving…" : kind === "photo" ? "No photo yet" : "No signature yet"}</p>
        )}
        {busy && (
          <span className="absolute right-3 top-3 text-ink-muted" aria-hidden="true">
            <Loader2 className="size-5 lms-spin" />
          </span>
        )}
        <div className="flex w-full flex-wrap justify-center gap-2 max-sm:flex-col">
          {image ? (
            <>
              <Button icon={<RotateCcw aria-hidden="true" className="size-4" />} onClick={take} blocked={blocked} aria-describedby={describedBy} busy={busy} busyText="Saving…">
                Take again
              </Button>
              <Button level="quiet" icon={<Trash2 aria-hidden="true" className="size-4" />} onClick={onRemove} blocked={blocked} aria-label={`Remove from this delivery: the ${noun}`}>
                Remove from this delivery
              </Button>
            </>
          ) : kind === "photo" ? (
            <>
              <Button icon={<Camera aria-hidden="true" className="size-4" />} onClick={take} blocked={blocked} aria-describedby={describedBy} busy={busy} busyText="Saving…">
                Take photo
              </Button>
              <Button level="quiet" icon={<FileImage aria-hidden="true" className="size-4" />} onClick={() => fileRef.current?.click()} blocked={blocked} aria-describedby={describedBy}>
                Choose a file
              </Button>
            </>
          ) : (
            <Button icon={<PenLine aria-hidden="true" className="size-4" />} onClick={take} blocked={blocked} aria-describedby={describedBy} busy={busy} busyText="Saving…">
              Add signature
            </Button>
          )}
        </div>
        {kind === "photo" && (
          <>
            <input ref={cameraRef} type="file" accept="image/jpeg,image/png" capture="environment" hidden tabIndex={-1} aria-label={`Take the ${label.toLowerCase()}`} data-capture="camera" onChange={(e) => picked(e.currentTarget)} />
            <input ref={fileRef} type="file" accept="image/jpeg,image/png" hidden tabIndex={-1} aria-label={`Choose the ${label.toLowerCase()}`} data-capture="file" onChange={(e) => picked(e.currentTarget)} />
          </>
        )}
      </div>
      {blockedReason && (
        <p id={`${id}-blocked`} className="text-small font-semibold text-ink-muted">
          {blockedReason}
        </p>
      )}
      <div aria-live="polite">
        {error && (
          <p id={`${id}-error`} className="text-small font-semibold text-danger">
            {error}
          </p>
        )}
      </div>
      {drawing && (
        <SignatureWindow
          onClose={() => setDrawing(false)}
          onSave={(file) => {
            setDrawing(false);
            onCapture(file);
          }}
        />
      )}
    </div>
  );
}

type Stroke = Array<{ x: number; y: number }>;

/** The signature window (MASTER 19.4): a drawing area for a finger, a pen or a mouse, "Clear" and "Save signature". */
export function SignatureWindow({ onClose, onSave }: { onClose: () => void; onSave: (file: File) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const active = useRef<{ pointer: number; stroke: Stroke } | null>(null);
  const [hasInk, setHasInk] = useState(false);
  const requirementID = useId();

  const draw = () => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const scale = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * scale));
    canvas.height = Math.max(1, Math.round(rect.height * scale));
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.lineWidth = 2.6 * scale;
    context.lineCap = "round";
    context.lineJoin = "round";
    context.strokeStyle = "#24201c";
    for (const points of strokes.current) {
      if (points.length < 2) continue;
      context.beginPath();
      context.moveTo(points[0].x * canvas.width, points[0].y * canvas.height);
      for (const point of points.slice(1)) context.lineTo(point.x * canvas.width, point.y * canvas.height);
      context.stroke();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    draw();
    return () => observer.disconnect();
  }, []);

  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.max(0, Math.min(1, value));
    return { x: clamp((event.clientX - rect.left) / rect.width), y: clamp((event.clientY - rect.top) / rect.height) };
  };

  const save = () => {
    canvasRef.current?.toBlob((blob) => {
      if (blob) onSave(new File([blob], "recipient-signature.png", { type: "image/png" }));
    }, "image/png");
  };

  return (
    <Dialog
      title="Add the recipient’s signature"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button level="main" disabled={!hasInk} onClick={save} aria-describedby={!hasInk ? requirementID : undefined}>
            Save signature
          </Button>
        </>
      }
    >
      <p>Ask the recipient to sign with a finger.</p>
      <div>
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="Signature drawing area"
          className="block h-[min(42dvh,320px)] min-h-[200px] w-full cursor-crosshair touch-none rounded-control border border-field-line bg-surface"
          onPointerDown={(event) => {
            if (active.current || (event.pointerType === "mouse" && event.button !== 0)) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            const stroke = [point(event)];
            strokes.current.push(stroke);
            active.current = { pointer: event.pointerId, stroke };
          }}
          onPointerMove={(event) => {
            if (active.current?.pointer !== event.pointerId) return;
            active.current.stroke.push(point(event));
            draw();
            if (!hasInk && active.current.stroke.length > 1) setHasInk(true);
          }}
          onPointerUp={(event) => {
            if (active.current?.pointer === event.pointerId) active.current = null;
          }}
          onPointerCancel={() => (active.current = null)}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <p className="text-small text-ink-muted">Can’t sign here? Take a photo of the signed delivery note instead.</p>
          <Button
            small
            level="quiet"
            className="-mx-2 shrink-0"
            disabled={!hasInk}
            onClick={() => {
              strokes.current = [];
              setHasInk(false);
              draw();
            }}
          >
            Clear
          </Button>
        </div>
      </div>
      {!hasInk && (
        <p id={requirementID} className="text-small text-ink-muted">
          Draw the signature to continue.
        </p>
      )}
    </Dialog>
  );
}
