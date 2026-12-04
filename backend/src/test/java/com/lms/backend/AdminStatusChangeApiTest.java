package com.lms.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.core.io.ClassPathResource;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.jayway.jsonpath.JsonPath;
import com.lms.backend.shared.log.SharedSecurityLogWriter;
import com.lms.backend.shared.value.SharedOrderStatus;

@SpringBootTest(properties = {"lms.shared.bootstrap-admin-username=", "lms.client.orders.expiry.enabled=false"})
@AutoConfigureMockMvc
@Transactional
class AdminStatusChangeApiTest {

    private static final String PASSWORD = "StatusFixture123!";

    @Autowired private JdbcClient database;
    @Autowired private JdbcTemplate sql;
    @Autowired private MockMvc mvc;
    @Autowired private PasswordEncoder passwords;
    @Autowired private TransactionTemplate transaction;
    @MockitoBean private SharedSecurityLogWriter securityLog;

    @Test
    void everyStatusPairReachesTheModelInvariant() throws Exception {
        sql.execute(new ClassPathResource("STATUS_CHANGE_MODEL.sql").getContentAsString(StandardCharsets.UTF_8));
        var admin = user("ADMIN");
        long warehouse = user("WAREHOUSE_WORKER").id();
        long delivery = user("DELIVERY_WORKER").id();
        long client = user("CLIENT").id();
        var access = signIn(admin.username());
        int transitions = 0;
        for (var before : SharedOrderStatus.values()) {
            for (var after : SharedOrderStatus.values()) {
                if (before == after) {
                    continue;
                }
                long order = order(client);
                if (before != SharedOrderStatus.AWAITING_PAYMENT) {
                    database.sql("SELECT change_status(:id, :status, CAST(:worker AS BIGINT), :admin, :reason)")
                            .param("id", order).param("status", before.name())
                            .param("worker", worker(before, warehouse, delivery), java.sql.Types.BIGINT)
                            .param("admin", admin.id()).param("reason", "Model fixture for the starting status.")
                            .query((row, index) -> true).single();
                }
                change(access, order, before, after, worker(after, warehouse, delivery));
                database.sql("SELECT check_order(:id)").param("id", order).query((row, index) -> true).single();
                transitions++;
            }
        }
        assertEquals(156, transitions);
    }

    @Test
    void cancelledOrdersRefundAllCapturesAndEndRecordedPayments() throws Exception {
        var admin = user("ADMIN");
        long order = order(user("CLIENT").id());
        database.sql("""
                INSERT INTO payment (order_id, amount, payment_status, accepted_at, recorded_by_user_id)
                VALUES (:order, 20, 'ACCEPTED', clock_timestamp(), NULL),
                       (:order, 18, 'ACCEPTED', clock_timestamp(), NULL),
                       (:order, 19, 'ACCEPTED', clock_timestamp(), :admin)
                """).param("order", order).param("admin", admin.id()).update();
        change(signIn(admin.username()), order, SharedOrderStatus.AWAITING_PAYMENT, SharedOrderStatus.CANCELLED, null);
        assertEquals(2L, database.sql("""
                SELECT COUNT(*) FROM refund r JOIN payment p USING (payment_id)
                WHERE p.order_id = :order AND p.payment_id = r.payment_id AND r.amount = p.amount
                """).param("order", order).query(Long.class).single());
        assertEquals("ENDED_UNPAID", database.sql("""
                SELECT payment_status FROM payment WHERE order_id = :order AND recorded_by_user_id IS NOT NULL
                """).param("order", order).query(String.class).single());
    }

