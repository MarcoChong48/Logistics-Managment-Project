package com.lms.backend.warehouse;

import static com.lms.backend.admin.common.AdminPrivateValueRule.adminHidePrivateValue;
import static com.lms.backend.warehouse.WarehouseInputs.fields;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

@Component
class WarehousePackingView {
    static final Set<String> WAITING = Set.of("READY_FOR_PICKUP", "READY_FOR_REDELIVERY");
    private static final Set<String> PACKING_STATUSES = Set.of("READY_FOR_PICKUP", "SHIPPED", "OUT_FOR_DELIVERY",
            "DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY", "RETURN_DAMAGED");

    private final JdbcTemplate db;
    private final WarehouseReturnsService returns;

    WarehousePackingView(JdbcTemplate db, WarehouseReturnsService returns) {
        this.db = db;
        this.returns = returns;
    }

    static boolean canView(WarehousePickingService.WarehouseTaskState state) {
        return PACKING_STATUSES.contains(state.orderStatus()) || ("PICKING_FAILED".equals(state.orderStatus())
                && state.confirmPackingTime() != null);
    }

    static boolean readOnlyStatus(String status) {
        return PACKING_STATUSES.contains(status) || "PICKING_FAILED".equals(status);
    }

    Map<String, Object> packing(WarehousePickingService.WarehouseTaskState state) {
        if (state.confirmPackingTime() == null) return null;
        var parcels = db.query("""
                SELECT p.package_id, p.package_qr_code, p.custody_status, p.ready_since, p.assigned_at,
                       assigned.username, holder.username
                FROM delivery_package p LEFT JOIN app_user assigned ON assigned.user_id = p.assigned_delivery_user_id
                LEFT JOIN app_user holder ON holder.user_id = p.current_handler_user_id
                WHERE p.order_id = ? AND p.emptied_at IS NULL
                """, (row, index) -> new Package(row.getLong(1), row.getString(2), row.getString(3),
                WarehouseReturnsService.instant(row, "ready_since"), WarehouseReturnsService.instant(row, "assigned_at"),
                row.getString(6), row.getString(7)), state.orderID());
        if (parcels.isEmpty()) return null;
        Package parcel = parcels.getFirst();
        var events = db.query("""
                SELECT CASE e.event_type WHEN 'PICKED_UP' THEN 'COLLECTED' WHEN 'RETURN_REQUESTED' THEN 'HANDED_BACK'
                           ELSE 'RETURN_CHECKED' END AS kind, e.event_time, u.username, r.reason
                FROM package_custody_event e LEFT JOIN app_user u ON u.user_id = e.actor_user_id
                LEFT JOIN LATERAL (
                    SELECT r.reason FROM delivery_return_receipt r
                    WHERE e.event_type = 'RETURN_REQUESTED' AND r.package_id = e.package_id
                      AND (r.return_id::text = e.details ->> 'returnId' OR (e.details ->> 'returnId' IS NULL
                        AND r.reported_at >= e.event_time AND r.reported_by_user_id = e.actor_user_id))
                    ORDER BY r.reported_at, r.return_id LIMIT 1
                ) r ON TRUE
                WHERE e.package_id = ? AND e.event_time >= ? AND e.event_type IN ('PICKED_UP','RETURN_REQUESTED','RETURN_RECEIVED')
                ORDER BY e.event_time, e.custody_event_id
                """, (row, index) -> fields("kind", row.getString(1), "time", row.getTimestamp(2).toInstant(),
                "username", row.getString(3), "reason", adminHidePrivateValue(row.getString(4))), parcel.id(),
                Timestamp.from(state.confirmPackingTime()));
        return fields("packageID", Long.toString(parcel.id()), "packageCode", parcel.code(),
                "packedBy", state.shownWorkerUsername(), "packedTime", state.confirmPackingTime(),
                "isRedelivery", events.stream().anyMatch(event -> "COLLECTED".equals(event.get("kind"))),
                "waitsForCollection", "WAREHOUSE".equals(parcel.custody()) && WAITING.contains(state.orderStatus()),
                "readyTime", parcel.ready(), "assignedDeliveryWorker", parcel.assigned(), "assignedTime", parcel.assignedAt(),
                "heldBy", parcel.holder(), "eventList", events, "returnCheck", returns.latestCheck(parcel.id(), state.confirmPackingTime()));
    }

