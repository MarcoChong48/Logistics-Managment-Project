package com.lms.backend.admin.order;

import static com.lms.backend.shared.value.SharedOrderStatus.*;

import java.sql.Types;
import java.util.List;
import java.util.Objects;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.lms.backend.shared.fulfillment.PackageAssignments;
import com.lms.backend.shared.fulfillment.PackageHandBack;
import com.lms.backend.shared.value.SharedOrderStatus;

@Component
class AdminStatusPackages {
    private static final String WAREHOUSE = "WAREHOUSE";
    private static final String DELIVERY = "DELIVERY";
    private static final String RECIPIENT = "RECIPIENT";
    private final JdbcClient db;
    private final PackageAssignments assignments;
    private final PackageHandBack handBack;

    AdminStatusPackages(JdbcClient db, PackageAssignments assignments, PackageHandBack handBack) {
        this.db = db;
        this.assignments = assignments;
        this.handBack = handBack;
    }

    static boolean withWorker(SharedOrderStatus target) {
        return target == SHIPPED || target == OUT_FOR_DELIVERY || target == DELIVERY_FAILED || target == AWAITING_WAREHOUSE;
    }

    Parcel lockPackage(long order) {
        return db.sql("""
                SELECT package_id, custody_status, current_handler_user_id, emptied_at IS NOT NULL,
                       CASE WHEN custody_status = 'DELIVERY' THEN current_handler_user_id
                            WHEN ready_since IS NOT NULL THEN assigned_delivery_user_id END AS responsible_worker
                FROM delivery_package WHERE order_id = :order FOR UPDATE
                """).param("order", order).query((row, ignored) -> new Parcel(row.getLong(1), row.getString(2),
                        row.getObject(3, Long.class), row.getBoolean(4), row.getObject(5, Long.class))).optional().orElse(null);
    }

    OpenReturn lockReturn(Parcel parcel) {
        if (parcel == null) return null;
        return db.sql("""
                SELECT return_id, reported_by_user_id FROM delivery_return_receipt
                WHERE package_id = :id AND status = 'AWAITING_WAREHOUSE' FOR UPDATE
                """).param("id", parcel.id()).query((row, ignored) -> new OpenReturn(row.getLong(1), row.getLong(2)))
                .optional().orElse(null);
    }

