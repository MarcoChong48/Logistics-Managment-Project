package com.lms.backend.warehouse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.jayway.jsonpath.JsonPath;
import com.lms.backend.shared.fulfillment.PackageAssignments;
import java.time.OffsetDateTime;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.test.context.ActiveProfiles;

@ActiveProfiles("delivery-full")
class WarehouseDeliveryApiTest extends WarehouseApiTest {
    private static final String COLLECT = "/api/delivery/packages/collect";

    @Autowired private PackageAssignments assignments;

    @Test
    void packingAssignsByLoadAndCollectionReplaysAtLowPhysicalStock() throws Exception {
        disableExistingDrivers();
        var first = user("DELIVERY_WORKER");
        var second = user("DELIVERY_WORKER");
        var firstDriver = signIn(first);
        var secondDriver = signIn(second);
        var warehouse = signIn(user("WAREHOUSE_WORKER"));
        var otherWarehouse = signIn(user("WAREHOUSE_WORKER"));
        var order = order(2);
        var otherOrder = order(1);
        address(order);
        address(otherOrder);
        write(COLLECT, firstDriver, collect(order.reference() + "-PACKAGE", UUID.randomUUID()))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("DELIVERY_PACKAGE_NOT_FOUND"));
        String packageId = pack(order, 2, warehouse, first.username());
        String otherId = pack(otherOrder, 1, warehouse, second.username());
        assertEquals(first.id(), assigned(order));
        assertEquals(second.id(), assigned(otherOrder));
        read("/api/warehouse/orders/" + order.reference() + "/package/qr-code", warehouse)
                .andExpect(status().isOk()).andExpect(content().contentType("image/png"));
        read(taskPath(order), otherWarehouse).andExpect(status().isOk())
                .andExpect(jsonPath("$.canScan").value(false)).andExpect(jsonPath("$.packing.packageID").value(packageId));
        read("/api/delivery/workspace", firstDriver).andExpect(status().isOk())
                .andExpect(jsonPath("$.toCollect[0].id").value(packageId)).andExpect(jsonPath("$.stats.toCollect").value(1))
                .andExpect(jsonPath("$.pickupLists").doesNotExist());
        write(COLLECT, secondDriver, collect(packageId, UUID.randomUUID()))
                .andExpect(status().isForbidden()).andExpect(jsonPath("$.code").value("DELIVERY_PACKAGE_NOT_YOURS"))
                .andExpect(jsonPath("$.message").value("This package is assigned to another Delivery Worker."));
        write(COLLECT, firstDriver, "{\"code\":\"" + packageId + "\"}").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("DELIVERY_INVALID_INPUT"));

        db.sql("UPDATE payment SET amount = 0 WHERE payment_id = ?").param(order.paymentId()).update();
        write(COLLECT, firstDriver, collect(packageId, UUID.randomUUID())).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DELIVERY_CONFLICT"));
        db.sql("UPDATE payment SET amount = 10 WHERE payment_id = ?").param(order.paymentId()).update();
        db.sql("UPDATE inventory SET reserved_stock = 1 WHERE product_id = ?").param(order.productId()).update();
        write(COLLECT, firstDriver, collect(packageId, UUID.randomUUID())).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DELIVERY_CONFLICT"));
        db.sql("UPDATE inventory SET reserved_stock = 2 WHERE product_id = ?").param(order.productId()).update();
        db.sql("UPDATE inventory SET physical_stock = 1 WHERE product_id = ?").param(order.productId()).update();
        var request = UUID.randomUUID();
        var collection = collect(order.reference() + "-PACKAGE", request);
        write(COLLECT, firstDriver, collection).andExpect(status().isOk()).andExpect(jsonPath("$.packageId").value(packageId));
        write(COLLECT, firstDriver, collection).andExpect(status().isOk()).andExpect(jsonPath("$.packageId").value(packageId));
        write(COLLECT, firstDriver, collect(otherId, request)).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DELIVERY_CONFLICT"));
        write(COLLECT, firstDriver, collect(packageId, UUID.randomUUID())).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("DELIVERY_PACKAGE_COLLECTED"));
        assertStock(order, 0, 0);
        assertEquals(1L, db.sql("""
                SELECT count(*) FROM stock_movement WHERE product_id = ? AND movement_type = 'PICKUP' AND quantity_delta = -1
                  AND reserved_delta = -2 AND units = 2 AND physical_before = 1 AND physical_after = 0
                """).param(order.productId()).query(Long.class).single());
        assertTrue(db.sql("SELECT status = 'CONSUMED' AND consumed_at IS NOT NULL FROM stock_reservation WHERE payment_id = ?")
                .param(order.paymentId()).query(Boolean.class).single());
        read("/api/client/orders/" + order.reference() + "/tracking", signIn(order.client())).andExpect(status().isOk())
                .andExpect(jsonPath("$.orderStatus").value("SHIPPED"));
        read("/api/admin/orders/" + order.id(), signIn(user("ADMIN"))).andExpect(status().isOk());
    }

    @Test
    void oldestUnassignedPackageIsPickedUpWhenDeliveryOpensWorkspace() throws Exception {
        disableExistingDrivers();
        var admin = user("ADMIN");
        var warehouse = signIn(user("WAREHOUSE_WORKER"));
        var first = order(1);
        var second = order(1);
        String firstId = pack(first, 1, warehouse, null);
        String secondId = pack(second, 1, warehouse, null);
        assertEquals(2L, db.sql("""
                SELECT count(*) FROM notification WHERE recipient_user_id = ? AND type = 'ADMIN_PACKAGE_WAITING'
                  AND order_id IN (?, ?)
                """).param(admin.id()).param(first.id()).param(second.id()).query(Long.class).single());
        var worker = signIn(user("DELIVERY_WORKER"));
        read("/api/delivery/workspace", worker).andExpect(status().isOk())
                .andExpect(jsonPath("$.toCollect[0].id").value(firstId)).andExpect(jsonPath("$.toCollect[1].id").value(secondId));
        read("/api/delivery/workspace", worker).andExpect(status().isOk());
        assertEquals(2L, db.sql("""
                SELECT count(*) FROM notification WHERE recipient_user_id = ? AND type = 'WORKER_PACKAGE_TO_COLLECT'
                  AND order_id IN (?, ?)
                """).param(worker.userId()).param(first.id()).param(second.id()).query(Long.class).single());
    }

    @Test
    void losingTheLastActiveWorkerKeepsTheOriginalWaitingTime() throws Exception {
        disableExistingDrivers();
        var driver = user("DELIVERY_WORKER");
        var admin = user("ADMIN");
        var warehouse = signIn(user("WAREHOUSE_WORKER"));
        var first = order(1);
        var second = order(1);
        String firstId = pack(first, 1, warehouse, driver.username());
        var original = readySince(first);
        db.sql("UPDATE app_user SET account_status = 'BANNED' WHERE user_id = ?").param(driver.id()).update();
        String secondId = pack(second, 1, warehouse, null);
        assignments.lock();
        assignments.refreshWaiting();
        assignments.refreshWaiting();
        assertEquals(original, readySince(first));
        assertEquals(1L, db.sql("""
                SELECT count(*) FROM notification WHERE recipient_user_id = ? AND type = 'ADMIN_PACKAGE_WAITING' AND order_id = ?
                """).param(admin.id()).param(first.id()).query(Long.class).single());
        var replacement = signIn(user("DELIVERY_WORKER"));
        read("/api/delivery/workspace", replacement).andExpect(status().isOk())
                .andExpect(jsonPath("$.toCollect[0].id").value(firstId)).andExpect(jsonPath("$.toCollect[1].id").value(secondId));
    }

    @ParameterizedTest
    @ValueSource(strings = {"READY_FOR_REDELIVERY", "RETURN_DAMAGED", "CANCELLED"})
    void warehouseChecksReturnedUnitsAndReplaysWithoutDoubleStock(String expected) throws Exception {
        disableExistingDrivers();
        var first = user("DELIVERY_WORKER");
        var second = user("DELIVERY_WORKER");
        var firstDriver = signIn(first);
        var secondDriver = signIn(second);
        var warehouse = signIn(user("WAREHOUSE_WORKER"));
        var order = order(2);
        address(order);
        String packageId = pack(order, 2, warehouse, first.username());
        String parcel = "/api/delivery/packages/" + packageId;
        write(COLLECT, firstDriver, collect(packageId, UUID.randomUUID())).andExpect(status().isOk());
        write(parcel + "/start", firstDriver, request(UUID.randomUUID())).andExpect(status().isOk());
        write(parcel + "/return", firstDriver, """
                {"requestId":"%s","reason":"Package damaged"}
                """.formatted(UUID.randomUUID())).andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("DELIVERY_CONFLICT"));
        write(parcel + "/outcome", firstDriver, """
                {"requestId":"%s","outcome":"FAILED","reason":"WRONG_ADDRESS"}
                """.formatted(UUID.randomUUID())).andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("Failed attempt saved. Hand the package back to the warehouse."));

        String report = """
                {"requestId":"%s","reason":"Package brought back"}
                """.formatted(UUID.randomUUID());
        String returnId = JsonPath.read(write(parcel + "/return", firstDriver, report).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString(), "$.returnId");
        write(parcel + "/return", firstDriver, report).andExpect(status().isOk()).andExpect(jsonPath("$.returnId").value(returnId));
        read("/api/warehouse/returns/" + returnId, warehouse).andExpect(status().isOk())
                .andExpect(jsonPath("$.orderStatus").value("AWAITING_WAREHOUSE")).andExpect(jsonPath("$.packageID").value(packageId));
        read("/api/delivery/workspace", firstDriver).andExpect(status().isOk())
                .andExpect(jsonPath("$.returns[0].id").value(returnId)).andExpect(jsonPath("$.stats.pendingReturns").value(1));
        assertStock(order, 8, 0);
        if ("CANCELLED".equals(expected)) {
            write("/api/admin/orders/" + order.id() + "/status", signIn(user("ADMIN")), """
                    {"adminChangeOrderStatusNewStatus":"CANCELLED","adminChangeOrderStatusExpectedStatus":"AWAITING_WAREHOUSE",
                     "adminChangeOrderStatusReason":"Client requested cancellation"}
                    """).andExpect(status().isOk());
            read("/api/delivery/workspace", firstDriver).andExpect(status().isOk())
                    .andExpect(jsonPath("$.returns[0].bringBack").value(true));
        }
        int good = "RETURN_DAMAGED".equals(expected) ? 1 : 2;
        String check = "/api/warehouse/returns/" + returnId + "/check";
        write(check, warehouse, check("other-code", order.itemId(), good, UUID.randomUUID())).andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("WAREHOUSE_RETURN_CODE_WRONG"));
        UUID replay = UUID.randomUUID();
        String checked = check(packageId, order.itemId(), good, replay);
        write(check, warehouse, checked).andExpect(status().isOk()).andExpect(jsonPath("$.result").value(expected))
                .andExpect(jsonPath("$.returnRow.lineList[0].goodUnits").value(good));
        write(check, warehouse, checked).andExpect(status().isOk()).andExpect(jsonPath("$.result").value(expected));
        write(check, warehouse, check(packageId, order.itemId(), good, UUID.randomUUID())).andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("WAREHOUSE_RETURN_CHECKED"));
        assertStock(order, 8 + good, "CANCELLED".equals(expected) ? 0 : good);
        if ("RETURN_DAMAGED".equals(expected)) {
            assertEquals(1L, db.sql("""
                    SELECT count(*) FROM stock_movement WHERE product_id = ? AND movement_type = 'BROKEN' AND reason_code = 'MISSING'
                      AND quantity_delta = 0 AND reserved_delta = 0 AND units = 1
                    """).param(order.productId()).query(Long.class).single());
        }
        if ("READY_FOR_REDELIVERY".equals(expected)) {
            assertEquals(second.id(), assigned(order));
            write(COLLECT, secondDriver, collect(packageId, UUID.randomUUID())).andExpect(status().isOk());
            assertStock(order, 8, 0);
        }
    }

    @Test
    void formerDeliveryListRoutesAreGone() throws Exception {
        var driver = signIn(user("DELIVERY_WORKER"));
        for (String route : new String[]{"/claim", "/1/collect", "/1/cannot-collect", "/1/close"}) {
            write("/api/delivery/pickup-lists" + route, driver, "{}").andExpect(status().isNotFound());
        }
    }

    private void disableExistingDrivers() {
        db.sql("UPDATE app_user SET account_status = 'INACTIVE' WHERE role = 'DELIVERY_WORKER'").update();
    }

    private String pack(FixtureOrder order, int quantity, Session worker, String username) throws Exception {
        for (int unit = 0; unit < quantity; unit++) {
            scan(order, worker, order.sku(), UUID.randomUUID()).andExpect(status().isOk());
        }
        var packing = write(taskPath(order) + "/confirm-packing", worker, null).andExpect(status().isOk());
        if (username == null) packing.andExpect(jsonPath("$.task.packing.assignedDeliveryWorker").doesNotExist());
        else packing.andExpect(jsonPath("$.task.packing.assignedDeliveryWorker").value(username));
        return JsonPath.read(packing.andReturn().getResponse().getContentAsString(), "$.task.packing.packageID");
    }

    private long assigned(FixtureOrder order) {
        return db.sql("SELECT assigned_delivery_user_id FROM delivery_package WHERE order_id = ?")
                .param(order.id()).query(Long.class).single();
    }

    private OffsetDateTime readySince(FixtureOrder order) {
        return db.sql("SELECT ready_since FROM delivery_package WHERE order_id = ?")
                .param(order.id()).query(OffsetDateTime.class).single();
    }

    private void address(FixtureOrder order) {
        db.sql("""
                INSERT INTO order_delivery_detail (order_id, version_no, recipient_name, phone, address_text)
                VALUES (?, 1, 'Test recipient', '00000000', 'Test delivery address')
                """).param(order.id()).update();
    }

    private static String request(UUID request) {
        return "{\"requestId\":\"" + request + "\"}";
    }

    private static String collect(String code, UUID request) {
        return "{\"code\":\"" + code + "\",\"requestId\":\"" + request + "\"}";
    }

    private static String check(String code, long item, int good, UUID request) {
        return """
                {"packageCode":"%s","lines":[{"orderItemID":%d,"goodUnits":%d,"brokenUnits":0,"missingUnits":%d}],"requestId":"%s"}
                """.formatted(code, item, good, 2 - good, request);
    }

    private void assertStock(FixtureOrder order, int physical, int reserved) {
        assertTrue(db.sql("SELECT physical_stock = ? AND reserved_stock = ? FROM inventory WHERE product_id = ?")
                .param(physical).param(reserved).param(order.productId()).query(Boolean.class).single());
    }
}
