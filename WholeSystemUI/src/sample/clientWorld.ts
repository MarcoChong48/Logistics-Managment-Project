// What the Client pages need on top of the Admin sample world (seed.ts): the delivery details of every order
// (each saved version), the saved delivery details of every client, the in-app notifications, and the
// checkout windows of payments. It uses its own random numbers, so the Admin world stays exactly as built.
//
// Sample data rules (MASTER 17.4, REDESIGN_BRIEF 3.6): invented people, made-up building and street names
// only (no city, region or time zone), phone numbers in the 5550 range, nothing real.

import type { Database } from "./store";
import type { ClientNotification, NotificationType, Order, User } from "./types";
import { parseTime, TIME } from "../shared/lib/format";

const { MINUTE, HOUR, DAY } = TIME;
export const SAMPLE_NOW = parseTime("2026-11-12 09:14")!;

/** The rule of PROJECT_DETAILS 7.3: an order must be paid within 24 hours of being placed. */
export const PAYMENT_WINDOW = 24 * HOUR;
/** CLIENT_README "Starting checkout": the entry and retry window of one checkout. */
export const CHECKOUT_WINDOW = 30 * MINUTE;

function makeRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GIVEN = ["Mei", "Ka Yan", "Tom", "Wing", "Priya", "Daniel", "Hoi Ching", "Leon", "Sara", "Ming", "Ana", "Yuki", "Ivy", "Marcus", "Chloe", "Ravi", "Nora", "Kit", "Elena", "Owen"];
const FAMILY = ["Lam", "Cheung", "Holt", "Ng", "Rao", "Fenwick", "Tsang", "Varga", "Lindqvist", "Ho", "Moreau", "Sato", "Kwok", "Bell", "Yip", "Shah", "Okafor", "Lau", "Costa", "Wren"];
const BUILDINGS = ["Juniper House", "Lantern Court", "Willow Mansion", "Cedar Point", "Maple Terrace", "Fernbank Block B", "Kestrel Tower", "Orchard View", "Pebble Court", "Saffron Building", "Tidewater House", "Birchwood Lodge"];
const STREETS = ["Lantern Lane", "Kiln Street", "Copperleaf Road", "Mill Pond Road", "Lark Rise", "Quarry Path", "Orchid Avenue", "Teasel Street", "Bellbird Road", "Hollow Oak Lane"];

interface Home {
  recipientName: string;
  phone: string;
  address: string;
}

function homeOf(user: User): Home {
  const number = Number(user.username.replace(/\D/g, "")) || user.userID;
  const r = makeRandom(4100 + number);
  const pick = <T,>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const flat = `${1 + Math.floor(r() * 28)}${"ABCDEFGH"[Math.floor(r() * 8)]}`;
  return {
    recipientName: `${pick(GIVEN)} ${pick(FAMILY)}`,
    phone: `5550 ${String(1000 + Math.floor(r() * 8999))}`,
    address: `Flat ${flat}, ${pick(BUILDINGS)}\n${10 + Math.floor(r() * 180)} ${pick(STREETS)}`,
  };
}

/** The standard failure reasons the Client sees (backend SharedDeliveryFailureReason), by the worker's word. */
export function failureCode(reason: string | null): string {
  switch (reason) {
    case "Client not home":
      return "CLIENT_NOT_HOME";
    case "Wrong address":
      return "WRONG_ADDRESS";
    case "Client refused":
      return "CLIENT_REFUSED";
    case "Unable to contact client":
      return "UNABLE_TO_CONTACT";
    case "Access code needed":
      return "ACCESS_RESTRICTED";
    default:
      return "OTHER";
  }
}

export function failureMessage(code: string | null): string {
  switch (code) {
    case "CLIENT_NOT_HOME":
    case "RECIPIENT_UNAVAILABLE":
      return "The recipient was unavailable.";
    case "WRONG_ADDRESS":
    case "ADDRESS_NOT_FOUND":
      return "The address could not be located.";
    case "ACCESS_RESTRICTED":
      return "The delivery location could not be accessed.";
    case "CLIENT_REFUSED":
    case "DELIVERY_REFUSED":
      return "The delivery was declined at the address.";
    case "UNABLE_TO_CONTACT":
      return "The recipient could not be contacted.";
    default:
      return "The delivery could not be completed.";
  }
}

/** The approved notice texts of the backend (ClientNotificationType). */
export function noticeMessage(type: NotificationType, failure: string | null = null): string {
  switch (type) {
    case "PAYMENT_CONFIRMED":
      return "Payment was confirmed for your order.";
    case "SHIPPED":
      return "Your order was picked up for delivery.";
    case "DELIVERY_FAILED":
      return failureMessage(failure);
    case "DELIVERED":
      return "Your order was delivered.";
    case "READY_FOR_REDELIVERY":
      return "Your order will be delivered again.";
    case "CLIENT_ORDER_CANCELLED":
      return "Your order was cancelled. Your refund is being processed.";
    case "CLIENT_ORDER_CANCELLED_REFUND_EXISTS":
      return "Your order was cancelled. A refund for this order had already been started.";
    case "CLIENT_ORDER_CANCELLED_UNPAID":
      return "Your order was cancelled. No payment had been received for this order.";
    case "CLIENT_ORDER_CANCELLED_RECORDED":
      return "Your order was cancelled.";
    case "CLIENT_PAYMENT_REFUNDED":
      return "Your payment is being refunded in full. You can pay for the order again.";
    default:
      return "You have a notification.";
  }
}