    SavedPackage reconcile(long order, String reference, Parcel parcel, OpenReturn openReturn, SharedOrderStatus target,
            Long worker, long actor, String reason, List<String> effects) {
        boolean waitingForCollection = target == READY_FOR_PICKUP || target == READY_FOR_REDELIVERY;
        boolean needsParcel = withWorker(target) || waitingForCollection || target == RETURN_DAMAGED || target == DELIVERED;
        boolean empty = target == AWAITING_PAYMENT || target == READY_FOR_PICKING || target == PICKING || target == CANCELLED;
        if (parcel == null && !needsParcel) return new SavedPackage(null, null, false, null);
        String label = parcel == null ? "The new package" : "Package " + parcel.id();
        if (parcel == null) parcel = create(order, reference);
        long id = parcel.id();
        if (needsParcel && parcel.emptied()) {
            db.sql("UPDATE delivery_package SET emptied_at = NULL, created_at = clock_timestamp() WHERE package_id = :id")
                    .param("id", id).update();
        }
        String outcome = switch (target) {
            case DELIVERY_FAILED, AWAITING_WAREHOUSE -> "FAILED";
            case DELIVERED -> "DELIVERED";
            default -> "STOPPED";
        };
        endAttempt(id, outcome, effects);
        if (target == CANCELLED && RECIPIENT.equals(parcel.custody())) {
            effects.add("The goods stay with the client. Stock does not change.");
            return new SavedPackage(id, null, false, null);
        }
        if (target == CANCELLED && DELIVERY.equals(parcel.custody())) {
            if (openReturn == null) {
                Long pickup = lastPickup(id);
                if (pickup == null) pickup = event(id, "PICKED_UP", parcel.holder(), actor);
                handBack.open(id, pickup, null, parcel.holder(), actor, "The order was cancelled.", false);
            }
            effects.add(username(parcel.holder()) + " is asked to bring package " + id + " back to the warehouse.");
            return new SavedPackage(id, parcel.holder(), false, null);
        }
        Long receiveEvent = null;
        if (!WAREHOUSE.equals(parcel.custody()) && !withWorker(target) && target != DELIVERED) {
            receiveEvent = event(id, "RETURN_RECEIVED", actor, actor);
            effects.add(label + " counts as back at the warehouse.");
        }
        boolean keepReturn = openReturn != null && target == AWAITING_WAREHOUSE && Objects.equals(openReturn.worker(), worker);
        if (openReturn != null) reconcileReturn(order, openReturn, keepReturn, receiveEvent, target, actor, reason, effects);
        if (withWorker(target)) {
            long detail = latestDetails(order);
            boolean newHolder = !DELIVERY.equals(parcel.custody()) || !Objects.equals(parcel.holder(), worker);
            if (newHolder) effects.add(label + " is with " + username(worker) + ".");
            db.sql("""
                    UPDATE delivery_package SET custody_status = 'DELIVERY', current_handler_user_id = :worker,
                        delivery_hold_reason = NULL, assigned_at = CASE WHEN assigned_delivery_user_id = :worker
                        THEN assigned_at ELSE clock_timestamp() END, assigned_delivery_user_id = :worker,
                        assigned_by_user_id = :actor, ready_since = NULL, delivery_detail_id = :detail
                    WHERE package_id = :id
                    """).param("id", id).param("worker", worker).param("actor", actor).param("detail", detail).update();
            Long pickupEvent = null;
            if (!keepReturn && !Objects.equals(currentPickupWorker(id), worker)) {
                pickupEvent = event(id, "PICKED_UP", worker, actor);
            }
            long pickup = lastPickup(id);
            var attempt = latestAttempt(id, pickup);
            if (target == OUT_FOR_DELIVERY) {
                recordAttempt(id, detail, worker, pickup, "IN_PROGRESS");
                effects.add("A delivery attempt starts for " + username(worker) + ".");
            } else if ((target == DELIVERY_FAILED || target == AWAITING_WAREHOUSE)
                    && (attempt == null || !"FAILED".equals(attempt.outcome()))) {
                attempt = recordAttempt(id, detail, worker, pickup, "FAILED");
                effects.add("A failed delivery attempt is recorded.");
            }
            if (target == AWAITING_WAREHOUSE && !keepReturn) {
                handBack.open(id, pickup, attempt.id(), worker, actor, reason, true);
                effects.add("A return waits for the Warehouse.");
            }
            return new SavedPackage(id, worker, newHolder, pickupEvent);
        }
        if (target == DELIVERED) {
            if (WAREHOUSE.equals(parcel.custody())) assignments.clear(id);
            long deliveryEvent = deliver(order, id, parcel.holder(), actor, effects);
            return new SavedPackage(id, null, false, deliveryEvent);
        }
        if (empty && !parcel.emptied()) effects.add(label + " is emptied.");
        db.sql("""
                UPDATE delivery_package SET custody_status = 'WAREHOUSE', current_handler_user_id = NULL,
                       delivery_hold_reason = NULL, assigned_delivery_user_id = NULL, assigned_at = NULL,
                       assigned_by_user_id = NULL, ready_since = NULL,
                       emptied_at = CASE WHEN :empty THEN COALESCE(emptied_at, clock_timestamp()) ELSE emptied_at END
                WHERE package_id = :id
                """).param("id", id).param("empty", empty).update();
        Long next = null;
        if (waitingForCollection) {
            next = assignments.assign(id, target == READY_FOR_REDELIVERY ? assignments.lastFailedWorker(id) : null, null);
            effects.add(next == null ? label + " waits for a Delivery Worker." : label + " is assigned to " + username(next) + ".");
        }
        return new SavedPackage(parcel.emptied() && !needsParcel ? null : id, next, false, receiveEvent);
    }

    private Parcel create(long order, String reference) {
        long id = db.sql("""
                INSERT INTO delivery_package (order_id, package_qr_code) VALUES (:order, :code) RETURNING package_id
                """).param("order", order).param("code", reference + "-PACKAGE").query(Long.class).single();
        return new Parcel(id, WAREHOUSE, null, false, null);
    }

    private void endAttempt(long id, String outcome, List<String> effects) {
        int ended = db.sql("""
                UPDATE delivery_attempt SET outcome = :outcome, end_time = clock_timestamp(), internal_note = 'Recorded by an Admin.',
                    failure_reason = CASE WHEN :outcome = 'FAILED' THEN 'OTHER' END
                WHERE package_id = :id AND outcome = 'IN_PROGRESS'
                """).param("id", id).param("outcome", outcome).update();
        if (ended != 0 && "STOPPED".equals(outcome)) effects.add("The delivery attempt in progress is stopped.");
    }

    private void reconcileReturn(long order, OpenReturn open, boolean keep, Long event, SharedOrderStatus target,
            long actor, String reason, List<String> effects) {
        if (keep) {
            db.sql("""
                    UPDATE delivery_return_receipt SET reason = :reason, failed_attempt = TRUE, recorded_by_user_id = :actor
                    WHERE return_id = :id
                    """).param("id", open.id()).param("reason", reason).param("actor", actor).update();
        } else if (target == READY_FOR_REDELIVERY || target == RETURN_DAMAGED) {
            db.sql("""
                    UPDATE delivery_return_receipt SET status = 'RECEIVED', received_at = clock_timestamp(),
                       received_by_user_id = :actor, receipt_event_id = :event, check_result = :target, condition = :condition
                    WHERE return_id = :id
                    """).param("id", open.id()).param("actor", actor).param("event", event, Types.BIGINT)
                    .param("target", target.name()).param("condition", target == READY_FOR_REDELIVERY ? "INTACT" : "DAMAGED").update();
            db.sql("""
                    INSERT INTO delivery_return_line (return_id, product_id, quantity, unavailable_quantity)
                    SELECT :id, product_id, quantity, 0 FROM order_item WHERE order_id = :order
                    """).param("id", open.id()).param("order", order).update();
            effects.add("The return counts as checked by an Admin.");
        } else {
            db.sql("""
                    UPDATE delivery_return_receipt SET status = 'CLOSED', received_at = clock_timestamp(), received_by_user_id = :actor
                    WHERE return_id = :id
                    """).param("id", open.id()).param("actor", actor).update();
            effects.add("The return that waits for the Warehouse is closed.");
        }
    }