    Map<String, Object> failure(WarehousePickingService.WarehouseTaskState state) {
        if (!"PICKING_FAILED".equals(state.orderStatus())) return null;
        var rows = db.query("""
                SELECT t.failed_at, t.failure_reason, t.failure_note, u.username
                FROM picking_task t LEFT JOIN app_user u ON u.user_id = t.failed_by_user_id
                WHERE t.picking_task_id = ? AND t.failed_at IS NOT NULL
                """, (row, index) -> new Failure(row.getTimestamp(1).toInstant(), row.getString(2), row.getString(3),
                row.getString(4)), state.pickingTaskID());
        if (rows.isEmpty()) return null;
        Failure failure = rows.getFirst();
        var units = db.query("""
                SELECT i.order_item_id, p.sku, p.name, SUM(m.units) FROM stock_movement m
                JOIN order_item i ON i.order_id = m.order_id AND i.product_id = m.product_id
                JOIN product p ON p.product_id = i.product_id
                WHERE m.order_id = ? AND m.movement_type = 'BROKEN' AND m.event_time >= ?
                GROUP BY i.order_item_id, p.sku, p.name ORDER BY i.order_item_id
                """, (row, index) -> fields("orderItemID", row.getLong(1), "sku", row.getString(2), "productName", row.getString(3),
                "units", row.getLong(4)), state.orderID(), Timestamp.from(failure.time()));
        return fields("reason", failure.reason(), "note", adminHidePrivateValue(failure.note()),
                "failedBy", failure.worker(), "failedTime", failure.time(), "lineList", units);
    }

    List<WarehouseActivityRow> timeline(WarehousePickingService.WarehouseTaskState state) {
        var events = new java.util.ArrayList<>(db.query("""
                SELECT e.event_time, e.event_type, r.condition FROM package_custody_event e
                JOIN delivery_package p USING (package_id)
                LEFT JOIN delivery_return_receipt r ON r.receipt_event_id = e.custody_event_id
                WHERE p.order_id = ? AND e.event_type IN ('PICKED_UP','RETURN_REQUESTED','RETURN_RECEIVED','DELIVERED')
                ORDER BY e.event_time, e.custody_event_id
                """, (row, index) -> switch (row.getString(2)) {
                    case "PICKED_UP" -> eventRow(row.getTimestamp(1).toInstant(), state.orderReference(), "COLLECTED",
                            "Collected for delivery.");
                    case "RETURN_REQUESTED" -> eventRow(row.getTimestamp(1).toInstant(), state.orderReference(), "HANDED_BACK",
                            "Handed back to the warehouse.");
                    case "RETURN_RECEIVED" -> eventRow(row.getTimestamp(1).toInstant(), state.orderReference(), "RETURN_CHECKED",
                            "DAMAGED".equals(row.getString(3)) ? "Return checked: items broken or missing." : "Return checked: all items good.");
                    default -> eventRow(row.getTimestamp(1).toInstant(), state.orderReference(), "DELIVERED", "Delivered.");
                }, state.orderID()));
        events.addAll(db.query("""
                SELECT DISTINCT event_time FROM audit_log WHERE target_type = 'ORDER' AND target_id = ?::text
                    AND (action = 'PICKING_CANCELLED' OR (action = 'ORDER_STATUS_CHANGED' AND new_value ->> 'newStatus' = 'PICKING_FAILED'))
                """, (row, index) -> eventRow(row.getTimestamp(1).toInstant(), state.orderReference(), "PICKING_FAILED", "Picking cancelled."),
                state.orderID()));
        return events;
    }

    private static WarehouseActivityRow eventRow(Instant time, String reference, String kind, String text) {
        return new WarehouseActivityRow(time, reference, kind, text);
    }

    private record Package(long id, String code, String custody, Instant ready, Instant assignedAt, String assigned, String holder) {}
    private record Failure(Instant time, String reason, String note, String worker) {}
}
