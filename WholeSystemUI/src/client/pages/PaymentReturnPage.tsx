import { useEffect } from "react";
import { useNavigate } from "react-router";
import { useClientSession } from "../../shared/liveSession";
import { payLink } from "../lib/orderGroups";
import { readPendingCheckout } from "../lib/pendingCheckout";

export function PaymentReturnPage() {
  const navigate = useNavigate();
  const username = useClientSession()?.username;

  useEffect(() => {
    if (!username) return;
    const entry = readPendingCheckout(username);
    if (entry) {
      void navigate(payLink(entry.orderReference), { replace: true });
    } else {
      void navigate("/client/orders", { replace: true, state: { paymentReturn: true } });
    }
  }, [navigate, username]);

  return null;
}
