package com.lms.backend.delivery.collect;

import static com.lms.backend.delivery.support.DeliveryValues.bad;
import static com.lms.backend.delivery.support.DeliveryValues.conflict;
import static com.lms.backend.delivery.support.DeliveryValues.fields;

import com.lms.backend.delivery.support.DeliveryCommands;
import com.lms.backend.shared.database.FulfillmentEligibility;
import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.fulfillment.PackageAssignments;
import com.lms.backend.shared.fulfillment.PackageCode;
import com.lms.backend.shared.fulfillment.SharedStockLedger;
import com.lms.backend.shared.log.SharedAuditLogWriter;
import com.lms.backend.shared.notification.ClientNotificationWriter;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
@Profile("delivery-full")
class DeliveryCollectionService {
    private final JdbcTemplate db;
    private final DeliveryCommands commands;
    private final PackageAssignments assignments;
    private final FulfillmentEligibility eligibility;
    private final SharedStockLedger stock;
    private final SharedAuditLogWriter audit;
    private final ClientNotificationWriter notifications;

    DeliveryCollectionService(JdbcTemplate db, DeliveryCommands commands, PackageAssignments assignments,
            FulfillmentEligibility eligibility, SharedStockLedger stock, SharedAuditLogWriter audit,
            ClientNotificationWriter notifications) {
        this.db = db;
        this.commands = commands;
        this.assignments = assignments;
        this.eligibility = eligibility;
        this.stock = stock;
        this.audit = audit;
        this.notifications = notifications;
    }

    Map<String, Object> collect(long actor, Map<String, Object> body) {
        String code = PackageCode.fromRequest(body.get("code"));
        if (code.isBlank()) throw bad("Enter code.");
        if (code.length() > 160) throw bad("Invalid code.");
        return commands.run(actor, "COLLECT", "PACKAGE", body, () -> collectOnce(actor, code));
    }

    private Map<String, Object> collectOnce(long actor, String code) {
        assignments.refreshWaiting();
        var packageKeys = db.query("""
                SELECT package_id, order_id FROM delivery_package
                WHERE package_qr_code = ? OR package_id = ? ORDER BY (package_qr_code = ?) DESC LIMIT 1
                """, (row, index) -> new PackageKey(row.getLong(1), row.getLong(2)), code, PackageCode.numericId(code), code);
        if (packageKeys.isEmpty()) {
            throw new SharedRuleException(HttpStatus.NOT_FOUND, "DELIVERY_PACKAGE_NOT_FOUND", "No package has this code.");
        }
        PackageKey key = packageKeys.getFirst();
        var order = db.queryForObject("""
                SELECT order_reference, order_status FROM customer_order WHERE order_id = ? FOR UPDATE
                """, (row, index) -> new ReadyOrder(row.getString(1), row.getString(2)), key.orderId());
        var parcel = db.queryForObject("""
                SELECT custody_status, current_handler_user_id, assigned_delivery_user_id, emptied_at IS NOT NULL
                FROM delivery_package WHERE package_id = ? FOR UPDATE
                """, (row, index) -> new ReadyPackage(row.getString(1), row.getObject(2, Long.class),
                        row.getObject(3, Long.class), row.getBoolean(4)), key.id());
        if (Objects.equals(parcel.holder(), actor)) {
            throw new SharedRuleException(HttpStatus.CONFLICT, "DELIVERY_PACKAGE_COLLECTED", "You already collected this package.");
        }
        if (parcel.holder() != null || (parcel.assigned() != null && !Objects.equals(parcel.assigned(), actor))) {
            throw new SharedRuleException(HttpStatus.FORBIDDEN, "DELIVERY_PACKAGE_NOT_YOURS",
                    "This package is assigned to another Delivery Worker.");
        }
        if (!"WAREHOUSE".equals(parcel.custody()) || parcel.emptied() || !Objects.equals(parcel.assigned(), actor)
                || !List.of("READY_FOR_PICKUP", "READY_FOR_REDELIVERY").contains(order.status())) {
            throw new SharedRuleException(HttpStatus.CONFLICT, "DELIVERY_PACKAGE_NOT_READY",
                    "This package is not ready for collection.");
        }
        long paymentId = eligibility.heldPayment(key.orderId())
                .orElseThrow(() -> conflict("Warehouse must reconcile the payment and held reservations before pickup."));
        Long detail = db.queryForList("""
                SELECT delivery_detail_id FROM order_delivery_detail WHERE order_id = ?
                ORDER BY version_no DESC, delivery_detail_id DESC LIMIT 1
                """, Long.class, key.orderId()).stream().findFirst()
                .orElseThrow(() -> conflict("The delivery address is missing."));
        var allocations = lockStock(key.orderId(), paymentId);
        long event = db.queryForObject("""
                INSERT INTO package_custody_event (package_id, event_type, actor_user_id, event_time)
                VALUES (?, 'PICKED_UP', ?, clock_timestamp()) RETURNING custody_event_id
                """, Long.class, key.id(), actor);
        for (Allocation allocation : allocations) {
            var line = allocation.line();
            stock.consume(allocation.reservations());
            stock.record(line.productId(), key.orderId(), key.id(), event, actor, "PICKUP", line.units(),
                    -line.units(), -line.units(), null, null);
        }
        db.update("""
                UPDATE delivery_package SET custody_status = 'DELIVERY', current_handler_user_id = ?,
                    delivery_detail_id = ?, ready_since = NULL WHERE package_id = ?
                """, actor, detail, key.id());
        db.update("UPDATE customer_order SET order_status = 'SHIPPED' WHERE order_id = ?", key.orderId());
        audit.sharedWriteAuditLog(actor, "DELIVERY_COLLECT_PACKAGE", "DELIVERY_PACKAGE", Long.toString(key.id()),
                null, Map.of("status", "SHIPPED"));
        notifications.shipped(key.orderId(), event);
        return fields("message", "Package " + key.id() + " is collected.", "packageId", Long.toString(key.id()),
                "orderReference", order.reference());
    }

    private List<Allocation> lockStock(long orderId, long paymentId) {
        var lines = db.query("""
                SELECT order_item_id, product_id, quantity FROM order_item WHERE order_id = ? ORDER BY product_id
                """, (row, index) -> new OrderLine(row.getLong(1), row.getLong(2), row.getInt(3)), orderId);
        var allocations = lines.stream().map(line -> new Allocation(line, stock.lockReservations(line.id(), "HELD"))).toList();
        for (Allocation allocation : allocations) {
            var line = allocation.line();
            var reservations = allocation.reservations();
            if (reservations.stream().mapToLong(SharedStockLedger.Reservation::units).sum() != line.units()
                    || reservations.stream().anyMatch(reservation -> !Objects.equals(reservation.paymentId(), paymentId))) {
                throw conflict("Warehouse must reconcile the stock reservation before pickup.");
            }
            int reserved = db.queryForList("SELECT reserved_stock FROM inventory WHERE product_id = ? FOR UPDATE",
                    Integer.class, line.productId()).stream().findFirst().orElse(0);
            if (reserved < line.units()) throw conflict("Warehouse must reconcile the stock reservation before pickup.");
        }
        return allocations;
    }

    private record PackageKey(long id, long orderId) {}
    private record ReadyOrder(String reference, String status) {}
    private record ReadyPackage(String custody, Long holder, Long assigned, boolean emptied) {}
    private record OrderLine(long id, long productId, int units) {}
    private record Allocation(OrderLine line, List<SharedStockLedger.Reservation> reservations) {}
}
