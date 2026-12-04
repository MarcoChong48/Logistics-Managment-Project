// TEMPORARY TEST CODE - remove before integration
// Stage 7 checks delivery stages and worker assignments through the Admin APIs.
package com.lms.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;
import java.util.stream.StreamSupport;

import org.junit.jupiter.api.Test;

import tools.jackson.databind.JsonNode;

class AdminDeliveryCaseFlowCheckTest extends SharedFlowCheck {
    private static final String CASES = "/api/admin/failed-delivery-cases";
    private static final String CASE_PREFIX = "adminSearchFailedDeliveryCase";
    private static final String HELD = "/api/admin/held-packages";
    private static final String HELD_PREFIX = "adminSearchHeldPackage";
    private static final String ORDERS = "/api/admin/orders/";
    private static final String REASON = "Reassign this package for the current shift.";
    private static final Pattern REFERENCE = Pattern.compile("TEST-[0-9]+");

    @Test
    void showsEachStageAndFiltersRepeatedFailures() {
        Session session = admin();
        String failed = createCase(session, "DELIVERY_FAILED", 1);
        String awaiting = createCase(session, "AWAITING_WAREHOUSE", 2);
        String redelivery = createCase(session, "READY_FOR_REDELIVERY", 2);
        String damaged = createCase(session, "RETURN_DAMAGED", 1);
        List<Case> fixtures = List.of(new Case(failed, "DELIVERY_FAILED", 1), new Case(awaiting, "AWAITING_WAREHOUSE", 2),
                new Case(redelivery, "READY_FOR_REDELIVERY", 2), new Case(damaged, "RETURN_DAMAGED", 1));
        for (Case fixture : fixtures) {
            JsonNode row = find(rows(session, CASES + "?adminSearchFailedDeliveryCaseFilter=" + fixture.status(), CASE_PREFIX),
                    "orderReference", fixture.reference());
            assertEquals(fixture.status(), row.path("orderStatus").asText());
            assertTrue(row.path("packageID").asLong() > 0);
            assertEquals(fixture.failures(), row.path(CASE_PREFIX + "FailureCount").asInt());
            assertEquals(fixture.failures() >= 2, row.path(CASE_PREFIX + "IsRepeatedFailure").asBoolean());
            assertTrue(row.path(CASE_PREFIX + "OrderIsPaid").asBoolean());
            Instant.parse(row.path(CASE_PREFIX + "StageTime").asText());
            assertFalse(row.has(CASE_PREFIX + "WaitingFlag"));
            assertFalse(row.has(CASE_PREFIX + "PendingInstructionID"));
        }
        var flagged = rows(session, CASES + "?adminSearchFailedDeliveryCaseFilter=FLAGGED", CASE_PREFIX).stream()
                .map(row -> row.path("orderReference").asText()).toList();
        assertTrue(flagged.containsAll(List.of(awaiting, redelivery)));
        assertFalse(flagged.contains(failed));
        assertFalse(flagged.contains(damaged));

        var all = rows(session, CASES, CASE_PREFIX);
        for (int index = 1; index < all.size(); index++) {
            Instant prior = Instant.parse(all.get(index - 1).path(CASE_PREFIX + "StageTime").asText());
            Instant current = Instant.parse(all.get(index).path(CASE_PREFIX + "StageTime").asText());
            assertFalse(prior.isAfter(current));
        }
        assertEquals(2, session.get(CASES).expect(200).json().path(CASE_PREFIX + "ReviewFailureCount").asInt());
        session.get(CASES + "?adminSearchFailedDeliveryCaseFilter=NEEDS_DECISION").expect(400).code("ADMIN_INPUT_INVALID");

        Reply csv = session.get(CASES + "/csv?adminSearchFailedDeliveryCaseFilter=AWAITING_WAREHOUSE").expect(200);
        assertTrue(csv.header("Content-Disposition").contains("admin-failed-delivery-cases-"));
        assertTrue(csv.body().contains(CASE_PREFIX + "StageTime"));
        assertTrue(csv.body().contains(awaiting));
        assertFalse(csv.body().contains(failed));
        assertFalse(csv.body().contains("PRIVATE"));
        assertFalse(session.get(CASES).expect(200).body().contains("PRIVATE"));
    }

