package com.lms.backend.warehouse;

import static com.lms.backend.warehouse.WarehouseInputs.fields;

import com.lms.backend.shared.login.SharedCurrentUserReader;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/warehouse")
class WarehouseOperationsController {
    private static final String WAITING_PACKAGE = """
            p.custody_status = 'WAREHOUSE' AND p.emptied_at IS NULL
              AND o.order_status IN ('READY_FOR_PICKUP','READY_FOR_REDELIVERY')
            """;
    private final JdbcTemplate db;
    private final SharedCurrentUserReader users;
    private final WarehouseReturnsService returns;
    private final WarehouseStockService stock;

    WarehouseOperationsController(JdbcTemplate db, SharedCurrentUserReader users, WarehouseReturnsService returns,
            WarehouseStockService stock) {
        this.db = db;
        this.users = users;
        this.returns = returns;
        this.stock = stock;
    }

    @GetMapping("/work")
    @Transactional(readOnly = true)
    Map<String, Object> work() {
        var counts = db.queryForObject("""
                SELECT (SELECT COUNT(*) FROM delivery_package p JOIN customer_order o USING (order_id) WHERE %s) AS ready,
                    (SELECT COUNT(*) FROM delivery_return_receipt WHERE status = 'AWAITING_WAREHOUSE') AS returns,
                    (SELECT COUNT(*) FROM inventory WHERE reserved_stock > physical_stock) AS shortfall,
                    (SELECT COUNT(*) FROM inventory i JOIN product p USING (product_id) WHERE p.listing_status = 'ACTIVE'
                        AND GREATEST(0, i.physical_stock - i.reserved_stock) < p.low_stock_threshold) AS low,
                    (SELECT COUNT(*) FROM shortage_case WHERE case_status IN ('OPEN','WAITING_RESTOCK')) AS shortages
                """.formatted(WAITING_PACKAGE), (row, index) -> fields("readyForPickup", row.getLong("ready"),
                "returnsToCheck", row.getLong("returns"), "shortfall", row.getLong("shortfall"), "lowStock", row.getLong("low"),
                "openShortages", row.getLong("shortages")));
        counts.put("shortfallProducts", db.query("""
                SELECT p.product_id, p.sku, p.name, i.reserved_stock - i.physical_stock AS shortfall
                FROM inventory i JOIN product p USING (product_id) WHERE i.reserved_stock > i.physical_stock
                ORDER BY shortfall DESC, p.sku, p.product_id LIMIT 5
                """, (row, index) -> fields("productID", row.getString(1), "sku", row.getString(2), "name", row.getString(3),
                "shortfall", row.getInt(4))));
        return counts;
    }

    @GetMapping("/ready-packages")
    @Transactional(readOnly = true)
    Map<String, Object> readyPackages() {
        var packages = db.query("""
                SELECT p.package_id,p.package_qr_code,o.order_reference,o.order_status,p.ready_since,p.assigned_at,
                       u.username,(SELECT COALESCE(SUM(i.quantity), 0) FROM order_item i WHERE i.order_id = o.order_id) AS units
                FROM delivery_package p JOIN customer_order o USING (order_id)
                LEFT JOIN app_user u ON u.user_id = p.assigned_delivery_user_id
                WHERE %s ORDER BY p.ready_since NULLS LAST, p.package_id LIMIT 201
                """.formatted(WAITING_PACKAGE), (row, index) -> fields("packageID", row.getString(1), "packageCode", row.getString(2),
                "orderReference", row.getString(3), "orderStatus", row.getString(4), "readyTime", WarehouseReturnsService.instant(row,
                        "ready_since"), "assignedTime", WarehouseReturnsService.instant(row, "assigned_at"),
                "assignedDeliveryWorker", row.getString(7), "units", row.getLong(8)));
        return fields("packageRowList", packages.stream().limit(200).toList(), "isLimited", packages.size() > 200);
    }

    @GetMapping("/returns")
    Map<String, Object> returns() {
        return returns.list();
    }

    @GetMapping("/returns/{returnID}")
    Map<String, Object> returnDetail(@PathVariable("returnID") long id) {
        return returns.detail(id);
    }

    @PostMapping("/returns/{returnID}/check")
    Map<String, Object> checkReturn(@PathVariable("returnID") long id, @RequestBody Map<String, Object> body) {
        return returns.check(userId(), id, body);
    }

    @GetMapping("/stock")
    Map<String, Object> stock() {
        return stock.list();
    }

    @GetMapping("/stock/{productID}/movements")
    Map<String, Object> stockHistory(@PathVariable("productID") long id) {
        return stock.history(id);
    }

    @PostMapping("/stock/{productID}/restock")
    Map<String, Object> restock(@PathVariable("productID") long id, @RequestBody Map<String, Object> body) {
        return stock.change(userId(), id, "RESTOCK", body);
    }

    @PostMapping("/stock/{productID}/count")
    Map<String, Object> count(@PathVariable("productID") long id, @RequestBody Map<String, Object> body) {
        return stock.change(userId(), id, "COUNT", body);
    }

    @PostMapping("/stock/{productID}/broken")
    Map<String, Object> broken(@PathVariable("productID") long id, @RequestBody Map<String, Object> body) {
        return stock.change(userId(), id, "BROKEN", body);
    }

    private long userId() {
        return users.sharedReadCurrentUser().userID();
    }
}