export function extendForClient(db: Database): Database {
  const clients = db.users.filter((u) => u.role === "CLIENT");
  const homes = new Map(clients.map((u) => [u.userID, homeOf(u)]));

  // ----- payment deadlines follow the 24-hour rule (the Admin seed shortened them for its own pages)
  for (const o of db.orders) {
    const unpaidCancel = db.events.find((e) => e.orderID === o.orderID && e.text === "Payment deadline passed. Order cancelled.");
    if (o.orderStatus === "AWAITING_PAYMENT" || unpaidCancel) {
      o.paymentDeadline = o.createdTime + PAYMENT_WINDOW;
      if (unpaidCancel) {
        unpaidCancel.time = o.paymentDeadline;
        for (const p of db.payments.filter((x) => x.orderID === o.orderID)) p.endedTime = o.paymentDeadline;
      }
    }
  }
  db.events.sort((a, b) => a.time - b.time || a.eventID - b.eventID);

  // ----- checkout windows: 30 minutes from the start, capped by the payment deadline
  for (const p of db.payments) {
    const o = db.orders.find((x) => x.orderID === p.orderID)!;
    const cap = o.paymentDeadline ?? o.createdTime + PAYMENT_WINDOW;
    p.checkoutExpiresTime = Math.min(p.createdTime + CHECKOUT_WINDOW, cap);
    if (p.paymentStatus === "PENDING" && o.orderStatus === "AWAITING_PAYMENT") {
      if (p.checkoutExpiresTime <= SAMPLE_NOW) {
        // The payment page closed unpaid and the provider confirmed it a few minutes later.
        p.paymentStatus = "FAILED";
        p.endedTime = p.checkoutExpiresTime + 2 * MINUTE;
      } else {
        // Still open: its items are held for the client.
        p.holds = db.orderItems.filter((i) => i.orderID === o.orderID).map((i) => ({ productID: i.productID, quantity: i.quantity, released: false }));
      }
    }
  }

  // ----- delivery details of every order, one row per saved version
  for (const o of db.orders) {
    const home = homes.get(o.clientUserID) ?? { recipientName: "Sam Lee", phone: "5550 1000", address: "Flat 1A, Juniper House\n12 Lantern Lane" };
    const savedAt = db.events.filter((e) => e.orderID === o.orderID && /^Delivery details version \d+ saved\.$/.test(e.text));
    for (let version = 1; version <= o.deliveryDetailsVersionCount; version += 1) {
      const event = savedAt.find((e) => e.text === `Delivery details version ${version} saved.`);
      const corrected = version > 1;
      db.deliveryDetails.push({
        orderID: o.orderID,
        version,
        recipientName: home.recipientName,
        phone: home.phone,
        address: corrected ? home.address.replace(/^Flat (\d+)/, (_, n) => `Flat ${Number(n) + version - 1}`) + "\nRing the bell twice" : home.address,
        createdTime: event?.time ?? o.createdTime,
      });
    }
  }

  // ----- saved delivery details: most clients saved theirs; a few never did
  const withoutDefaults = new Set(["client_0476", "client_0479", "client_0466"]);
  for (const u of clients) {
    const home = homes.get(u.userID)!;
    db.clientProfiles.push(
      withoutDefaults.has(u.username)
        ? { userID: u.userID, recipientName: null, contactPhone: null, deliveryAddress: null }
        : { userID: u.userID, recipientName: home.recipientName, contactPhone: home.phone, deliveryAddress: home.address },
    );
  }

  // ----- notifications: payment confirmed, shipped (each pickup), delivery failed, delivered
  const notices: Omit<ClientNotification, "notificationID">[] = [];
  const add = (o: Order, type: NotificationType, time: number, failure: string | null = null) =>
    notices.push({ clientUserID: o.clientUserID, type, message: noticeMessage(type, failure), orderID: o.orderID, createdTime: time, isRead: time < SAMPLE_NOW - 36 * HOUR });
  for (const o of db.orders) {
    const accepted = db.payments.find((p) => p.orderID === o.orderID && p.paymentStatus === "ACCEPTED");
    if (accepted?.endedTime) add(o, "PAYMENT_CONFIRMED", accepted.endedTime);
    for (const e of db.events.filter((x) => x.orderID === o.orderID && x.text === "Package event: Picked up.")) add(o, "SHIPPED", e.time);
    for (const a of db.attempts.filter((x) => x.orderID === o.orderID && x.endedTime !== null)) {
      if (a.outcome === "FAILED") add(o, "DELIVERY_FAILED", a.endedTime!, failureCode(a.reason));
      if (a.outcome === "DELIVERED") add(o, "DELIVERED", a.endedTime!);
    }
    // The client was told about a delay after a shortage (a general notice)
    const delay = db.events.find((x) => x.orderID === o.orderID && /The client was told about the delay\.$/.test(x.text));
    if (delay) add(o, "GENERAL", delay.time);
  }
  notices.sort((a, b) => a.createdTime - b.createdTime);
  db.notifications = notices.map((n, index) => ({ ...n, notificationID: 9001 + index }));

  db.nextID.notification = 9001 + notices.length;
  db.nextID.checkout = db.nextID.payment;
  return db;
}

export const SAMPLE_TIME = { MINUTE, HOUR, DAY };