    @Test
    void keepsPhysicalCustodyOnReassignmentAndRefusesCancellationReassignment() {
        Session session = admin();
        String reference = createCase(session, "AWAITING_WAREHOUSE", 1);
        JsonNode held = find(rows(session, HELD, HELD_PREFIX), HELD_PREFIX + "OrderReference", reference);
        long packageId = held.path("packageID").asLong();
        long holder = held.path("currentHandlerUserID").asLong();
        String worker = testUser(session, "DELIVERY_WORKER")[0];
        long replacement = userID(worker);
        String reassignment = HELD + "/" + packageId + "/reassign";
        Map<String, Object> input = Map.of("adminReassignDeliveryNewWorkerUserID", replacement,
                "adminReassignDeliveryReason", REASON);
        JsonNode outcome = session.post(reassignment, input).expect(200).json();
        assertEquals(worker, outcome.path("adminDecidedRowWorkerUsername").asText());
        held = find(rows(session, HELD, HELD_PREFIX), HELD_PREFIX + "OrderReference", reference);
        long order = held.path("orderID").asLong();
        assertEquals(holder, held.path("currentHandlerUserID").asLong());
        assertEquals(replacement, held.path(HELD_PREFIX + "ResponsibleWorkerUserID").asLong());
        assertEquals("REASSIGNED_WHILE_HELD", database.sql("""
                SELECT assignment_kind FROM delivery_assignment_history WHERE package_id = :id ORDER BY assignment_id DESC LIMIT 1
                """).param("id", packageId).query(String.class).single());
        session.post(reassignment, input).expect(409).code("ADMIN_WORKER_NOT_ALLOWED");
        session.post(ORDERS + order + "/status", Map.of("adminChangeOrderStatusExpectedStatus", "AWAITING_WAREHOUSE",
                "adminChangeOrderStatusNewStatus", "CANCELLED", "adminChangeOrderStatusReason", REASON)).expect(200);
        held = find(rows(session, HELD, HELD_PREFIX), HELD_PREFIX + "OrderReference", reference);
        assertEquals("CANCELLED", held.path(HELD_PREFIX + "OrderStatus").asText());
        assertEquals(holder, held.path("currentHandlerUserID").asLong());
        session.post(reassignment, input).expect(409).code("ADMIN_PACKAGE_STATE_CONFLICT");
    }

