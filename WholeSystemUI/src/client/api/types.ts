// The shapes of the Client API, field for field as the Spring Boot endpoints answer (read from the records in
// GrandProject/Integration/backend/src/main/java/com/lms/backend/client/). Two differences, kept on purpose so
// the pages stay simple: times are numbers (milliseconds; the live adapter parses the ISO strings), and IDs
// that the backend sends as numbers are strings here, as the current pages already treat them.
// Fields marked GAP have no endpoint yet; see migration/CLIENT_MIGRATION_FOR_CODEX.md Part 4. The numbers C1 to C5 are those of
// BACKEND_CHANGES_FOR_CODEX.md (changes of 2026-12-03).

/** GET /api/client/products?name= (ClientProductResponse) */
export interface ClientProduct {
  productId: string;
  sku: string;
  name: string;
  currentPriceHkd: number;
  availableStock: number;
}

/** GET/PUT /api/client/account/delivery-defaults (ClientDeliveryDefaults) */
export interface DeliveryDefaults {
  recipientName: string | null;
  contactPhone: string | null;
  deliveryAddress: string | null;
}

/** GET /api/client/account (ClientAccountResponse) */
export interface ClientAccount {
  userId: string;
  username: string;
  createdAt: number;
  deliveryDefaults: DeliveryDefaults;
}

/** POST /api/client/orders (ClientCreateOrderRequest) */
export interface CreateOrderPayload {
  items: Array<{ productId: string; quantity: number }>;
  recipientName: string;
  contactPhone: string;
  deliveryAddress: string;
}

/** POST /api/client/orders answer (ClientCreateOrderResponse) */
export interface CreatedOrder {
  orderReference: string;
  orderStatus: "AWAITING_PAYMENT";
  totalAmount: number;
  paymentDeadline: number;
}

/** What the client must do for an order, if anything. GAP: derived from orderStatus on the live list. */
export type ClientStep = "PAY" | null;

/** GET /api/client/orders row (ClientOrderListResponse.OrderSummary) */
export interface OrderSummary {
  orderReference: string;
  createdAt: number;
  orderStatus: string;
  totalAmountHkd: number;
  paymentDeadline: number | null;
  itemSummary: { productCount: number; totalQuantity: number };
  /** GAP: the client's next step. The live list has only orderStatus, so the adapter derives it. */
  clientStep: ClientStep;
  /** GAP: one sub-line of a cancelled order (its refund, or that its deadline passed). The live list has no payment fields. */
  stepNote: string | null;
}

export interface OrdersPage {
  orders: OrderSummary[];
  nextCursor: string | null;
}

/** ClientOrderDetailsResponse.Refund */
export interface RefundRow {
  status: string;
  amountHkd: number;
  requestedAt: number;
  completedAt: number | null;
}

/** ClientOrderDetailsResponse.PaymentAttempt */
export interface PaymentAttemptRow {
  status: string;
  createdAt: number;
  acceptedAt: number | null;
  refunds: RefundRow[];
}

/** ClientOrderDetailsResponse.Item */
export interface OrderItemRow {
  sku: string | null;
  name: string | null;
  labelSource: "CURRENT_CATALOGUE" | "UNAVAILABLE";
  quantity: number;
  unitPriceHkd: number;
}

/** ClientOrderDetailsResponse.DeliveryDetails */
export interface OrderDeliveryDetails {
  version: number;
  recipientName: string;
  phone: string;
  address: string;
}

/** GET /api/client/orders/{orderReference} (ClientOrderDetailsResponse) */
export interface OrderDetails {
  orderReference: string;
  createdAt: number;
  orderStatus: string;
  paymentDeadline: number | null;
  totalAmountHkd: number;
  items: OrderItemRow[];
  deliveryDetails: OrderDeliveryDetails | null;
  paymentAttempts: PaymentAttemptRow[];
  canCancel: boolean;
}

/** ClientOrderTrackingResponse.TrackingEvent */
export interface TrackingEvent {
  type: string;
  occurredAt: number;
  attemptNumber: number | null;
  cycleNumber: number | null;
}

/** ClientOrderTrackingResponse.DeliveryAttempt */
export interface DeliveryAttemptRow {
  attemptNumber: number;
  cycleNumber: number | null;
  deliveryAddressVersion: number;
  startedAt: number;
  endedAt: number | null;
  /** IN_PROGRESS, DELIVERED, FAILED, or UNKNOWN (an Admin stopped the attempt). */
  outcome: string;
  failureReason: string | null;
}

/** C3. GET /api/client/orders/{orderReference}/tracking (ClientOrderTrackingResponse) */
export interface OrderTracking {
  orderReference: string;
  orderStatus: string;
  statusLabel: string;
  currentStatusSince: number | null;
  historyComplete: boolean;
  progression: TrackingEvent[];
  deliveryAttempts: DeliveryAttemptRow[];
  paymentAttempts: PaymentAttemptRow[];
  /** In Delivery failed, Awaiting Warehouse and Ready for redelivery. */
  canChangeDeliveryDetails: boolean;
}

/** C2. POST /api/client/orders/{orderReference}/checkout (ClientCheckoutResponse) */
export interface Checkout {
  checkoutId: string;
  orderReference: string;
  amountHkd: number;
  checkoutExpiresAt: number;
  providerCheckoutAvailable: boolean;
  /** Left out when no provider is available. TEST has no checkoutUrl. */
  checkoutProvider?: "STRIPE" | "TEST";
  checkoutUrl?: string;
}

/** C1. POST /api/client/test-payments/{checkoutId}. Not accepted: the order had changed, and the payment is refunded in full. */
export interface TestPaymentAnswer {
  orderReference: string;
  accepted: boolean;
}

/** GET /api/client/notifications row (ClientNotificationResponse) */
export interface Notice {
  notificationId: string;
  type: string;
  message: string;
  orderReference: string | null;
  createdAt: number;
  isRead: boolean;
}

export interface NoticesPage {
  notifications: Notice[];
  nextCursor: string | null;
}

/** C5. POST /api/client/orders/{orderReference}/delivery-details. The answer is the saved OrderDeliveryDetails. */
export interface DeliveryDetailsInput {
  recipientName: string;
  contactPhone: string;
  deliveryAddress: string;
}

/** What readAfterFailure(reference) answers: worked out from C3, null outside the three statuses of canChangeDeliveryDetails. */
export interface AfterFailure {
  /** Null when the package came back before any attempt. */
  failedAt: number | null;
  failureReason: string | null;
  /** Failed attempts. */
  attemptCount: number;
  packageBack: boolean;
  returnedAt: number | null;
  canChangeDetails: boolean;
}
