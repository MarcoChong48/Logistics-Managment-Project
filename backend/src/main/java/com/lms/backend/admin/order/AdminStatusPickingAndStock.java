package com.lms.backend.admin.order;

import static com.lms.backend.shared.value.SharedOrderStatus.*;

import java.sql.Types;
import java.util.List;
import java.util.Objects;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.lms.backend.shared.fulfillment.SharedStockLedger;
import com.lms.backend.shared.value.SharedOrderStatus;

@Component
class AdminStatusPickingAndStock {
    private final JdbcClient db;
    private final SharedStockLedger ledger;

    AdminStatusPickingAndStock(JdbcClient db, SharedStockLedger ledger) {
        this.db = db;
        this.ledger = ledger;
    }

    Task lockTask(long order) {
        Task task = db.sql("""
                SELECT picking_task_id, task_status, confirm_packing_time IS NOT NULL
                FROM picking_task WHERE order_id = :order FOR UPDATE
                """).param("order", order).query((row, ignored) -> new Task(row.getLong(1), row.getString(2),
                        row.getBoolean(3), null)).optional().orElse(null);
        if (task == null) return null;
        Long worker = db.sql("""
                SELECT worker_user_id FROM picking_assignment_history
                WHERE picking_task_id = :task AND ended_at IS NULL FOR UPDATE
                """).param("task", task.id()).query(Long.class).optional().orElse(null);
        return new Task(task.id(), task.status(), task.wasPacked(), worker);
    }

    void reconcileUnits(long order, Units target, Long payment, long actor, AdminStatusPackages.SavedPackage parcel,
            List<String> effects) {
        db.sql("""
                SELECT stock.reservation_id FROM stock_reservation stock JOIN order_item item USING (order_item_id)
                WHERE item.order_id = :order AND stock.status IN ('HELD', 'CONSUMED')
                ORDER BY item.product_id, stock.reservation_id FOR UPDATE OF stock
                """).param("order", order).query(Long.class).list();
        var lines = db.sql("""
                SELECT item.order_item_id, item.product_id, item.quantity,
                       COALESCE(SUM(stock.quantity) FILTER (WHERE stock.status = 'HELD'), 0) AS held,
                       COALESCE(SUM(stock.quantity) FILTER (WHERE stock.status = 'CONSUMED'), 0) AS gone
                FROM order_item item LEFT JOIN stock_reservation stock USING (order_item_id)
                WHERE item.order_id = :order GROUP BY item.order_item_id ORDER BY item.product_id
                """).param("order", order).query((row, ignored) -> new Line(row.getLong(1), row.getLong(2),
                        row.getInt(3), row.getInt(4), row.getInt(5))).list();
        long back = 0, held = 0, free = 0, left = 0;
        for (Line line : lines) {
            var missing = line.quantity() - line.held() - line.gone();
            switch (target) {
                case OUT -> {
                    if (line.held() > 0) {
                        db.sql("""
                                UPDATE stock_reservation SET status = 'CONSUMED', consumed_at = clock_timestamp()
                                WHERE order_item_id = :item AND status = 'HELD'
                                """).param("item", line.item()).update();
                        move(line, order, actor, parcel, "PICKUP", line.held(), -line.held(), -line.held());
                    }
                    if (missing > 0) {
                        db.sql("""
                                INSERT INTO stock_reservation (order_item_id, payment_id, quantity, status, reserved_at, consumed_at)
                                SELECT :item, :payment, :missing, 'CONSUMED', moment, moment FROM clock_timestamp() AS moment
                                """).param("item", line.item()).param("payment", payment, Types.BIGINT)
                                .param("missing", missing).update();
                        move(line, order, actor, parcel, "PICKUP", missing, -missing, 0);
                    }
                    left += line.held() + missing;
                }
                case HELD -> {
                    if (line.gone() > 0) {
                        db.sql("""
                                UPDATE stock_reservation SET status = 'HELD', consumed_at = NULL
                                WHERE order_item_id = :item AND status = 'CONSUMED'
                                """).param("item", line.item()).update();
                        move(line, order, actor, parcel, "PUT_BACK", line.gone(), line.gone(), line.gone());
                    }
                    if (missing > 0) {
                        db.sql("""
                                INSERT INTO stock_reservation (order_item_id, quantity, status, reserved_at)
                                VALUES (:item, :missing, 'HELD', clock_timestamp())
                                """).param("item", line.item()).param("missing", missing).update();
                        move(line, order, actor, parcel, "RESERVE", null, 0, missing);
                    }
                    db.sql("UPDATE stock_reservation SET payment_id = :payment WHERE order_item_id = :item AND status = 'HELD'")
                            .param("payment", payment, Types.BIGINT).param("item", line.item()).update();
                    back += line.gone();
                    held += line.gone() + missing;
                }
                case FREE -> {
                    if (line.gone() > 0) move(line, order, actor, parcel, "PUT_BACK", line.gone(), line.gone(), 0);
                    if (line.held() > 0) move(line, order, actor, parcel, "RESERVATION_RELEASED", null, 0, -line.held());
                    db.sql("""
                            UPDATE stock_reservation SET status = 'RELEASED', released_at = clock_timestamp(), consumed_at = NULL
                            WHERE order_item_id = :item AND status IN ('HELD', 'CONSUMED')
                            """).param("item", line.item()).update();
                    back += line.gone();
                    free += line.gone() + line.held();
                }
            }
        }
        sayUnits(effects, back, "counts as back in the warehouse.", "count as back in the warehouse.");
        sayUnits(effects, held, "is held for this order.", "are held for this order.");
        sayUnits(effects, free, "is free for other orders again.", "are free for other orders again.");
        sayUnits(effects, left, "leaves the warehouse.", "leave the warehouse.");
        if (held > 0) {
            effects.addAll(db.sql("""
                    SELECT sku || ' then has a shortfall of ' || (reserved_stock - physical_stock) || '.'
                    FROM order_item JOIN inventory USING (product_id) JOIN product USING (product_id)
                    WHERE order_id = :order AND reserved_stock > physical_stock ORDER BY sku
                    """).param("order", order).query(String.class).list());
        }
    }

