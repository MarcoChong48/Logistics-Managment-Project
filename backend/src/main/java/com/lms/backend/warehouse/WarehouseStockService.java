package com.lms.backend.warehouse;

import static com.lms.backend.admin.common.AdminPrivateValueRule.adminHidePrivateValue;
import static com.lms.backend.warehouse.WarehouseInputs.*;

import com.lms.backend.shared.fulfillment.SharedStockLedger;
import com.lms.backend.shared.log.SharedAuditLogWriter;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class WarehouseStockService {
    private static final String PRODUCT = """
            SELECT p.product_id, p.sku, p.name, i.physical_stock, i.reserved_stock,
                   p.low_stock_threshold, p.listing_status
            FROM product p JOIN inventory i USING (product_id)
            """;
    private static final String MOVES = """
            SELECT m.movement_id, m.movement_type, COALESCE(m.units, ABS(m.quantity_delta)) AS units,
                   m.physical_before, m.physical_after, u.username, m.event_time, m.reason_code, m.note,
                   COALESCE(o.order_reference, historical.order_reference) AS order_reference
            FROM stock_movement m LEFT JOIN app_user u ON u.user_id = m.actor_user_id
            LEFT JOIN customer_order o ON o.order_id = m.order_id
            LEFT JOIN delivery_package p ON p.package_id = m.package_id
            LEFT JOIN customer_order historical ON historical.order_id = p.order_id
            WHERE m.product_id = ? AND m.movement_type IN ('RESTOCK','COUNT','BROKEN','PUT_BACK','PICKUP')
            ORDER BY m.event_time DESC, m.movement_id DESC LIMIT ?
            """;
    private static final Set<String> BROKEN_REASONS = Set.of("BROKEN", "DAMAGED_IN_STORAGE", "EXPIRED", "OTHER");

    private final JdbcTemplate db;
    private final WarehouseCommands commands;
    private final SharedStockLedger ledger;
    private final SharedAuditLogWriter audit;

    WarehouseStockService(JdbcTemplate db, WarehouseCommands commands, SharedStockLedger ledger, SharedAuditLogWriter audit) {
        this.db = db;
        this.commands = commands;
        this.ledger = ledger;
        this.audit = audit;
    }

    @Transactional(readOnly = true)
    Map<String, Object> list() {
        var products = db.query(PRODUCT + " ORDER BY p.sku, p.product_id LIMIT 1001", this::readProduct);
        return fields("productRowList", products.stream().limit(1000).map(this::answer).toList(), "isLimited", products.size() > 1000);
    }

    @Transactional(readOnly = true)
    Map<String, Object> history(long productId) {
        product(productId, false);
        return fields("movementRowList", moves(productId, 20));
    }

    @Transactional
    Map<String, Object> change(long actor, long productId, String action, Map<String, Object> body) {
        requestId(body.get("requestId"));
        Product product = product(productId, true);
        return commands.run(actor, action, Long.toString(productId), body, () -> changeOnce(actor, action, body, product));
    }

    private Map<String, Object> changeOnce(long actor, String action, Map<String, Object> body, Product product) {
        String sku = product.sku();
        int amount = units(body.get("units"));
        int adjusted;
        String reason = text(body.get("reason"));
        String note = text(body.get("note"));
        String reasonCode = null;
        String description;
        String auditAction;
        switch (action) {
            case "RESTOCK" -> {
                if (amount < 1 || amount > 100000 || amount > Integer.MAX_VALUE - product.physical()) {
                    throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_UNITS_INVALID", "Enter 1 to 100,000 units.");
                }
                checkNote(body.get("note"), note);
                adjusted = amount;
                description = "Restock recorded: " + amount + " units of " + sku + ". Physical stock is now ";
                auditAction = "STOCK_RESTOCKED";
            }
            case "COUNT" -> {
                amount = units(body.get("counted"));
                if (amount < 0 || amount > 9999999) {
                    throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_COUNT_INVALID", "Enter the counted units, 0 or more.");
                }
                if (characters(reason) < 5 || characters(reason) > 300) {
                    throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_REASON_INVALID", "Write a reason of 5 to 300 characters.");
                }
                adjusted = amount - product.physical();
                note = reason;
                description = "Count recorded: physical stock of " + sku + " is now ";
                auditAction = "STOCK_COUNTED";
            }
            case "BROKEN" -> {
                if (product.physical() == 0) {
                    throw error(HttpStatus.CONFLICT, "WAREHOUSE_STOCK_EMPTY",
                            "There is no physical stock of " + sku + " to record as broken.");
                }
                if (amount < 1 || amount > product.physical()) {
                    throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_UNITS_INVALID", "Enter 1 to " + product.physical() + " units.");
                }
                if (!BROKEN_REASONS.contains(reason)) {
                    throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_REASON_INVALID", "Choose Broken, Damaged in storage, Expired or Other.");
                }
                checkNote(body.get("note"), note);
                if ("OTHER".equals(reason) && note.isEmpty()) {
                    throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_NOTE_INVALID", "Write a note for Other.");
                }
                reasonCode = reason;
                adjusted = -amount;
                description = "Broken items recorded: " + amount + " units of " + sku + ". Physical stock is now ";
                auditAction = "STOCK_BROKEN_RECORDED";
            }
            default -> throw new IllegalArgumentException("Unknown stock command");
        }
        var balance = ledger.record(product.id(), null, null, null, actor, action, amount, adjusted, 0, reasonCode,
                note.isEmpty() ? null : note);
        audit.sharedWriteAuditLog(actor, auditAction, "PRODUCT", Long.toString(product.id()),
                Map.of("physicalStock", balance.before()), fields("physicalStock", balance.after(), "units", amount,
                        "reason", reasonCode, "note", adminHidePrivateValue(note)));
        return fields("message", description + balance.after() + ".", "product", answer(product(product.id(), false)));
    }

    private static void checkNote(Object input, String note) {
        if ((input != null && !(input instanceof String)) || characters(note) > 300) {
            throw error(HttpStatus.BAD_REQUEST, "WAREHOUSE_NOTE_INVALID", "Use at most 300 characters.");
        }
    }

    private Product product(long productId, boolean lock) {
        var products = db.query(PRODUCT + " WHERE p.product_id = ?" + (lock ? " FOR UPDATE OF i" : ""), this::readProduct,
                productId);
        if (products.isEmpty()) {
            throw error(HttpStatus.NOT_FOUND, "WAREHOUSE_PRODUCT_NOT_FOUND", "This product could not be found.");
        }
        return products.getFirst();
    }

    private Product readProduct(ResultSet row, int index) throws SQLException {
        return new Product(row.getLong(1), row.getString(2), row.getString(3), row.getInt(4), row.getInt(5),
                row.getInt(6), row.getString(7));
    }

    private Map<String, Object> answer(Product product) {
        int available = product.physical() - product.reserved();
        var lastMove = moves(product.id(), 1);
        return fields("productID", Long.toString(product.id()), "sku", product.sku(), "name", product.name(),
                "physicalStock", product.physical(), "reservedStock", product.reserved(), "availableStock", Math.max(0, available),
                "shortfall", Math.max(0, -available), "lowStockThreshold", product.threshold(), "listingStatus", product.status(),
                "lastMove", lastMove.isEmpty() ? null : lastMove.getFirst());
    }

    private List<Map<String, Object>> moves(long productId, int limit) {
        return db.query(MOVES, (row, index) -> fields("movementID", row.getString(1), "kind", row.getString(2),
                "units", row.getInt(3), "physicalBefore", row.getObject(4), "physicalAfter", row.getObject(5),
                "username", row.getString(6), "time", row.getTimestamp(7).toInstant(), "reason", row.getString(8),
                "note", adminHidePrivateValue(row.getString(9)), "orderReference", row.getString(10)), productId, limit);
    }

    private record Product(long id, String sku, String name, int physical, int reserved, int threshold, String status) {}
}