    @Test
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    void previewReturnsEffectsWithoutSavingChanges() throws Exception {
        var fixture = transaction.execute(status -> {
            var admin = user("ADMIN");
            var client = user("CLIENT");
            return new PreviewFixture(admin, client, order(client.id()));
        });
        try {
            var access = signIn(fixture.admin().username());
            String path = "/api/admin/orders/" + fixture.orderId() + "/status-change";
            mvc.perform(get(path).servletPath(path).session(access.session())
                    .param("adminPreviewOrderStatusChangeNewStatus", "READY_FOR_PICKING"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.adminPreviewOrderStatusChangeOptionList.length()").value(12))
                    .andExpect(jsonPath("$.adminPreviewOrderStatusChangeEffectList[0]")
                            .value("The order goes on as paid, recorded by an Admin. No money moves."));
            assertEquals("AWAITING_PAYMENT", database.sql("SELECT order_status FROM customer_order WHERE order_id = :id")
                    .param("id", fixture.orderId()).query(String.class).single());
            assertEquals(0L, database.sql("""
                    SELECT (SELECT COUNT(*) FROM payment WHERE order_id = :id)
                        + (SELECT COUNT(*) FROM notification WHERE order_id = :id)
                        + (SELECT COUNT(*) FROM audit_log WHERE target_type = 'ORDER' AND target_id = CAST(:id AS TEXT))
                    """).param("id", fixture.orderId()).query(Long.class).single());
            change(access, fixture.orderId(), SharedOrderStatus.AWAITING_PAYMENT, SharedOrderStatus.READY_FOR_PICKING,
                    null);
            assertEquals(1L, database.sql("""
                    SELECT COUNT(*) FROM audit_log WHERE target_type = 'ORDER' AND target_id = CAST(:id AS TEXT)
                        AND action = 'ORDER_STATUS_CHANGED'
                    """).param("id", fixture.orderId()).query(Long.class).single());
        } finally {
            transaction.executeWithoutResult(status -> deletePreviewFixture(fixture));
        }
    }

    @Test
    void adminInboxMarksOnlyTheSignedInAdminsNotifications() throws Exception {
        var admin = user("ADMIN");
        var otherAdmin = user("ADMIN");
        long own = notification(admin.id());
        long secondOwn = notification(admin.id());
        long other = notification(otherAdmin.id());
        var access = signIn(admin.username());
        String inbox = "/api/admin/notifications";
        mvc.perform(get(inbox).servletPath(inbox).session(access.session()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.adminSearchNotificationTotalRowCount").value(2))
                .andExpect(jsonPath("$.adminSearchNotificationUnreadCount").value(2))
                .andExpect(jsonPath("$.adminSearchNotificationRowList[0].notificationID").value((int) secondOwn));
        mark(access, inbox + "/" + other + "/read").andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ADMIN_NOTIFICATION_NOT_FOUND"));
        mark(access, inbox + "/" + own + "/read").andExpect(status().isOk());
        mark(access, inbox + "/read-all").andExpect(status().isOk())
                .andExpect(jsonPath("$.message").value("1 notifications are marked as read."));
        mvc.perform(get(inbox).servletPath(inbox).session(access.session()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.adminSearchNotificationUnreadCount").value(0));
        assertEquals(false, database.sql("SELECT is_read FROM notification WHERE notification_id = :id")
                .param("id", other).query(Boolean.class).single());
    }

    private long notification(long recipient) {
        return database.sql("""
                INSERT INTO notification (recipient_user_id, type, message)
                VALUES (:admin, 'ADMIN_PACKAGE_WAITING', 'A package is waiting.') RETURNING notification_id
                """).param("admin", recipient).query(Long.class).single();
    }

    private org.springframework.test.web.servlet.ResultActions mark(Access access, String path) throws Exception {
        return mvc.perform(post(path).servletPath(path).session(access.session()).header(access.header(), access.token()));
    }

    private void deletePreviewFixture(PreviewFixture fixture) {
        long order = fixture.orderId();
        long product = database.sql("SELECT product_id FROM order_item WHERE order_id = :id").param("id", order)
                .query(Long.class).single();
        for (String delete : List.of(
                "DELETE FROM audit_log WHERE target_type = 'ORDER' AND target_id = CAST(:id AS TEXT)",
                "DELETE FROM notification WHERE order_id = :id",
                "DELETE FROM stock_movement WHERE order_id = :id",
                "DELETE FROM stock_reservation WHERE order_item_id IN (SELECT order_item_id FROM order_item WHERE order_id = :id)",
                "DELETE FROM picking_task WHERE order_id = :id",
                "DELETE FROM payment WHERE order_id = :id", "DELETE FROM order_delivery_detail WHERE order_id = :id",
                "DELETE FROM order_item WHERE order_id = :id", "DELETE FROM customer_order WHERE order_id = :id")) {
            database.sql(delete).param("id", order).update();
        }
        database.sql("DELETE FROM inventory WHERE product_id = :product").param("product", product).update();
        database.sql("DELETE FROM product WHERE product_id = :product").param("product", product).update();
        database.sql("DELETE FROM app_user WHERE user_id IN (:admin, :client)").param("admin", fixture.admin().id())
                .param("client", fixture.client().id()).update();
    }

    private void change(Access access, long order, SharedOrderStatus before, SharedOrderStatus after, Long worker)
            throws Exception {
        String path = "/api/admin/orders/" + order + "/status";
        mvc.perform(post(path).servletPath(path).session(access.session()).header(access.header(), access.token())
                .contentType(MediaType.APPLICATION_JSON).content("""
                        {"adminChangeOrderStatusNewStatus":"%s","adminChangeOrderStatusExpectedStatus":"%s",
                        "adminChangeOrderStatusWorkerUserID":%s,"adminChangeOrderStatusReason":"Change order for test."}
                        """.formatted(after, before, worker)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.adminDecidedRowStateWord").value(after.name()));
        assertEquals(after.name(), database.sql("SELECT order_status FROM customer_order WHERE order_id = :id")
                .param("id", order).query(String.class).single(), before + " to " + after);
    }

    private static Long worker(SharedOrderStatus state, long warehouse, long delivery) {
        return switch (state) {
            case PICKING -> warehouse;
            case SHIPPED, OUT_FOR_DELIVERY, DELIVERY_FAILED, AWAITING_WAREHOUSE -> delivery;
            default -> null;
        };
    }

    private long order(long owner) {
        String reference = "STATUS-" + UUID.randomUUID();
        long order = database.sql("""
                INSERT INTO customer_order (order_reference, client_user_id, payment_deadline, total_amount)
                VALUES (:ref, :client, NOW() + INTERVAL '24 hours', 20) RETURNING order_id
                """).param("ref", reference).param("client", owner).query(Long.class).single();
        long product = database.sql("""
                INSERT INTO product (sku, name, current_price) VALUES (:sku, 'Status fixture', 10) RETURNING product_id
                """).param("sku", reference).query(Long.class).single();
        database.sql("INSERT INTO inventory (product_id, physical_stock) VALUES (:product, 20)")
                .param("product", product).update();
        database.sql("INSERT INTO order_item (order_id, product_id, quantity, unit_price) VALUES (:order, :product, 2, 10)")
                .param("order", order).param("product", product).update();
        database.sql("""
                INSERT INTO order_delivery_detail (order_id, version_no, recipient_name, phone, address_text)
                VALUES (:order, 1, 'Fixture Recipient', '55550100', 'Fixture Address')
                """).param("order", order).update();
        return order;
    }

    private Account user(String role) {
        String name = "status-fixture-" + UUID.randomUUID();
        long id = database.sql("""
                INSERT INTO app_user (username, role, password_hash) VALUES (:name, :role, :hash) RETURNING user_id
                """).param("name", name).param("role", role).param("hash", passwords.encode(PASSWORD)).query(Long.class).single();
        return new Account(id, name);
    }

    private Access signIn(String username) throws Exception {
        var guest = sessionInfo(null);
        String login = "/api/shared/login";
        var response = mvc.perform(post(login).servletPath(login).session(guest.session())
                .header(guest.header(), guest.token()).contentType(MediaType.APPLICATION_JSON)
                .content("""
                        {"sharedLoginUserUsername":"%s","sharedLoginUserPassword":"%s"}
                        """.formatted(username, PASSWORD))).andExpect(status().isOk()).andReturn();
        return sessionInfo((MockHttpSession) response.getRequest().getSession(false));
    }

    private Access sessionInfo(MockHttpSession session) throws Exception {
        String path = "/api/shared/session";
        var request = get(path).servletPath(path);
        if (session != null) {
            request.session(session);
        }
        var response = mvc.perform(request).andExpect(status().isOk()).andReturn();
        var json = JsonPath.parse(response.getResponse().getContentAsString());
        return new Access((MockHttpSession) response.getRequest().getSession(false),
                json.read("$.sharedViewSessionSecurityTokenHeaderName"), json.read("$.sharedViewSessionSecurityToken"));
    }

    private record Account(long id, String username) {}

    private record PreviewFixture(Account admin, Account client, long orderId) {}

    private record Access(MockHttpSession session, String header, String token) {}
}
