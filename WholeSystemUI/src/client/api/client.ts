import { LMS_LIVE } from "../../shared/liveMode";
import { liveClientApi, notifyClientDataChanged as notifyLiveDataChanged } from "./live";
import * as standIn from "./standIn";

const api: Pick<typeof standIn, keyof typeof liveClientApi> = LMS_LIVE ? liveClientApi : standIn;

export const {
  readClientAccount, saveDeliveryDefaults, readClientProducts, createClientOrder, readClientOrders,
  readAllClientOrders, readClientOrder, readClientOrderTracking, cancelClientOrder, startCheckout,
  answerTestPayment, readClientNotifications, readClientUnreadCount, markClientNotificationRead,
  markAllClientNotificationsRead, readAfterFailure, changeOrderDeliveryDetails, requestRedelivery,
  requestCancellation,
} = api;

export {
  addNotice, availableOf, expireOrder, orderByReference, orderEvent, releaseHolds, requestRefund,
  sweep, userName,
} from "./standIn";

export { getClientDataVersion, subscribeToClientDataChanges } from "./live";

export function notifyClientDataChanged() {
  if (LMS_LIVE) notifyLiveDataChanged();
}
