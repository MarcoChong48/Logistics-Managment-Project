// Claiming a pickup list by its QR (MASTER 19.4): the list's code, scanned with the camera, a handheld scanner or typed.
// On a touch screen the camera comes first, full width; with a mouse the field comes first (a hardware scanner types
// into it). Used on Pickup and on a list that waits for its claim, so the driver claims it where they stand.

import { useEffect, useRef, useState, type Ref } from "react";
import { Camera } from "lucide-react";
import { Button, ButtonLink } from "../../shared/components/ui";
import { ScanBox, type ScanAnswer } from "../../shared/components/ScanBox";
import { CameraScanWindow } from "../../shared/components/CameraScanWindow";
import { claimList, readWorkspace } from "../api/delivery";
import { listName, normaliseCode, PICKUP_UNAVAILABLE } from "../lib/words";
import { anyPending, usePendingChange } from "../lib/usePendingChange";
import { useTouchScreen } from "../lib/useTouch";
import { LostAnswer } from "./LostAnswer";

export function ClaimBox({ openCamera = false, focusField = false, showLink = true, fieldRef, unavailable = false }: { openCamera?: boolean; focusField?: boolean; showLink?: boolean; fieldRef?: Ref<HTMLInputElement>; unavailable?: boolean }) {
  const touch = useTouchScreen();
  const claim = usePendingChange("claim");
  const [answer, setAnswer] = useState<ScanAnswer | null>(null);
  const [claimed, setClaimed] = useState<string | null>(null);
  const [camera, setCamera] = useState(false);
  const ownRef = useRef<HTMLInputElement | null>(null);

  // "Claim pickup list N" on the Overview leads here: the camera on a touch screen, the field with a mouse.
  useEffect(() => {
    if (unavailable) return;
    if (openCamera && touch) setCamera(true);
    else if (focusField || openCamera) {
      ownRef.current?.scrollIntoView({ block: "center" });
      ownRef.current?.focus({ preventScroll: true });
    }
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setRefs = (node: HTMLInputElement | null) => {
    ownRef.current = node;
    if (typeof fieldRef === "function") fieldRef(node);
    else if (fieldRef && typeof fieldRef === "object") (fieldRef as { current: HTMLInputElement | null }).current = node;
  };

  const check = async (raw: string) => {
    if (unavailable || anyPending()) return;
    const code = normaliseCode(raw);
    setClaimed(null);
    setAnswer({ kind: "information", text: "Checking the list code…" });
    await claim.run({
      what: "the claim of this pickup list",
      retryLabel: "Retry the same claim",
      send: (id) => claimList(code, id),
      after: async (result) => {
        if (result.ok) {
          const fresh = await readWorkspace();
          const list = fresh.data?.pickupLists.find((l) => l.qrCode === code);
          const name = list ? listName(list.id) : "The pickup list";
          setClaimed(list?.id ?? null);
          setAnswer({ kind: "success", text: result.message.startsWith("Your pickup list") ? `${name} is already yours. Continue collecting its packages.` : `${name} is yours. Scan each package as it goes into your vehicle.` });
        } else if (result.status === 404) setAnswer({ kind: "error", text: "That code is not a pickup list. Check the QR on the list and scan again." });
        else if (result.status === 403) setAnswer({ kind: "error", text: "This pickup list is not assigned to you. Ask the warehouse which list is yours." });
        else if (result.status === 409) setAnswer({ kind: "error", text: "This pickup list is closed. Ask the warehouse which list is yours now." });
        else setAnswer({ kind: "error", text: result.message });
      },
    });
  };

  const blockedReason = unavailable ? PICKUP_UNAVAILABLE : claim.pending ? "Retry the last claim first." : anyPending() ? "Retry the last change first." : undefined;
  const cameraButton = (
    <Button level={touch ? "main" : "secondary"} className={touch ? "w-full" : "self-start"} icon={<Camera aria-hidden="true" className="size-4" />} onClick={() => setCamera(true)} blocked={Boolean(blockedReason || claim.pending)}>
      Scan with camera
    </Button>
  );

  return (
    <div className="flex flex-col gap-4">
      {touch && cameraButton}
      <ScanBox
        id="listCode"
        label="List code"
        help={touch ? "Or type the code printed under the QR on the pickup list." : "Scan the QR on the pickup list at the warehouse, or type its code."}
        example="e.g. PL-3f2a…"
        inputRef={setRefs}
        onCheck={check}
        answer={claim.pending ? null : answer}
        blockedReason={blockedReason}
        answerAction={
          claim.pending ? (
            <LostAnswer pending={claim.pending} onRetry={claim.retry} className="w-full" />
          ) : claimed && showLink ? (
            <ButtonLink to={`/delivery/pickup/${claimed}`}>Collect packages on {listName(claimed).toLowerCase()}</ButtonLink>
          ) : undefined
        }
      />
      {!touch && cameraButton}
      {camera && !unavailable && (
        <CameraScanWindow
          title="Scan the list QR"
          returnFocus={() => ownRef.current}
          onClose={() => setCamera(false)}
          onCode={(code) => void check(code)}
        />
      )}
    </div>
  );
}