    private void move(Line line, long order, long actor, AdminStatusPackages.SavedPackage parcel, String kind,
            Integer units, int physical, int reserved) {
        boolean changesCustody = "PICKUP".equals(kind) || "PUT_BACK".equals(kind);
        ledger.record(line.product(), order, parcel.id(), changesCustody ? parcel.stockCustodyEvent() : null,
                actor, kind, units, physical, reserved, null, null);
    }

    private void sayUnits(List<String> effects, long amount, String singular, String plural) {
        if (amount > 0) effects.add(amount == 1 ? "1 unit " + singular : amount + " units " + plural);
    }

    void reconcileTask(long order, Task task, SharedOrderStatus target, Long worker, long actor,
            String reason, List<String> effects) {
        if (task == null) {
            if (target == AWAITING_PAYMENT || target == READY_FOR_PICKING || target == CANCELLED) return;
            long taskId = db.sql("INSERT INTO picking_task (order_id) VALUES (:order) RETURNING picking_task_id")
                    .param("order", order).query(Long.class).single();
            task = new Task(taskId, "PENDING", false, null);
        }
        long taskId = task.id();
        boolean retained = target == PICKING && Objects.equals(task.worker(), worker);
        if (task.worker() != null && !retained) {
            db.sql("UPDATE picking_assignment_history SET ended_at = clock_timestamp() WHERE picking_task_id = :task AND ended_at IS NULL")
                    .param("task", taskId).update();
            effects.add("The picking task is taken off " + username(task.worker()) + ".");
        }
        switch (target) {
            case AWAITING_PAYMENT, READY_FOR_PICKING -> reset(order, task, target == READY_FOR_PICKING, actor, effects);
            case PICKING -> {
                db.sql("""
                        UPDATE picking_task SET task_status = 'IN_PROGRESS', start_time = COALESCE(start_time, clock_timestamp()),
                            confirm_packing_time = NULL, failed_at = NULL, failed_by_user_id = NULL, failure_reason = NULL, failure_note = NULL
                        WHERE picking_task_id = :task
                        """).param("task", taskId).update();
                if (!retained) {
                    db.sql("""
                            INSERT INTO picking_assignment_history (picking_task_id, worker_user_id, assigned_at)
                            VALUES (:task, :worker, clock_timestamp())
                            """).param("task", taskId).param("worker", worker).update();
                    effects.add("The picking task goes to " + username(worker) + ".");
                }
            }
            case PICKING_FAILED -> db.sql("""
                    UPDATE picking_task SET task_status = 'FAILED', failed_at = clock_timestamp(), failed_by_user_id = :actor,
                           failure_reason = 'OTHER', failure_note = :reason WHERE picking_task_id = :task
                    """).param("actor", actor).param("reason", reason).param("task", taskId).update();
            case CANCELLED -> db.sql("UPDATE picking_task SET task_status = 'CANCELLED' WHERE picking_task_id = :task")
                    .param("task", taskId).update();
            default -> pack(order, task, actor, effects);
        }
    }

