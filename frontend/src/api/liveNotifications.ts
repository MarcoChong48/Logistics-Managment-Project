import { getJson } from "./http";
import { apiPath, workAction, type WorkPage } from "./liveWork";

export interface AdminNotice {
  notificationID: number;
  type: string;
  message: string;
  orderID: number | null;
  orderReference: string | null;
  time: number;
  isRead: boolean;
}

/** The messages to this Admin, newest first (contract A4). */
export async function loadNotifications(page: number): Promise<WorkPage<AdminNotice> & { unread: number }> {
  const dto = await getJson<{
    adminSearchNotificationRowList: { notificationID: number; type: string; message: string; orderID: number | null; adminSearchNotificationOrderReference: string | null; createdTime: string; readStatus: boolean }[];
    adminSearchNotificationPageNumber: number;
    adminSearchNotificationTotalPageCount: number;
    adminSearchNotificationTotalRowCount: number;
    adminSearchNotificationUnreadCount: number;
  }>(apiPath("/api/admin/notifications", { adminSearchNotificationPageNumber: page }));
  return {
    rows: dto.adminSearchNotificationRowList.map((n) => ({
      notificationID: n.notificationID, type: n.type, message: n.message, orderID: n.orderID,
      orderReference: n.adminSearchNotificationOrderReference, time: Date.parse(n.createdTime), isRead: n.readStatus,
    })),
    page: dto.adminSearchNotificationPageNumber,
    pageCount: dto.adminSearchNotificationTotalPageCount,
    total: dto.adminSearchNotificationTotalRowCount,
    unread: dto.adminSearchNotificationUnreadCount,
  };
}

const send = (path: string) => workAction<{ message: string }, undefined>(`/api/admin/notifications/${path}`, undefined, ({ message }) => ({ ok: true, message }));

export const markNotificationRead = (notificationID: number) => send(`${notificationID}/read`);
export const markAllNotificationsRead = () => send("read-all");
