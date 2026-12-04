package com.lms.backend.admin.notification;

import static com.lms.backend.admin.common.AdminCommonRule.ADMIN_TABLE_PAGE_SIZE;
import static com.lms.backend.admin.common.AdminCommonRule.adminCountPage;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import com.lms.backend.shared.error.SharedMessageResponse;
import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.login.SharedCurrentUserReader;

@Service
class AdminNotificationService {

    private final JdbcClient database;
    private final SharedCurrentUserReader currentUser;

    AdminNotificationService(JdbcClient database, SharedCurrentUserReader currentUser) {
        this.database = database;
        this.currentUser = currentUser;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public NotificationPage adminSearchNotifications(int requestedPage) {
        long adminId = currentUser.sharedReadCurrentUser().userID();
        var counts = database.sql("""
                SELECT COUNT(*), COUNT(*) FILTER (WHERE NOT is_read) FROM notification
                WHERE recipient_user_id = :admin
                """).param("admin", adminId).query((row, index) -> new Counts(row.getLong(1), row.getLong(2))).single();
        int pageCount = adminCountPage(counts.total());
        int page = Math.clamp(requestedPage, 1, pageCount);
        var rows = database.sql("""
                SELECT n.notification_id, n.type, n.message, n.order_id, o.order_reference, n.created_at, n.is_read
                FROM notification n LEFT JOIN customer_order o USING (order_id)
                WHERE n.recipient_user_id = :admin
                ORDER BY n.created_at DESC, n.notification_id DESC LIMIT :limit OFFSET :offset
                """).param("admin", adminId).param("limit", ADMIN_TABLE_PAGE_SIZE)
                .param("offset", (long) (page - 1) * ADMIN_TABLE_PAGE_SIZE)
                .query((row, index) -> new NotificationRow(row.getLong(1), row.getString(2), row.getString(3),
                        row.getObject(4, Long.class), row.getString(5), row.getObject(6, OffsetDateTime.class).toInstant(),
                        row.getBoolean(7))).list();
        return new NotificationPage(rows, page, pageCount, counts.total(), counts.unread());
    }

    @Transactional
    public SharedMessageResponse adminMarkNotificationRead(long notificationId) {
        long adminId = currentUser.sharedReadCurrentUser().userID();
        if (database.sql("""
                UPDATE notification SET is_read = TRUE WHERE recipient_user_id = :admin AND notification_id = :id
                """).param("admin", adminId).param("id", notificationId).update() == 0) {
            throw new SharedRuleException(HttpStatus.NOT_FOUND, "ADMIN_NOTIFICATION_NOT_FOUND",
                    "This notification could not be found.");
        }
        return new SharedMessageResponse("The notification is marked as read.");
    }

    @Transactional
    public SharedMessageResponse adminMarkAllNotificationsRead() {
        long adminId = currentUser.sharedReadCurrentUser().userID();
        int updated = database.sql("""
                UPDATE notification SET is_read = TRUE WHERE recipient_user_id = :admin AND NOT is_read
                """).param("admin", adminId).update();
        return new SharedMessageResponse(updated + " notifications are marked as read.");
    }

    private record Counts(long total, long unread) {}

    record NotificationRow(long notificationID, String type, String message, Long orderID,
            String adminSearchNotificationOrderReference, Instant createdTime, boolean readStatus) {}

    record NotificationPage(List<NotificationRow> adminSearchNotificationRowList,
            int adminSearchNotificationPageNumber, int adminSearchNotificationTotalPageCount,
            long adminSearchNotificationTotalRowCount, long adminSearchNotificationUnreadCount) {}
}
