package com.lms.backend.delivery.workspace;

import static com.lms.backend.delivery.support.DeliveryValues.fields;

import com.lms.backend.delivery.attempts.DeliveryRetentionStatus;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
@Profile("delivery-full")
class DeliveryFullWorkspaceData {
    private final JdbcTemplate db;
    private final DeliveryRetentionStatus retention;

    DeliveryFullWorkspaceData(JdbcTemplate db, DeliveryRetentionStatus retention) {
        this.db = db;
        this.retention = retention;
    }

    List<Map<String,Object>> returns(long workerId) {
        return db.query("""
            SELECT r.return_id, r.package_id, r.reason, r.status, r.reported_at, r.received_at, r.check_result,
                   r.recorded_by_user_id, o.order_reference,
                   (o.order_status = 'CANCELLED' AND r.status = 'AWAITING_WAREHOUSE'
                        AND p.custody_status = 'DELIVERY') AS bring_back
            FROM delivery_return_receipt r
            JOIN delivery_package p USING (package_id) JOIN customer_order o ON o.order_id = p.order_id
            WHERE r.reported_by_user_id = ?
            ORDER BY r.reported_at DESC, r.return_id DESC LIMIT 200
            """, (row, index) -> fields("id", row.getString("return_id"), "packageId", row.getString("package_id"),
                "orderReference", row.getString("order_reference"), "reason", row.getString("reason"),
                "status", row.getString("status"), "createdAt", time(row, "reported_at"),
                "receivedAt", time(row, "received_at"), "result", row.getString("check_result"),
                "recordedByAdmin", row.getObject("recorded_by_user_id") != null, "bringBack", row.getBoolean("bring_back")), workerId);
    }

    Map<String,Object> storageHealth() {
        var check = retention.lastCheck();
        return fields("privateLocalStorage", true, "cloudConnector", "Place holder",
            "lastCleanupAt", check == null ? null : check.finishedAt().toString(),
            "lastError", check != null && !check.successful() ? "The last retention check did not finish." : null);
    }

    List<Map<String,Object>> retained(long workerId) {
        return db.query("""
            SELECT r.package_id,r.outcome,r.event_at,o.order_reference
            FROM delivery_retained_attempt r JOIN delivery_package p USING (package_id)
            JOIN customer_order o ON o.order_id=p.order_id WHERE r.worker_id=?
            ORDER BY r.event_at DESC
            """, (row, index) -> fields("packageId", row.getString("package_id"),
                "orderReference", row.getString("order_reference"), "outcome", row.getString("outcome"),
                "eventAt", time(row, "event_at"), "detailExpired", true), workerId);
    }

    List<Map<String,Object>> reviews(long workerId) {
        return db.query("""
            SELECT p.package_id,o.order_reference,failures.total,failures.last_failure
            FROM delivery_package p
            JOIN customer_order o USING (order_id)
            JOIN LATERAL (
                SELECT COUNT(*) AS total, MAX(ended_at) AS last_failure
                FROM (
                    SELECT end_time AS ended_at FROM delivery_attempt
                    WHERE package_id=p.package_id AND outcome='FAILED'
                    UNION ALL
                    SELECT event_at FROM delivery_retained_attempt
                    WHERE package_id=p.package_id AND outcome='FAILED'
                ) events
            ) failures ON failures.total >= 2
            WHERE o.order_status IN ('DELIVERY_FAILED', 'AWAITING_WAREHOUSE') AND (
                (p.custody_status='DELIVERY' AND p.current_handler_user_id=?)
                OR EXISTS (
                    SELECT 1 FROM delivery_return_receipt r WHERE r.package_id=p.package_id
                    AND r.return_id=(SELECT MAX(latest.return_id) FROM delivery_return_receipt latest
                        WHERE latest.package_id=p.package_id)
                    AND r.reported_by_user_id=?
                )
            )
            ORDER BY failures.last_failure DESC, p.package_id
            """, (row, index) -> fields(
                "id", "FAILURES-" + row.getString("package_id"), "type", "REPEATED_FAILURE",
                "title", "Repeated failures need review", "reference", row.getString("order_reference"),
                "createdAt", time(row, "last_failure"),
                "message", row.getLong("total") + " failed attempts need Admin review."),
            workerId, workerId);
    }

    private static String time(ResultSet row, String name) throws SQLException {
        OffsetDateTime stamp = row.getObject(name, OffsetDateTime.class);
        return stamp == null ? null : stamp.toInstant().toString();
    }
}
