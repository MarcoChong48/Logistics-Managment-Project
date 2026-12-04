package com.lms.backend.shared.fulfillment;

import com.lms.backend.shared.notification.SharedNotificationSender;
import com.lms.backend.shared.notification.SharedNotificationType;
import java.time.Instant;
import java.util.List;
import java.util.Objects;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
public class PackageAssignments {
    private static final long LOCK_KEY = 62032601L;
    private static final String WORKLOAD = """
            SELECT u.user_id, u.username,
                   COUNT(p.package_id) FILTER (WHERE p.custody_status = 'DELIVERY') AS held,
                   COUNT(p.package_id) FILTER (WHERE p.custody_status = 'WAREHOUSE') AS waiting
            FROM app_user u LEFT JOIN (
                SELECT p.package_id, p.custody_status,
                       CASE p.custody_status WHEN 'WAREHOUSE' THEN p.assigned_delivery_user_id
                            ELSE p.current_handler_user_id END AS worker_id
                FROM delivery_package p JOIN customer_order o USING (order_id)
                WHERE p.package_id <> ? AND (p.custody_status = 'DELIVERY'
                    OR (p.custody_status = 'WAREHOUSE' AND p.emptied_at IS NULL
                        AND o.order_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY')))
            ) p ON p.worker_id = u.user_id
            WHERE u.role = 'DELIVERY_WORKER' AND u.account_status = 'ACTIVE'
            GROUP BY u.user_id
            ORDER BY COUNT(p.package_id), u.user_id
            """;

    private final JdbcTemplate db;
    private final SharedNotificationSender notices;

    public PackageAssignments(JdbcTemplate db, SharedNotificationSender notices) {
        this.db = db;
        this.notices = notices;
    }

    public void lock() {
        db.queryForList("SELECT pg_advisory_xact_lock(?)", LOCK_KEY);
    }

    public List<WorkerLoad> workload() {
        return workload(0);
    }

    private List<WorkerLoad> workload(long excludedPackage) {
        return db.query(WORKLOAD, (row, index) -> new WorkerLoad(row.getLong(1), row.getString(2),
                row.getInt(3), row.getInt(4)), excludedPackage);
    }

    // Starting a new wait is distinct from revisiting an existing wait during reassignment.
    public Long assign(long packageId, Long excludedWorkerId, Long preferredWorkerId) {
        PackageWait waiting = packageWait(packageId);
        Long worker = choose(workload(packageId), excludedWorkerId, preferredWorkerId);
        db.update("UPDATE delivery_package SET ready_since = clock_timestamp() WHERE package_id = ?", packageId);
        save(packageId, worker, null);
        if (worker == null) {
            notifyActive("ADMIN", waiting, SharedNotificationType.ADMIN_PACKAGE_WAITING);
        } else {
            history(packageId, waiting.assignedWorker(), worker, null, "ASSIGNED", "Assigned by the workload rule.");
            notify(worker, waiting, SharedNotificationType.WORKER_PACKAGE_TO_COLLECT);
        }
        return worker;
    }

    public void refreshWaiting() {
        var candidates = db.query("""
                SELECT p.package_id, o.order_id, o.order_reference, o.order_status, p.assigned_delivery_user_id
                FROM delivery_package p JOIN customer_order o USING (order_id)
                WHERE p.custody_status = 'WAREHOUSE' AND p.emptied_at IS NULL
                  AND o.order_status IN ('READY_FOR_PICKUP','READY_FOR_REDELIVERY')
                  AND NOT EXISTS (SELECT 1 FROM app_user u WHERE u.user_id = p.assigned_delivery_user_id
                    AND u.role = 'DELIVERY_WORKER' AND u.account_status = 'ACTIVE')
                ORDER BY p.ready_since NULLS LAST, p.package_id
                """, this::readWait);
        for (PackageWait candidate : candidates) {
            var active = db.queryForList("SELECT order_id FROM customer_order WHERE order_id = ? FOR UPDATE",
                    Long.class, candidate.orderId());
            if (active.isEmpty()) continue;
            var packages = db.queryForList("SELECT package_id FROM delivery_package WHERE package_id = ? FOR UPDATE",
                    Long.class, candidate.packageId());
            if (packages.isEmpty()) continue;
            PackageWait waiting = packageWait(candidate.packageId());
            if (!List.of("READY_FOR_PICKUP", "READY_FOR_REDELIVERY").contains(waiting.status())) continue;
            Long excluded = "READY_FOR_REDELIVERY".equals(waiting.status()) ? lastFailedWorker(waiting.packageId()) : null;
            Long chosen = choose(workload(waiting.packageId()), excluded, null);
            if (chosen == null && waiting.assignedWorker() == null) continue;
            save(waiting.packageId(), chosen, null);
            if (chosen == null) {
                notifyActive("ADMIN", waiting, SharedNotificationType.ADMIN_PACKAGE_WAITING);
            } else {
                history(waiting.packageId(), waiting.assignedWorker(), chosen, null, "ASSIGNED",
                        "Assigned by the workload rule.");
                notify(chosen, waiting, SharedNotificationType.WORKER_PACKAGE_TO_COLLECT);
            }
        }
    }