    private void reset(long order, Task task, boolean open, long actor, List<String> effects) {
        db.sql("""
                INSERT INTO picking_scan_history (picking_task_id, order_item_id, worker_user_id, scanned_identifier,
                    scan_time, result, reason, original_scan_id)
                SELECT picking_task_id, order_item_id, :actor, scanned_identifier, clock_timestamp(), 'REVERSED', 'Reset by an Admin.', scan_id
                FROM picking_scan_history scan WHERE picking_task_id = :task AND result = 'ACCEPTED'
                  AND NOT EXISTS (SELECT 1 FROM picking_scan_history reversal WHERE reversal.original_scan_id = scan.scan_id)
                """).param("actor", actor).param("task", task.id()).update();
        db.sql("UPDATE order_item SET picked_quantity = 0 WHERE order_id = :order").param("order", order).update();
        db.sql("""
                UPDATE picking_task SET task_status = 'PENDING', start_time = NULL, confirm_packing_time = NULL, failed_at = NULL,
                       failed_by_user_id = NULL, failure_reason = NULL, failure_note = NULL WHERE picking_task_id = :task
                """).param("task", task.id()).update();
        if (!"PENDING".equals(task.status())) {
            effects.add(open ? "The picking task opens again with nothing picked." : "The picking task is closed.");
        }
    }

    private void pack(long order, Task task, long actor, List<String> effects) {
        db.sql("""
                INSERT INTO picking_scan_history (picking_task_id, order_item_id, worker_user_id, scanned_identifier,
                    scan_time, result, reason)
                SELECT :task, item.order_item_id, :actor, product.sku, clock_timestamp(), 'ACCEPTED', 'Recorded by an Admin.'
                FROM order_item item JOIN product USING (product_id)
                CROSS JOIN LATERAL generate_series(1, item.quantity - item.picked_quantity)
                WHERE item.order_id = :order
                """).param("task", task.id()).param("actor", actor).param("order", order).update();
        db.sql("UPDATE order_item SET picked_quantity = quantity WHERE order_id = :order").param("order", order).update();
        if (!task.wasPacked()) {
            db.sql("""
                    INSERT INTO picking_assignment_history (picking_task_id, worker_user_id, assigned_at, ended_at)
                    SELECT :task, :actor, moment, moment FROM clock_timestamp() AS moment
                    """).param("task", task.id()).param("actor", actor).update();
            effects.add("Picking and packing are recorded as done by an Admin.");
        }
        db.sql("""
                UPDATE picking_task SET task_status = 'PACKED', start_time = COALESCE(start_time, clock_timestamp()),
                    confirm_packing_time = COALESCE(confirm_packing_time, clock_timestamp()),
                    failed_at = NULL, failed_by_user_id = NULL, failure_reason = NULL, failure_note = NULL
                WHERE picking_task_id = :task
                """).param("task", task.id()).update();
    }

    private String username(long id) {
        return db.sql("SELECT username FROM app_user WHERE user_id = :id").param("id", id).query(String.class).single();
    }

    enum Units { HELD, OUT, FREE }

    record Task(long id, String status, boolean wasPacked, Long worker) {}

    private record Line(long item, long product, int quantity, int held, int gone) {}
}
