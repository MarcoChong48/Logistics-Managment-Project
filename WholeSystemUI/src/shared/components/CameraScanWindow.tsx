// The camera scan window (MASTER 19.4): "Scan with camera" opens it; the back camera's picture shows with a square
// guide, and a QR code read is sent to the same check as a typed code. The camera starts only when the window opens and
// stops when it closes. Without a camera, or when the person refuses it, the window says so and offers the way back to
// typing. The decoder is the browser's BarcodeDetector where it exists, else ZXing (@zxing/browser), loaded only when the
// window opens. The window stays open for the next code: it checks one at a time, shows each answer and the progress the
// page passes in, ignores the same code for 2.5 seconds, and closes with "Done scanning".

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Keyboard } from "lucide-react";
import { Dialog } from "./Dialog";
import { Button, InlineMessage } from "./ui";

type CameraState = "starting" | "scanning" | "unavailable";

interface DetectorLike {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
}

const REPEAT_PAUSE_MS = 2500;

export function CameraScanWindow({
  title = "Scan the QR code",
  hint,
  onCode,
  onClose,
  field,
  status,
}: {
  title?: string;
  /** What to point the camera at, or that nothing is left to scan. */
  hint: string;
  /** Checks one code; the camera waits for it before it reads the next code. */
  onCode: (code: string) => Promise<void>;
  onClose: () => void;
  /** The scan field: the keyboard goes there after "Type the code instead". Any other way out leaves a phone's keyboard closed. */
  field: () => HTMLElement | null;
  /** The latest answer and the progress, shown under the picture. */
  status: ReactNode;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const typing = useRef(false);
  const [state, setState] = useState<CameraState>("starting");
  const [checking, setChecking] = useState(false);
  const codeRef = useRef(onCode);
  codeRef.current = onCode;

  useEffect(() => {
    let closed = false;
    let busy = false;
    let last = { code: "", time: 0 };
    let stop = () => undefined as void;
    const found = async (code: string) => {
      if (closed || busy) return;
      const time = Date.now();
      if (code === last.code && time - last.time < REPEAT_PAUSE_MS) return;
      last = { code, time };
      busy = true;
      setChecking(true);
      try {
        await codeRef.current(code);
      } finally {
        busy = false;
        last = { code, time: Date.now() };
        if (!closed) setChecking(false);
      }
    };
    const constraints: MediaStreamConstraints = { video: { facingMode: { ideal: "environment" } }, audio: false };
    void (async () => {
      try {
        const video = videoRef.current;
        if (!video || !navigator.mediaDevices?.getUserMedia) throw new Error("No camera in this browser.");
        const Detector = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => DetectorLike }).BarcodeDetector;
        if (Detector) {
          const stream = await navigator.mediaDevices.getUserMedia(constraints);
          if (closed) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          video.srcObject = stream;
          await video.play();
          const detector = new Detector({ formats: ["qr_code"] });
          let timer = 0;
          stop = () => {
            window.clearTimeout(timer);
            stream.getTracks().forEach((track) => track.stop());
          };
          const tick = async () => {
            if (closed) return;
            try {
              const codes = await detector.detect(video);
              if (codes[0]?.rawValue) await found(codes[0].rawValue);
            } catch {
              // A frame that cannot be read yet; try the next one.
            }
            if (!closed) timer = window.setTimeout(tick, 250);
          };
          setState("scanning");
          void tick();
        } else {
          const { BrowserQRCodeReader } = await import("@zxing/browser");
          if (closed) return;
          const reader = new BrowserQRCodeReader();
          const controls = await reader.decodeFromConstraints(constraints, video, (result) => {
            if (result) void found(result.getText());
          });
          stop = () => controls.stop();
          if (closed) controls.stop();
          else setState("scanning");
        }
      } catch {
        if (!closed) setState("unavailable");
      }
    })();
    return () => {
      closed = true;
      stop();
      const video = videoRef.current;
      const stream = video?.srcObject as MediaStream | null;
      stream?.getTracks().forEach((track) => track.stop());
      if (video) video.srcObject = null;
    };
    // The camera starts once per opening.
  }, []);

  return (
    <Dialog
      title={title}
      onClose={onClose}
      returnFocus={() => (typing.current ? field() : null)}
      footer={
        <>
          <Button
            icon={<Keyboard aria-hidden="true" className="size-4" />}
            onClick={() => {
              typing.current = true;
              onClose();
            }}
          >
            Type the code instead
          </Button>
          {state !== "unavailable" && (
            <Button level="main" onClick={onClose}>
              Done scanning
            </Button>
          )}
        </>
      }
    >
      <div className="relative overflow-hidden rounded-control bg-ink" hidden={state === "unavailable"}>
        <video ref={videoRef} muted playsInline aria-label="Camera picture" className="block aspect-[4/3] w-full object-cover" />
        <span aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 size-[58%] max-h-[80%] -translate-x-1/2 -translate-y-1/2 rounded-card border-2 border-apricot" />
      </div>
      <div aria-live="polite">
        {state === "starting" && <p className="text-ink-muted">Starting the camera…</p>}
        {state === "scanning" && <p>{checking ? "Checking the code…" : hint}</p>}
        {state === "unavailable" && (
          <InlineMessage kind="information">The camera cannot be used here. Allow the camera for this site in the browser’s settings, or type the code instead.</InlineMessage>
        )}
      </div>
      {state !== "unavailable" && (
        <div aria-live="polite" aria-atomic="true">
          {status}
        </div>
      )}
    </Dialog>
  );
}
