package com.lms.backend.shared.fulfillment;

import com.lms.backend.shared.error.SharedRuleException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class ChangedOrderGuard {
    private final JdbcTemplate db;

    public ChangedOrderGuard(JdbcTemplate db) {
        this.db = db;
    }

    public void check(long orderId, String role) {
        check(orderId, role, null);
    }

    public void checkPreviousDeliveryWorker(long orderId, long workerId) {
        check(orderId, "DELIVERY", workerId);
    }

    private void check(long orderId, String role, Long formerWorker) {
        var changes = db.queryForList("""
                SELECT o.order_reference, o.order_status, a.new_value ->> 'newStatus' AS changed_status,
                       a.new_value ->> 'removedDeliveryWorkerUserId' AS previous_delivery_worker
                FROM customer_order o JOIN LATERAL (
                    SELECT new_value FROM audit_log WHERE target_type = 'ORDER' AND target_id = o.order_id::text
                      AND action = 'ORDER_STATUS_CHANGED' ORDER BY event_time DESC, audit_id DESC LIMIT 1
                ) a ON true WHERE o.order_id = ?
                """, orderId);
        if (!changes.isEmpty()) {
            var latest = changes.getFirst();
            String status = (String) latest.get("order_status");
            if (status.equals(latest.get("changed_status")) && (formerWorker == null
                    || formerWorker.toString().equals(latest.get("previous_delivery_worker")))) {
                throw new SharedRuleException(HttpStatus.CONFLICT, role + "_ORDER_CHANGED",
                        "An Admin changed order " + latest.get("order_reference") + " to " + label(status) + ".");
            }
        }
    }

    public static String label(String status) {
        if ("AWAITING_WAREHOUSE".equals(status)) return "Awaiting Warehouse";
        return status.substring(0, 1) + status.substring(1).toLowerCase(java.util.Locale.ROOT).replace('_', ' ');
    }
}