    @Test
    void changesTheCollectorOfWaitingPackagesAndReportsWorkload() {
        Session session = admin();
        String reference = createCase(session, "READY_FOR_REDELIVERY", 2);
        JsonNode failed = find(rows(session, CASES, CASE_PREFIX), "orderReference", reference);
        long id = failed.path("packageID").asLong();
        long order = failed.path("orderID").asLong();
        Long oldWorker = database.sql("SELECT assigned_delivery_user_id FROM delivery_package WHERE package_id = :id")
                .param("id", id).query(Long.class).single();
        String username = testUser(session, "DELIVERY_WORKER")[0];
        long newWorker = userID(username);
        String change = "/api/admin/packages/" + id + "/delivery-worker";
        Map<String, Object> body = Map.of("adminChangeDeliveryWorkerNewWorkerUserID", newWorker,
                "adminChangeDeliveryWorkerReason", REASON);
        assertEquals("Package " + id + " is now assigned to " + username + ".",
                session.post(change, body).expect(200).json().path("message").asText());
        session.post(change, body).expect(409).code("ADMIN_WORKER_NOT_ALLOWED");
        long warehouse = userID(testUser(session, "WAREHOUSE_WORKER")[0]);
        session.post(change, Map.of("adminChangeDeliveryWorkerNewWorkerUserID", warehouse,
                "adminChangeDeliveryWorkerReason", REASON)).expect(409).code("ADMIN_WORKER_NOT_ALLOWED");
        long inactive = userID(testUser(session, "DELIVERY_WORKER")[0]);
        session.post(USERS + "/" + inactive + "/ban", Map.of("adminBanUserReason", REASON)).expect(200);
        session.post(change, Map.of("adminChangeDeliveryWorkerNewWorkerUserID", inactive,
                "adminChangeDeliveryWorkerReason", REASON)).expect(409).code("ADMIN_WORKER_NOT_ALLOWED");
        var workers = session.get(HELD + "/worker-workload").expect(200).json().path("adminViewDeliveryWorkerWorkloadRowList");
        var workload = StreamSupport.stream(workers.spliterator(), false)
                .filter(row -> row.path("userID").asLong() == newWorker).findFirst().orElseThrow();
        assertTrue(workload.path("adminViewDeliveryWorkerWorkloadWaitingPackageCount").asInt() >= 1);
        assertTrue(hasNotice(order, oldWorker, "WORKER_PACKAGE_MOVED"));
        assertTrue(hasNotice(order, newWorker, "WORKER_PACKAGE_TO_COLLECT"));
        assertEquals("CHANGED_AT_WAREHOUSE", database.sql("""
                SELECT assignment_kind FROM delivery_assignment_history WHERE package_id = :id ORDER BY assignment_id DESC LIMIT 1
                """).param("id", id).query(String.class).single());

        database.sql("""
                UPDATE delivery_package SET assigned_delivery_user_id = NULL, assigned_at = NULL, assigned_by_user_id = NULL
                WHERE package_id = :id
                """).param("id", id).update();
        assertTrue(session.get(ORDERS + order).expect(200).json().path("adminViewOrderPackage")
                .path("adminViewOrderPackageIsWaitingForDeliveryWorker").asBoolean());
        session.post(change, body).expect(200);
        session.post(ORDERS + order + "/status", Map.of("adminChangeOrderStatusExpectedStatus", "READY_FOR_REDELIVERY",
                "adminChangeOrderStatusNewStatus", "SHIPPED", "adminChangeOrderStatusReason", REASON,
                "adminChangeOrderStatusWorkerUserID", newWorker)).expect(200);
        session.post(change, body).expect(409).code("ADMIN_PACKAGE_STATE_CONFLICT");
        var detail = session.get(ORDERS + order).expect(200).json();
        var timeline = detail.path("adminViewOrderTimelineList");
        assertEquals(id, detail.path("adminViewOrderPackage").path("packageID").asLong());
        List<String> kinds = StreamSupport.stream(timeline.spliterator(), false)
                .map(row -> row.path("adminViewOrderTimelineKind").asText()).toList();
        assertTrue(kinds.containsAll(List.of("PACKAGE_ASSIGNED", "DELIVERY_WORKER_CHANGED", "STATUS_CHANGED")));
        assertTrue(recordsCustodyStockMovement(order, id, "PICKUP", "PICKED_UP"));
        session.post(ORDERS + order + "/status", Map.of("adminChangeOrderStatusExpectedStatus", "SHIPPED",
                "adminChangeOrderStatusNewStatus", "READY_FOR_PICKING", "adminChangeOrderStatusReason", REASON)).expect(200);
        assertTrue(recordsCustodyStockMovement(order, id, "PUT_BACK", "RETURN_RECEIVED"));
    }

    @Test
    void damagedStageUsesTheCurrentReceiptAndFallsBackToAnAdminChange() {
        Session session = admin();
        String reference = createCase(session, "AWAITING_WAREHOUSE", 1);
        JsonNode awaiting = find(rows(session, CASES, CASE_PREFIX), "orderReference", reference);
        long order = awaiting.path("orderID").asLong();
        String statusPath = ORDERS + order + "/status";
        session.post(statusPath, Map.of("adminChangeOrderStatusExpectedStatus", "AWAITING_WAREHOUSE",
                "adminChangeOrderStatusNewStatus", "RETURN_DAMAGED", "adminChangeOrderStatusReason", REASON)).expect(200);
        var checked = database.sql("""
                SELECT received_at FROM delivery_return_receipt WHERE package_id = :id AND status = 'RECEIVED'
                """).param("id", awaiting.path("packageID").asLong()).query(OffsetDateTime.class).single();
        assertEquals(checked.toInstant(), damagedStageTime(session, reference));

        session.post(statusPath, Map.of("adminChangeOrderStatusExpectedStatus", "RETURN_DAMAGED",
                "adminChangeOrderStatusNewStatus", "READY_FOR_PICKING", "adminChangeOrderStatusReason", REASON)).expect(200);
        session.post(statusPath, Map.of("adminChangeOrderStatusExpectedStatus", "READY_FOR_PICKING",
                "adminChangeOrderStatusNewStatus", "RETURN_DAMAGED", "adminChangeOrderStatusReason", REASON)).expect(200);
        var changed = database.sql("""
                SELECT event_time FROM audit_log WHERE action = 'ORDER_STATUS_CHANGED' AND target_id = :id
                ORDER BY audit_id DESC LIMIT 1
                """).param("id", Long.toString(order)).query(OffsetDateTime.class).single();
        assertEquals(changed.toInstant(), damagedStageTime(session, reference));
    }

