package com.lms.backend.warehouse;

import static com.lms.backend.admin.common.AdminPrivateValueRule.adminHidePrivateValue;
import static com.lms.backend.warehouse.WarehouseInputs.*;

import com.lms.backend.shared.fulfillment.ChangedOrderGuard;
import com.lms.backend.shared.fulfillment.PackageAssignments;
import com.lms.backend.shared.fulfillment.PackageCode;
import com.lms.backend.shared.fulfillment.SharedStockLedger;
import com.lms.backend.shared.log.SharedAuditLogWriter;
import com.lms.backend.shared.notification.ClientNotificationWriter;
import com.lms.backend.shared.notification.SharedNotificationType;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class WarehouseReturnsService {
    private static final String RECEIPTS = """
            SELECT r.return_id, r.pickup_event_id, r.reason, r.status, r.reported_at, r.failed_attempt,
                   r.recorded_by_user_id, r.check_result, r.received_at, r.check_note,
                   p.package_id, p.package_qr_code, p.custody_status, o.order_id, o.order_reference, o.order_status,
                   reporter.username AS reporter, checker.username AS checker
            FROM delivery_return_receipt r JOIN delivery_package p USING (package_id)
            JOIN customer_order o USING (order_id)
            JOIN app_user reporter ON reporter.user_id = r.reported_by_user_id
            LEFT JOIN app_user checker ON checker.user_id = r.received_by_user_id
            """;
    private final JdbcTemplate db;
    private final WarehouseCommands commands;
    private final PackageAssignments assignments;
    private final SharedStockLedger ledger;
    private final SharedAuditLogWriter audit;
    private final ClientNotificationWriter notifications;
    private final ChangedOrderGuard changed;

    WarehouseReturnsService(JdbcTemplate db, WarehouseCommands commands, PackageAssignments assignments,
            SharedStockLedger ledger, SharedAuditLogWriter audit, ClientNotificationWriter notifications,
            ChangedOrderGuard changed) {
        this.db = db;
        this.commands = commands;
        this.assignments = assignments;
        this.ledger = ledger;
        this.audit = audit;
        this.notifications = notifications;
        this.changed = changed;
    }

    @Transactional(readOnly = true)
    Map<String, Object> list() {
        var waiting = db.query(RECEIPTS + " WHERE r.status = 'AWAITING_WAREHOUSE' ORDER BY r.reported_at, r.return_id",
                this::readReceipt);
        var checked = db.query(RECEIPTS + """
                WHERE r.status = 'RECEIVED' AND r.received_at >= now() - INTERVAL '7 days'
                ORDER BY r.received_at DESC, r.return_id DESC LIMIT 50
                """, this::readReceipt);
        return fields("waitingRowList", waiting.stream().map(this::answer).toList(),
                "checkedRowList", checked.stream().map(this::answer).toList());
    }

    @Transactional(readOnly = true)
    Map<String, Object> detail(long id) {
        return answer(receipt(id));
    }

    @Transactional
    Map<String, Object> check(long actor, long returnId, Map<String, Object> body) {
        assignments.lock();
        requestId(body.get("requestId"));
        Receipt target = receipt(returnId);
        db.queryForList("SELECT order_id FROM customer_order WHERE order_id = ? FOR UPDATE", Long.class, target.orderId());
        db.queryForList("SELECT package_id FROM delivery_package WHERE package_id = ? FOR UPDATE", Long.class, target.packageId());
        db.queryForList("SELECT return_id FROM delivery_return_receipt WHERE return_id = ? FOR UPDATE", Long.class, returnId);
        return commands.run(actor, "CHECK_RETURN", Long.toString(returnId), body, () -> checkOnce(actor, receipt(returnId), body));
    }

    private Map<String, Object> checkOnce(long actor, Receipt receipt, Map<String, Object> body) {
        if (!"AWAITING_WAREHOUSE".equals(receipt.status())) {
            throw error(HttpStatus.CONFLICT, "WAREHOUSE_RETURN_CHECKED", "CLOSED".equals(receipt.status())
                    ? "An Admin closed this return." : "This return was already checked.");
        }
        boolean cancelled = "CANCELLED".equals(receipt.orderStatus());
        if ((!cancelled && !"AWAITING_WAREHOUSE".equals(receipt.orderStatus())) || !"DELIVERY".equals(receipt.custody())) {
            changed.check(receipt.orderId(), "WAREHOUSE");
            throw error(HttpStatus.CONFLICT, "WAREHOUSE_RETURN_CHECKED", "An Admin closed this return.");
        }
        if (!PackageCode.matches(PackageCode.fromRequest(body.get("packageCode")), receipt.packageId(), receipt.code())) {
            throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_RETURN_CODE_WRONG", "This is not the package of this return.");
        }
        String note = text(body.get("note"));
        if ((body.get("note") != null && !(body.get("note") instanceof String)) || characters(note) > 600) {
            throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_NOTE_INVALID", "Use at most 600 characters.");
        }

        List<Item> items = items(receipt);
        var byId = new LinkedHashMap<Long, Counts>();
        for (Object input : lines(body)) {
            if (!(input instanceof Map<?, ?> line)) {
                byId.put(null, Counts.INVALID);
                continue;
            }
            Long id = id(line.get("orderItemID"));
            Counts value = new Counts(units(line.get("goodUnits")), units(line.get("brokenUnits")), units(line.get("missingUnits")));
            if (byId.putIfAbsent(id, value) != null) byId.put(id, Counts.INVALID);
        }
        List<Counts> checked = new ArrayList<>();
        for (Item item : items) {
            Counts count = byId.remove(item.id());
            if (count == null || !count.matches(item.quantity())) throw invalid(item);
            checked.add(count);
        }
        if (!byId.isEmpty() || items.isEmpty()) {
            throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_RETURN_UNITS_INVALID", "Enter the units of each order line.");
        }

        boolean damaged = checked.stream().anyMatch(count -> count.broken() > 0 || count.missing() > 0);
        String result = cancelled ? "CANCELLED" : damaged ? "RETURN_DAMAGED" : "READY_FOR_REDELIVERY";
        long event = db.queryForObject("""
                INSERT INTO package_custody_event (package_id, event_type, actor_user_id, event_time, details)
                VALUES (?, 'RETURN_RECEIVED', ?, clock_timestamp(), jsonb_build_object('returnId', CAST(? AS BIGINT)))
                RETURNING custody_event_id
                """, Long.class, receipt.packageId(), actor, receipt.id());
        db.update("""
                UPDATE delivery_package SET custody_status = 'WAREHOUSE', current_handler_user_id = NULL,
                    delivery_hold_reason = NULL, emptied_at = CASE WHEN ? THEN clock_timestamp() ELSE NULL END
                WHERE package_id = ?
                """, cancelled, receipt.packageId());
        db.update("""
                UPDATE delivery_return_receipt SET status = 'RECEIVED', received_at = clock_timestamp(), received_by_user_id = ?,
                    receipt_event_id = ?, check_note = ?, check_result = ?, condition = ? WHERE return_id = ?
                """, actor, event, blankToNull(note), result, damaged ? "DAMAGED" : "INTACT", receipt.id());
        var allocations = items.stream().map(item -> ledger.lockReservations(item.id(), "CONSUMED")).toList();
        var auditLines = new ArrayList<Map<String, Object>>();
        for (int index = 0; index < items.size(); index++) {
            Item item = items.get(index);
            Counts count = checked.get(index);
            ledger.keepHeld(allocations.get(index), cancelled ? 0 : count.good());
            recordStock(actor, receipt, event, item, count, cancelled, blankToNull(note));
            db.update("""
                    INSERT INTO delivery_return_line (return_id, product_id, quantity, unavailable_quantity, missing_quantity)
                    VALUES (?, ?, ?, ?, ?)
                    """, receipt.id(), item.productId(), item.quantity(), count.broken() + count.missing(), count.missing());
            auditLines.add(fields("sku", item.sku(), "goodUnits", count.good(), "brokenUnits", count.broken(), "missingUnits", count.missing()));
        }
        db.update("UPDATE customer_order SET order_status = ? WHERE order_id = ?", result, receipt.orderId());
        audit.sharedWriteAuditLog(actor, "RETURN_CHECKED", "ORDER", Long.toString(receipt.orderId()), null,
                fields("orderReference", receipt.reference(), "result", result, "units", auditLines, "note", adminHidePrivateValue(note)));
        String message;
        if (cancelled) {
            assignments.clear(receipt.packageId());
            message = "The good items are back in stock. Order " + receipt.reference() + " stays cancelled.";
        } else if (damaged) {
            assignments.clear(receipt.packageId());
            assignments.notifyActive("ADMIN", receipt.orderId(), receipt.reference(), receipt.packageId(),
                    SharedNotificationType.ADMIN_RETURN_DAMAGED);
            message = "Items are broken or missing. An Admin refunds and cancels order " + receipt.reference() + ".";
        } else {
            Long previousFailure = assignments.lastFailedWorker(receipt.packageId());
            Long preferred = assignments.preferredAfterReturn(receipt.packageId(), receipt.pickupEventId());
            assignments.assign(receipt.packageId(), previousFailure, preferred);
            notifications.readyForRedelivery(receipt.orderId(), event);
            message = "All items are good. Order " + receipt.reference() + " is ready for redelivery.";
        }
        return fields("result", result, "message", message, "returnRow", detail(receipt.id()));
    }

    private void recordStock(long actor, Receipt receipt, long event, Item item, Counts count, boolean cancelled, String note) {
        if (count.good() > 0) {
            ledger.record(item.productId(), receipt.orderId(), receipt.packageId(), event, actor, "PUT_BACK",
                    count.good(), count.good(), cancelled ? 0 : count.good(), null, null);
        }
        if (count.broken() > 0) {
            ledger.record(item.productId(), receipt.orderId(), receipt.packageId(), event, actor, "BROKEN",
                    count.broken(), 0, 0, "BROKEN", note);
        }
        if (count.missing() > 0) {
            ledger.record(item.productId(), receipt.orderId(), receipt.packageId(), event, actor, "BROKEN",
                    count.missing(), 0, 0, "MISSING", note);
        }
    }

    Map<String, Object> latestCheck(long packageId, Instant since) {
        return db.query(RECEIPTS + """
                WHERE p.package_id = ? AND r.status = 'RECEIVED' AND r.check_result IS NOT NULL AND r.received_at >= ?
                ORDER BY r.received_at DESC, r.return_id DESC LIMIT 1
                """, this::readReceipt, packageId, java.sql.Timestamp.from(since)).stream().findFirst()
                .map(receipt -> fields("result", receipt.result(), "checkedBy", receipt.checker(), "checkedTime", receipt.checkedAt(),
                        "note", adminHidePrivateValue(receipt.note()), "lineList", lineAnswers(receipt))).orElse(null);
    }

    private Receipt receipt(long id) {
        return db.query(RECEIPTS + " WHERE r.return_id = ?", this::readReceipt, id).stream().findFirst().orElseThrow(() ->
                error(HttpStatus.NOT_FOUND, "WAREHOUSE_RETURN_NOT_FOUND", "This return could not be found."));
    }

    private Receipt readReceipt(ResultSet row, int index) throws SQLException {
        return new Receipt(row.getLong("return_id"), row.getLong("pickup_event_id"), row.getLong("package_id"),
                row.getLong("order_id"), row.getString("package_qr_code"), row.getString("custody_status"), row.getString("order_reference"),
                row.getString("order_status"), row.getString("status"), row.getString("reporter"), instant(row, "reported_at"),
                row.getString("reason"), row.getBoolean("failed_attempt"), row.getObject("recorded_by_user_id") != null,
                row.getString("check_result"), row.getString("checker"), instant(row, "received_at"), row.getString("check_note"));
    }

    private Map<String, Object> answer(Receipt receipt) {
        return fields("returnID", Long.toString(receipt.id()), "packageID", Long.toString(receipt.packageId()),
                "packageCode", receipt.code(), "orderReference", receipt.reference(), "orderStatus", receipt.orderStatus(),
                "status", receipt.status(), "handedBackBy", receipt.reporter(), "handedBackTime", receipt.reportedAt(),
                "reason", adminHidePrivateValue(receipt.reason()), "failedAttempt", receipt.failed(), "recordedByAdmin", receipt.admin(),
                "result", receipt.result(), "checkedBy", receipt.checker(), "checkedTime", receipt.checkedAt(),
                "note", adminHidePrivateValue(receipt.note()), "lineList", lineAnswers(receipt));
    }

    private List<Map<String, Object>> lineAnswers(Receipt receipt) {
        return items(receipt).stream().map(item -> fields("orderItemID", item.id(), "sku", item.sku(),
                "productName", item.name(), "quantity", item.quantity(), "goodUnits", item.good(),
                "brokenUnits", item.broken(), "missingUnits", item.missing())).toList();
    }

    private List<Item> items(Receipt receipt) {
        return db.query("""
                SELECT i.order_item_id, i.product_id, p.sku, p.name, i.quantity, r.quantity - r.unavailable_quantity AS good,
                       r.unavailable_quantity - r.missing_quantity AS broken, r.missing_quantity
                FROM order_item i JOIN product p USING (product_id)
                LEFT JOIN delivery_return_line r ON r.product_id = i.product_id AND r.return_id = ?
                WHERE i.order_id = ? ORDER BY i.product_id
                """, (row, index) -> new Item(row.getLong(1), row.getLong(2), row.getString(3), row.getString(4), row.getInt(5),
                row.getObject(6, Integer.class), row.getObject(7, Integer.class), row.getObject(8, Integer.class)), receipt.id(),
                receipt.orderId());
    }

    private static RuntimeException invalid(Item item) {
        return error(HttpStatus.BAD_REQUEST, "WAREHOUSE_RETURN_UNITS_INVALID",
                "The good, broken and missing units of " + item.sku() + " must add up to " + item.quantity() + ".");
    }

    static Instant instant(ResultSet row, String field) throws SQLException {
        var value = row.getTimestamp(field);
        return value == null ? null : value.toInstant();
    }

    private static String blankToNull(String value) {
        return value.isEmpty() ? null : value;
    }

    private record Receipt(long id, long pickupEventId, long packageId, long orderId, String code, String custody, String reference,
            String orderStatus, String status, String reporter, Instant reportedAt, String reason, boolean failed, boolean admin,
            String result, String checker, Instant checkedAt, String note) {}

    private record Item(long id, long productId, String sku, String name, int quantity, Integer good, Integer broken, Integer missing) {}

    private record Counts(int good, int broken, int missing) {
        private static final Counts INVALID = new Counts(-1, -1, -1);

        private boolean matches(int expected) {
            return good >= 0 && broken >= 0 && missing >= 0 && (long) good + broken + missing == expected;
        }
    }
}