    public void clear(long packageId) {
        save(packageId, null, null);
        db.update("UPDATE delivery_package SET ready_since = NULL WHERE package_id = ?", packageId);
    }

    public Instant setAtWarehouse(long packageId, long workerId, long actorId, String reason) {
        PackageWait waiting = packageWait(packageId);
        Instant assignedAt = save(packageId, workerId, actorId);
        history(packageId, waiting.assignedWorker(), workerId, actorId, "CHANGED_AT_WAREHOUSE", reason);
        if (waiting.assignedWorker() != null) {
            notify(waiting.assignedWorker(), waiting, SharedNotificationType.WORKER_PACKAGE_MOVED);
        }
        notify(workerId, waiting, SharedNotificationType.WORKER_PACKAGE_TO_COLLECT);
        return assignedAt;
    }

    public void notifyActive(String role, long orderId, String reference, Long packageId, SharedNotificationType type) {
        var recipients = db.queryForList("SELECT user_id FROM app_user WHERE role = ? AND account_status = 'ACTIVE'",
                Long.class, role);
        for (Long recipient : recipients) {
            notices.sharedSendNotification(recipient, orderId, type,
                    type.sharedFormatNotificationMessage(reference, packageId, null));
        }
    }

    public Long lastFailedWorker(long packageId) {
        return db.queryForList("""
                SELECT delivery_worker_user_id FROM delivery_attempt WHERE package_id = ? AND outcome = 'FAILED'
                ORDER BY start_time DESC, delivery_attempt_id DESC LIMIT 1
                """, Long.class, packageId).stream().findFirst().orElse(null);
    }

    public Long preferredAfterReturn(long packageId, long pickupEventId) {
        return db.queryForList("""
                SELECT h.new_worker_user_id FROM delivery_assignment_history h
                JOIN package_custody_event e ON e.custody_event_id = ?
                WHERE h.package_id = ? AND h.assignment_kind = 'REASSIGNED_WHILE_HELD' AND h.assigned_at >= e.event_time
                ORDER BY h.assigned_at DESC, h.assignment_id DESC LIMIT 1
                """, Long.class, pickupEventId, packageId).stream().findFirst().orElse(null);
    }

    private Instant save(long packageId, Long workerId, Long actorId) {
        return db.queryForObject("""
                UPDATE delivery_package SET assigned_delivery_user_id = ?,
                    assigned_at = CASE WHEN CAST(? AS BIGINT) IS NULL THEN NULL ELSE clock_timestamp() END,
                    assigned_by_user_id = ? WHERE package_id = ? RETURNING assigned_at
                """, (row, index) -> row.getTimestamp(1) == null ? null : row.getTimestamp(1).toInstant(),
                workerId, workerId, actorId, packageId);
    }

    private void history(long packageId, Long previous, long worker, Long actor, String kind, String reason) {
        db.update("""
                INSERT INTO delivery_assignment_history
                    (package_id, previous_worker_user_id, new_worker_user_id, assigned_by_admin_id, assignment_kind, reason,
                     assigned_at) VALUES (?, ?, ?, ?, ?, ?, clock_timestamp())
                """, packageId, previous, worker, actor, kind, reason);
    }

    private PackageWait packageWait(long packageId) {
        return db.queryForObject("""
                SELECT p.package_id, o.order_id, o.order_reference, o.order_status, p.assigned_delivery_user_id
                FROM delivery_package p JOIN customer_order o USING (order_id) WHERE p.package_id = ?
                """, this::readWait, packageId);
    }

    private PackageWait readWait(java.sql.ResultSet row, int index) throws java.sql.SQLException {
        return new PackageWait(row.getLong(1), row.getLong(2), row.getString(3), row.getString(4),
                row.getObject(5, Long.class));
    }

    private void notifyActive(String role, PackageWait waiting, SharedNotificationType type) {
        notifyActive(role, waiting.orderId(), waiting.reference(), waiting.packageId(), type);
    }

    private void notify(long worker, PackageWait waiting, SharedNotificationType type) {
        notices.sharedSendNotification(worker, waiting.orderId(), type,
                type.sharedFormatNotificationMessage(waiting.reference(), waiting.packageId(), waiting.status()));
    }

    private static Long choose(List<WorkerLoad> ranked, Long excluded, Long preferred) {
        if (preferred != null && ranked.stream().anyMatch(worker -> worker.id() == preferred)) return preferred;
        return ranked.stream().filter(worker -> !Objects.equals(worker.id(), excluded)).findFirst()
                .or(() -> ranked.stream().findFirst()).map(WorkerLoad::id).orElse(null);
    }

    public record WorkerLoad(long id, String username, int held, int waiting) {}

    private record PackageWait(long packageId, long orderId, String reference, String status, Long assignedWorker) {}
}
