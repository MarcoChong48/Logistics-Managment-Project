// Account settings (DESIGN_PLAN_CLIENT 4.7). Keeps the functions of the current page: account facts, the saved
// delivery details (save all three, an empty field clears it, reload what is saved), and Change password.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { KeyRound, RotateCcw } from "lucide-react";
import { Button, ButtonLink, FactList, MessagePlace, Note, PageHeader, Slip, SlipBody, SlipHeader } from "../../shared/components/ui";
import { useToast } from "../../shared/components/Toast";
import { changePasswordLink, LMS_LIVE } from "../../shared/liveMode";
import { useLoad } from "../../shared/lib/useLoad";
import { useFocusFirstInvalid } from "../../shared/lib/useFocusFirstInvalid";
import { formatDate } from "../../shared/lib/format";
import { readClientAccount, saveDeliveryDefaults } from "../api/client";
import { deliveryFieldProblem, type DeliveryField } from "../api/rules";
import type { DeliveryDefaults } from "../api/types";
import { DeliveryDetailsFields, type DeliveryErrors, type DeliveryValues } from "../components/DeliveryDetailsFields";
import { LoadFailed, PageLoading } from "../components/PageStates";

const FIELDS: DeliveryField[] = ["recipientName", "contactPhone", "deliveryAddress"];
const toValues = (d: DeliveryDefaults): DeliveryValues => ({ recipientName: d.recipientName ?? "", contactPhone: d.contactPhone ?? "", deliveryAddress: d.deliveryAddress ?? "" });

export function AccountPage() {
  const toast = useToast();
  const account = useLoad(readClientAccount, []);
  const [values, setValues] = useState<DeliveryValues | null>(null);
  const [errors, setErrors] = useState<DeliveryErrors>({});
  const [busy, setBusy] = useState<"save" | "reload" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [refused, setRefused] = useState(0);
  const formRef = useRef<HTMLFormElement>(null);
  useFocusFirstInvalid(refused, formRef);

  useEffect(() => {
    if (account.status === "ready" && values === null) setValues(toValues(account.data!.deliveryDefaults));
  }, [account.status, account.data, values]);

  const savedNow = account.data ? toValues(account.data.deliveryDefaults) : null;
  const dirty = Boolean(values && savedNow && (Object.keys(values) as DeliveryField[]).some((k) => values[k] !== savedNow[k]));
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);

  if (account.status === "loading" || (account.status === "ready" && values === null)) return <PageLoading title="Account settings" />;
  if (account.status === "error") return <LoadFailed title="Account settings" message={account.message} onRetry={account.reload} />;
  const data = account.data!;
  const saved = data.deliveryDefaults;
  const nothingSaved = !saved.recipientName && !saved.contactPhone && !saved.deliveryAddress;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!values || busy) return;
    const found: DeliveryErrors = {};
    FIELDS.forEach((field) => (found[field] = deliveryFieldProblem(field, values[field], false)));
    setErrors(found);
    setMessage(null);
    if (Object.values(found).some(Boolean)) {
      setRefused((n) => n + 1);
      return;
    }
    setBusy("save");
    const answer = await saveDeliveryDefaults({
      recipientName: values.recipientName || null,
      contactPhone: values.contactPhone || null,
      deliveryAddress: values.deliveryAddress || null,
    });
    setBusy(null);
    if (answer.ok && answer.data) {
      setValues(toValues(answer.data));
      toast.show("success", answer.message);
      return;
    }
    if (answer.field) {
      setErrors({ [answer.field]: answer.message });
      setRefused((n) => n + 1);
    } else setMessage(answer.status === 0 || (answer.status ?? 0) >= 500 ? "The save could not be confirmed. Reload your saved details before you try again." : answer.message);
  };

  const reload = async () => {
    setBusy("reload");
    const answer = await readClientAccount();
    setBusy(null);
    if (answer.ok && answer.data) {
      setValues(toValues(answer.data.deliveryDefaults));
      setErrors({});
      setMessage(null);
      toast.show("information", "Your saved delivery details are loaded again.");
    } else setMessage(answer.message);
  };

  return (
    <>
      <PageHeader title="Account settings" count="Your account and the delivery details that fill in new orders." />
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-6">
        <Slip labelledBy="savedTitle">
          <SlipHeader title="Saved delivery details" titleID="savedTitle" />
          <form ref={formRef} onSubmit={save} noValidate aria-busy={busy !== null || undefined}>
            <SlipBody className="space-y-4">
              <p className="text-ink-muted">They fill in every new order, where you can still change them. Orders you already placed keep their own details.</p>
              {nothingSaved && <Note>No saved delivery details yet.</Note>}
              <DeliveryDetailsFields
                idPrefix="saved"
                optional
                values={values!}
                errors={errors}
                disabled={busy !== null}
                onChange={(field, value) => {
                  setValues((v) => ({ ...v!, [field]: value }));
                  setErrors((e) => ({ ...e, [field]: null }));
                }}
              />
              <p className="text-small text-ink-muted">Leave a field empty and save to clear it.</p>
              <MessagePlace message={message ? { kind: "error", text: message } : null} />
              <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap [&>*]:max-sm:w-full">
                <Button type="submit" level="main" busy={busy === "save"} busyText="Saving…" disabled={busy === "reload"}>
                  Save delivery details
                </Button>
                <Button icon={<RotateCcw aria-hidden="true" className="size-4" />} busy={busy === "reload"} busyText="Loading…" disabled={busy === "save"} onClick={reload}>
                  Reload saved details
                </Button>
              </div>
            </SlipBody>
          </form>
        </Slip>

        <div className="grid gap-5 lg:gap-6">
          <Slip labelledBy="accountTitle">
            <SlipHeader title="Account" titleID="accountTitle" />
            <SlipBody>
              <FactList
                facts={[
                  ["Username", <span key="u" translate="no">{data.username}</span>],
                  ["Role", "Client"],
                  ["Member since", <time key="m" dateTime={formatDate(data.createdAt)} className="tabular">{formatDate(data.createdAt)}</time>],
                ]}
              />
            </SlipBody>
          </Slip>
          <Slip labelledBy="passwordTitle">
            <SlipHeader title="Password" titleID="passwordTitle" />
            <SlipBody className="space-y-3">
              <p className="text-ink-muted">After you change it, you log in again with the new password on every device.</p>
              <ButtonLink to={changePasswordLink()} reloadDocument={LMS_LIVE} icon={<KeyRound aria-hidden="true" className="size-4" />}>
                Change password
              </ButtonLink>
            </SlipBody>
          </Slip>
        </div>
      </div>
    </>
  );
}