    private Instant damagedStageTime(Session session, String reference) {
        var cases = rows(session, CASES + "?adminSearchFailedDeliveryCaseFilter=RETURN_DAMAGED", CASE_PREFIX);
        return Instant.parse(find(cases, "orderReference", reference).path(CASE_PREFIX + "StageTime").asText());
    }

    @Test
    void refusesRemovedDecisionsAndProtectsTheStageQueue() {
        Session session = admin();
        for (String route : List.of(CASES + "/123/reminder", CASES + "/123/client-instruction",
                "/api/admin/client-instructions/123/approve-redelivery",
                "/api/admin/client-instructions/123/approve-cancellation", "/api/admin/client-instructions/123/reject")) {
            session.post(route, Map.of()).expect(404);
        }

        String[] credentials = testUser(session, "WAREHOUSE_WORKER");
        Session worker = browser();
        worker.login(credentials[0], credentials[1]).expect(200);
        worker.change(credentials[1], "StageSevenPicker42Own", "StageSevenPicker42Own").expect(200);
        worker.login(credentials[0], "StageSevenPicker42Own").expect(200);
        worker.get(CASES).expect(403).code("SHARED_ACCESS_DENIED");
    }

    private String createCase(Session session, String status, int failures) {
        String message = session.tool("failed-delivery-case", Map.of(
                "adminTemporaryCreateFailedDeliveryCaseFailureCount", failures,
                "adminTemporaryCreateFailedDeliveryCaseStage", status)).expect(200).json().path("message").asText();
        var match = REFERENCE.matcher(message);
        assertTrue(match.find(), message);
        return match.group();
    }

    private List<JsonNode> rows(Session session, String address, String prefix) {
        var result = new ArrayList<JsonNode>();
        String separator = address.contains("?") ? "&" : "?";
        int pages = 1;
        for (int page = 1; page <= pages; page++) {
            JsonNode reply = session.get(address + separator + prefix + "PageNumber=" + page).expect(200).json();
            pages = reply.path(prefix + "TotalPageCount").asInt();
            reply.path(prefix + "RowList").forEach(result::add);
        }
        return result;
    }

    private JsonNode find(List<JsonNode> rows, String key, String reference) {
        return rows.stream().filter(row -> reference.equals(row.path(key).asText())).findFirst().orElseThrow();
    }

    private boolean hasNotice(long order, long recipient, String type) {
        return database.sql("""
                SELECT EXISTS (SELECT 1 FROM notification
                               WHERE order_id = :order AND recipient_user_id = :user AND type = :type)
                """).param("order", order).param("user", recipient).param("type", type).query(Boolean.class).single();
    }

    private boolean recordsCustodyStockMovement(long order, long packageId, String movement, String event) {
        return database.sql("""
                SELECT EXISTS (SELECT 1 FROM stock_movement move
                    JOIN package_custody_event custody USING (package_id, custody_event_id)
                    WHERE move.order_id = :order AND move.package_id = :package AND move.movement_type = :movement
                      AND custody.event_type = :event AND custody.details->>'recordedByUserId' = :admin)
                """).param("order", order).param("package", packageId).param("movement", movement)
                .param("event", event).param("admin", Long.toString(userID(bootstrapUsername))).query(Boolean.class).single();
    }

    private record Case(String reference, String status, int failures) {}
}
