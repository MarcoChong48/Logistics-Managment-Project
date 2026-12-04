// The scan box (MASTER 12.14, built for the Warehouse pages and shared with the Delivery pages; MASTER 19.3):
// one field for a scanned or typed code, "Check code" beside it, the answer under it in a message place, and
// "Last scans" under that. A handheld or hardware scanner types the code and presses Enter, so:
//  - the field is never switched off while a code is checked: it keeps focus and empties after each scan;
//  - a code sent while the previous one is still being checked waits in a queue and is checked next;
//  - Enter checks the code, except while an input method is still composing a character.
// The page decides what a code means (onCheck) and what the answer says (answer).

import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type Ref } from "react";
import { ScanLine } from "lucide-react";
import { cn } from "../lib/cn";
import { formatClock, isoAttribute } from "../lib/format";
import { displayCode } from "../lib/privacy";
import { useWideTables } from "../lib/useMediaQuery";
import { buttonClass, InlineMessage, StatusBadge, type MessageKind } from "./ui";

/** The scan column of the database holds at most 160 characters (picking_scan_history). */
export const SCAN_MAX_LENGTH = 160;

export interface ScanAnswer {
  kind: MessageKind;
  text: ReactNode;
}

export interface ScanRow {
  key: string;
  time: number;
  /** The text as scanned; it is shown through displayCode, so unknown texts read "[unknown code]". */
  code: string;
  result: "ACCEPTED" | "REJECTED" | "REVERSED";
}

export interface ScanBoxProps {
  /** What is scanned: "Product code", "Package code". */
  label: string;
  help: ReactNode;
  /** Checks one code; the box waits for it before it checks the next code of the queue. */
  onCheck: (code: string) => Promise<void>;
  answer: ScanAnswer | null;
  /** A control that belongs to the answer, such as "Retry the same scan" (outside the live region). */
  answerAction?: ReactNode;
  lastScans?: ScanRow[];
  /** Move focus into the field when the page opens (only on a page whose one job is scanning; never on phones). */
  focusOnOpen?: boolean;
  /** Why the box cannot be used now; the field and the button are blocked and this line says why. */
  blockedReason?: ReactNode;
  example?: string;
  /** "numeric" when the typed code is a number: a phone opens its number keypad. */
  keypad?: "text" | "numeric";
  inputRef?: Ref<HTMLInputElement>;
  /** A field id for links from a problem list. */
  id?: string;
}

