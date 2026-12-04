package com.lms.backend.shared.fulfillment;

import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.log.SharedAuditLogWriter;
import com.lms.backend.shared.notification.SharedNotificationType;
import java.util.Map;
import java.util.Objects;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class PackageHandBack {
    private final JdbcTemplate db;
    private final PackageAssignments assignments;
    private final SharedAuditLogWriter audit;
    private final ChangedOrderGuard changed;

    public PackageHandBack(JdbcTemplate db, PackageAssignments assignments, SharedAuditLogWriter audit,
            ChangedOrderGuard changed) {
        this.db = db;
        this.assignments = assignments;
        this.audit = audit;
        this.changed = changed;
    }

    public long report(long actor, long packageId, String reason) {
        var orderIds = db.queryForList("SELECT order_id FROM delivery_package WHERE package_id = ?", Long.class, packageId);
        if (orderIds.isEmpty()) {
            throw new SharedRuleException(HttpStatus.NOT_FOUND, "DELIVERY_NOT_FOUND", "Delivery package not found.");
        }
        long orderId = orderIds.getFirst();
        var order = db.queryForObject("""
                SELECT order_reference, order_status FROM customer_order WHERE order_id = ? FOR UPDATE
                """, (row, index) -> new Order(row.getString(1), row.getString(2)), orderId);
        var parcel = db.queryForObject("""
                SELECT custody_status, current_handler_user_id FROM delivery_package WHERE package_id = ? FOR UPDATE
                """, (row, index) -> new Package(row.getString(1), row.getObject(2, Long.class)), packageId);
        if (!"DELIVERY".equals(parcel.custody()) || !Objects.equals(parcel.worker(), actor)) {
            changed.checkPreviousDeliveryWorker(orderId, actor);
            throw new SharedRuleException(HttpStatus.FORBIDDEN, "DELIVERY_ACCESS_DENIED",
                    "You cannot access this delivery record.");
        }
        if (!"SHIPPED".equals(order.status()) && !"DELIVERY_FAILED".equals(order.status())) {
            changed.check(orderId, "DELIVERY");
            if ("AWAITING_WAREHOUSE".equals(order.status())) throw conflict("This pickup already has a return report.");
            throw conflict("Finish the active delivery attempt before reporting a return.");
        }
        var pickups = db.queryForList("""
                SELECT custody_event_id FROM package_custody_event WHERE package_id = ? AND event_type = 'PICKED_UP'
                ORDER BY event_time DESC, custody_event_id DESC LIMIT 1
                """, Long.class, packageId);
        if (pickups.isEmpty()) throw conflict("A recorded pickup is required.");
        long pickupId = pickups.getFirst();
        if (Boolean.TRUE.equals(db.queryForObject("""
                SELECT EXISTS (SELECT 1 FROM delivery_return_receipt
                    WHERE package_id = ? AND (pickup_event_id = ? OR status = 'AWAITING_WAREHOUSE'))
                """, Boolean.class, packageId, pickupId))) {
            changed.check(orderId, "DELIVERY");
            throw conflict("This pickup already has a return report.");
        }
        Long lastAttempt = db.queryForList("""
                SELECT delivery_attempt_id FROM delivery_attempt WHERE package_id = ? AND pickup_custody_event_id = ?
                ORDER BY start_time DESC, delivery_attempt_id DESC LIMIT 1
                """, Long.class, packageId, pickupId).stream().findFirst().orElse(null);
        long returnId = open(packageId, pickupId, lastAttempt, actor, null, reason, "DELIVERY_FAILED".equals(order.status()));
        db.update("UPDATE customer_order SET order_status = 'AWAITING_WAREHOUSE' WHERE order_id = ?", orderId);
        audit.sharedWriteAuditLog(actor, "DELIVERY_RETURN_REPORTED", "DELIVERY_PACKAGE", Long.toString(packageId),
                null, Map.of("returnId", returnId, "status", "AWAITING_WAREHOUSE"));
        assignments.notifyActive("WAREHOUSE_WORKER", orderId, order.reference(), packageId,
                SharedNotificationType.WAREHOUSE_RETURN_COMING);
        return returnId;
    }

    public long open(long packageId, long pickupEventId, Long attemptId, long workerId, Long recordedByAdmin,
            String reason, boolean failedAttempt) {
        long returnId = db.queryForObject("""
                INSERT INTO delivery_return_receipt (package_id, pickup_event_id, delivery_attempt_id, reported_by_user_id,
                    recorded_by_user_id, reason, status, failed_attempt, reported_at)
                VALUES (?, ?, ?, ?, ?, ?, 'AWAITING_WAREHOUSE', ?, clock_timestamp()) RETURNING return_id
                """, Long.class, packageId, pickupEventId, attemptId, workerId, recordedByAdmin, reason, failedAttempt);
        db.update("""
                INSERT INTO package_custody_event (package_id, event_type, actor_user_id, event_time, pickup_list_id, details)
                SELECT package_id, 'RETURN_REQUESTED', ?, clock_timestamp(),
                    CASE WHEN CAST(? AS BIGINT) IS NULL THEN pickup_list_id END,
                    jsonb_strip_nulls(jsonb_build_object('returnId', CAST(? AS BIGINT), 'recordedByUserId', CAST(? AS BIGINT)))
                FROM package_custody_event WHERE custody_event_id = ?
                """, workerId, recordedByAdmin, returnId, recordedByAdmin, pickupEventId);
        return returnId;
    }

    private static SharedRuleException conflict(String message) {
        return new SharedRuleException(HttpStatus.CONFLICT, "DELIVERY_CONFLICT", message);
    }

    private record Package(String custody, Long worker) {}
    private record Order(String reference, String status) {}
}