    private long deliver(long order, long id, Long holder, long actor, List<String> effects) {
        var attempt = latestAttempt(id, null);
        if (attempt == null || !"DELIVERED".equals(attempt.outcome())) {
            attempt = recordAttempt(id, latestDetails(order), holder != null ? holder : actor, lastPickup(id), "DELIVERED");
        }
        if (db.sql("UPDATE delivery_proof SET delivery_used_for_outcome = TRUE WHERE delivery_attempt_id = :id")
                .param("id", attempt.id()).update() == 0) effects.add("The order counts as delivered without a proof.");
        long deliveryEvent = event(id, "DELIVERED", actor, actor);
        db.sql("""
                UPDATE delivery_package SET custody_status = 'RECIPIENT', current_handler_user_id = NULL,
                    delivery_hold_reason = NULL, ready_since = NULL WHERE package_id = :id
                """).param("id", id).update();
        return deliveryEvent;
    }

    private Attempt latestAttempt(long id, Long pickup) {
        return db.sql("""
                SELECT delivery_attempt_id, outcome FROM delivery_attempt
                WHERE package_id = :id AND (:pickup IS NULL OR pickup_custody_event_id = :pickup)
                ORDER BY start_time DESC, delivery_attempt_id DESC LIMIT 1
                """).param("id", id).param("pickup", pickup, Types.BIGINT).query((row, ignored) ->
                new Attempt(row.getLong(1), row.getString(2))).optional().orElse(null);
    }

    private Attempt recordAttempt(long id, long detail, long worker, Long pickup, String outcome) {
        return db.sql("""
                INSERT INTO delivery_attempt (package_id, delivery_detail_id, delivery_worker_user_id, pickup_custody_event_id,
                    start_time, end_time, outcome, failure_reason, delivery_managed, internal_note)
                SELECT :id, :detail, :worker, :pickup, moment, CASE WHEN :outcome <> 'IN_PROGRESS' THEN moment END, :outcome,
                    CASE WHEN :outcome = 'FAILED' THEN 'OTHER' END, TRUE, 'Recorded by an Admin.' FROM clock_timestamp() AS moment
                RETURNING delivery_attempt_id, outcome
                """).param("id", id).param("detail", detail).param("worker", worker).param("pickup", pickup, Types.BIGINT)
                .param("outcome", outcome).query((row, ignored) -> new Attempt(row.getLong(1), row.getString(2))).single();
    }

    private Long currentPickupWorker(long id) {
        return db.sql("""
                SELECT COALESCE((SELECT new_worker_user_id FROM delivery_assignment_history
                    WHERE package_id = :id AND assignment_kind = 'REASSIGNED_WHILE_HELD' AND assigned_at >= last_event.event_time
                    ORDER BY assigned_at DESC, assignment_id DESC LIMIT 1), last_event.actor_user_id)
                FROM (SELECT event_type, event_time, actor_user_id FROM package_custody_event WHERE package_id = :id
                      AND event_type IN ('PICKED_UP', 'RETURN_REQUESTED', 'RETURN_RECEIVED', 'DELIVERED')
                      ORDER BY event_time DESC, custody_event_id DESC LIMIT 1) last_event
                WHERE last_event.event_type = 'PICKED_UP'
                """).param("id", id).query(Long.class).optional().orElse(null);
    }

    private Long lastPickup(long id) {
        return db.sql("""
                SELECT custody_event_id FROM package_custody_event WHERE package_id = :id AND event_type = 'PICKED_UP'
                ORDER BY event_time DESC, custody_event_id DESC LIMIT 1
                """).param("id", id).query(Long.class).optional().orElse(null);
    }

    private long event(long id, String kind, long actor, long admin) {
        return db.sql("""
                INSERT INTO package_custody_event (package_id, event_type, actor_user_id, event_time, details)
                VALUES (:id, :kind, :actor, clock_timestamp(), jsonb_build_object('recordedByUserId', CAST(:admin AS BIGINT)))
                RETURNING custody_event_id
                """).param("id", id).param("kind", kind).param("actor", actor).param("admin", admin).query(Long.class).single();
    }

    private long latestDetails(long order) {
        return db.sql("""
                SELECT delivery_detail_id FROM order_delivery_detail WHERE order_id = :order ORDER BY version_no DESC LIMIT 1
                """).param("order", order).query(Long.class).single();
    }

    private String username(long id) {
        return db.sql("SELECT username FROM app_user WHERE user_id = :id").param("id", id).query(String.class).single();
    }

    record Parcel(long id, String custody, Long holder, boolean emptied, Long responsibleWorker) {}

    record OpenReturn(long id, long worker) {}

    record SavedPackage(Long id, Long responsibleWorker, boolean newHolder, Long stockCustodyEvent) {}

    private record Attempt(long id, String outcome) {}
}