export function ScanBox({ label, help, onCheck, answer, answerAction, lastScans, focusOnOpen = false, blockedReason, example = "e.g. SKU-1001", keypad = "text", inputRef, id }: ScanBoxProps) {
  const auto = useId();
  const fieldID = id ?? `${auto}-code`;
  const helpID = `${fieldID}-help`;
  const blockedID = `${fieldID}-blocked`;
  const wide = useWideTables();
  const ownRef = useRef<HTMLInputElement | null>(null);
  const [value, setValue] = useState("");
  const [checking, setChecking] = useState(false);
  const [waiting, setWaiting] = useState(0);
  const queue = useRef<string[]>([]);
  const running = useRef(false);
  const checkRef = useRef(onCheck);
  checkRef.current = onCheck;
  const blocked = Boolean(blockedReason);

  const setRefs = (node: HTMLInputElement | null) => {
    ownRef.current = node;
    if (typeof inputRef === "function") inputRef(node);
    else if (inputRef && typeof inputRef === "object") (inputRef as { current: HTMLInputElement | null }).current = node;
  };

  useEffect(() => {
    if (focusOnOpen && wide && !blocked) ownRef.current?.focus({ preventScroll: true });
    // Only when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const drain = async () => {
    if (running.current) return;
    running.current = true;
    setChecking(true);
    while (queue.current.length > 0) {
      const next = queue.current.shift()!;
      setWaiting(queue.current.length);
      try {
        await checkRef.current(next);
      } catch {
        // The page shows its own answer; a thrown error must not stop the queue.
      }
    }
    setWaiting(0);
    running.current = false;
    setChecking(false);
  };

  const send = () => {
    const code = value.trim().slice(0, SCAN_MAX_LENGTH);
    if (!code || blocked) return;
    queue.current.push(code);
    setWaiting(running.current ? queue.current.length : 0);
    setValue("");
    ownRef.current?.focus({ preventScroll: true });
    void drain();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    send();
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    // Cancel the form's own Enter first, then ignore Enter while an input method is composing.
    event.preventDefault();
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.repeat) return;
    send();
  };

  return (
    <div className="flex flex-col">
      <form onSubmit={submit} noValidate className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <label htmlFor={fieldID} className="text-label font-semibold text-ink">
            {label}
          </label>
          {/* Beside the label, so a check never moves the answer or the help line. */}
          <span className="text-small tabular text-ink-muted" aria-hidden={!checking}>
            {checking ? (waiting > 0 ? `Checking… ${waiting === 1 ? "1 more code waits" : `${waiting} more codes wait`}` : "Checking…") : ""}
          </span>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <ScanLine aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-muted" />
            <input
              ref={setRefs}
              id={fieldID}
              name="scanned-code"
              type="text"
              inputMode={keypad}
              enterKeyHint="go"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={SCAN_MAX_LENGTH}
              placeholder={example}
              value={value}
              readOnly={blocked}
              aria-disabled={blocked || undefined}
              aria-describedby={[helpID, blocked ? blockedID : null].filter(Boolean).join(" ")}
              onChange={(event) => setValue(event.target.value)}
              onKeyDown={keyDown}
              translate="no"
              className={cn(
                "h-12 w-full rounded-control border pl-11 pr-3 font-mono text-[17px] tracking-[0.02em] placeholder:font-sans placeholder:tracking-normal placeholder:text-ink-subtle",
                // the blocked look replaces the normal one (cn() does not let a later class win, MASTER 17.3)
                blocked ? "cursor-not-allowed border-line bg-sand text-ink-muted" : "border-field-line bg-surface text-ink hover:border-ink-muted",
              )}
            />
          </div>
          <button
            type="submit"
            aria-disabled={blocked || undefined}
            aria-describedby={blocked ? blockedID : undefined}
            onClick={(event) => {
              if (blocked) event.preventDefault();
            }}
            className={buttonClass("secondary", false, "min-h-12 shrink-0 pointer-coarse:min-h-12 sm:w-auto")}
          >
            <ScanLine aria-hidden="true" className="size-4" />
            <span>Check code</span>
          </button>
        </div>
        <p id={helpID} className="text-small text-ink-muted">
          {help}
        </p>
        {blocked && (
          <p id={blockedID} className="text-small font-semibold text-ink-muted">
            {blockedReason}
          </p>
        )}
      </form>

      {/* Always in the page, so each answer is read out; it takes no room while empty. */}
      <div aria-live="polite" aria-atomic="true">
        {answer && (
          <InlineMessage kind={answer.kind} className="mt-2">
            {answer.text}
          </InlineMessage>
        )}
      </div>
      {answerAction && <div className="mt-3 flex flex-wrap gap-2">{answerAction}</div>}

      {lastScans && (
        <div className="mt-3">
          <LastScans rows={lastScans} />
        </div>
      )}
    </div>
  );
}

/** "Last scans" (MASTER 12.14): up to five, newest first, with the time, the code and the result. A page can place
 * it apart from the scan box (the picking task shows it under the items). */
export function LastScans({ rows, framed = true }: { rows: ScanRow[]; framed?: boolean }) {
  const id = useId();
  const shown = rows.slice(0, 5);
  const list =
    shown.length === 0 ? (
      <p className="px-3.5 py-3 text-small text-ink-muted">No scans yet.</p>
    ) : (
      <ul aria-labelledby={framed ? `${id}-title` : undefined} aria-label={framed ? undefined : "Last scans"} className="divide-y divide-line">
        {shown.map((row) => (
          <li key={row.key} className="flex min-h-11 items-center gap-3 px-4 py-2 md:px-5">
            <time dateTime={isoAttribute(row.time)} className="w-12 shrink-0 text-small tabular text-ink-muted">
              {formatClock(row.time)}
            </time>
            <span translate="no" className="min-w-0 flex-1 font-mono text-[14px] [overflow-wrap:anywhere]">
              {displayCode(row.code)}
            </span>
            <StatusBadge word={row.result} />
          </li>
        ))}
      </ul>
    );
  if (!framed) return list;
  return (
    <div className="overflow-hidden rounded-[12px] border border-line">
      <div className="flex items-center gap-2 border-b border-line bg-sunken px-3.5 py-2">
        <h3 id={`${id}-title`} className="text-part-title font-[650]">
          Last scans
        </h3>
      </div>
      {list}
    </div>
  );
}
