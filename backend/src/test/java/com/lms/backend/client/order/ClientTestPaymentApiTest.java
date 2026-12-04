package com.lms.backend.client.order;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.mock.web.MockHttpSession;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.annotation.Transactional;

import com.jayway.jsonpath.JsonPath;
import com.lms.backend.shared.log.SharedSecurityLogWriter;

import jakarta.persistence.EntityManager;

@SpringBootTest(properties = {
        "lms.client.test-payments.enabled=true", "lms.client.test-payments.interval=PT1H",
        "lms.shared.bootstrap-admin-username=", "lms.client.orders.expiry.enabled=false"
})
@AutoConfigureMockMvc
@Transactional
class ClientTestPaymentApiTest {

    @Autowired private JdbcClient database;
    @Autowired private MockMvc mvc;
    @Autowired private PasswordEncoder passwords;
    @Autowired private EntityManager entities;
    @MockitoBean private SharedSecurityLogWriter securityLog;

    private static final String PASSWORD = "PaymentFixture123!";

    @Test
    void declinePreservesHoldAndCaptureReplaysWithoutDuplicatingTheNotice() throws Exception {
        var fixture = order();
        String checkout = checkout(fixture);
        answer(checkout, user(), "PAY").andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("CLIENT_TEST_PAYMENT_NOT_FOUND"));
        answer(checkout, fixture.client(), "OTHER").andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CLIENT_TEST_PAYMENT_INVALID"));
        answer(checkout, fixture.client(), "DECLINE").andExpect(status().isPaymentRequired())
                .andExpect(jsonPath("$.code").value("CLIENT_TEST_PAYMENT_DECLINED"));
        assertEquals(1, database.sql("SELECT declined_count FROM client_test_payment WHERE payment_id = :id")
                .param("id", Long.valueOf(checkout)).query(Integer.class).single());
        answer(checkout, fixture.client(), "PAY").andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true));
        answer(checkout, fixture.client(), "PAY").andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(true));
        mvc.perform(get(path(fixture) + "/tracking").servletPath(path(fixture) + "/tracking")
                .session(signIn(fixture.client()).session()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.orderStatus").value("READY_FOR_PICKING"));
        assertEquals(1L, database.sql("SELECT COUNT(*) FROM notification WHERE recipient_user_id = :id")
                .param("id", fixture.client()).query(Long.class).single());
    }

    @Test
    void lateTestPaymentOnCancelledOrderIsRefundedOnce() throws Exception {
        var fixture = order();
        String checkout = checkout(fixture);
        postOrder(fixture, "/cancel").andExpect(status().isOk());
        answer(checkout, fixture.client(), "PAY").andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(false));
        answer(checkout, fixture.client(), "PAY").andExpect(status().isOk()).andExpect(jsonPath("$.accepted").value(false));
        assertEquals(1L, database.sql("SELECT COUNT(*) FROM refund WHERE payment_id = :id")
                .param("id", Long.valueOf(checkout)).query(Long.class).single());
    }

    @Test
    void expiredWindowRefusesPaymentAndTheNextCheckoutReleasesTheOldHold() throws Exception {
        var fixture = order();
        long checkout = Long.parseLong(checkout(fixture));
        database.sql("UPDATE payment SET checkout_expires_at = created_at WHERE payment_id = :id")
                .param("id", checkout).update();
        answer(Long.toString(checkout), fixture.client(), "PAY").andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("CLIENT_TEST_PAYMENT_CLOSED"));
        checkout(fixture);
        assertEquals("ENDED_UNPAID", database.sql("SELECT payment_status FROM payment WHERE payment_id = :id")
                .param("id", checkout).query(String.class).single());
    }

    @Test
    void deliveryDetailsAreVersionedOnlyDuringTheReturnWindow() throws Exception {
        var fixture = order();
        var access = signIn(fixture.client());
        String path = path(fixture) + "/delivery-details";
        String body = """
                {"recipientName":"Updated recipient","contactPhone":"5550000","deliveryAddress":"Updated address"}
                """;
        var result = mvc.perform(post(path).servletPath(path).session(access.session()).header(access.header(), access.token())
                .contentType(MediaType.APPLICATION_JSON).content(body));
        result.andExpect(status().isConflict()).andExpect(jsonPath("$.code").value("CLIENT_ORDER_DETAILS_LOCKED"));
        long orderId = database.sql("SELECT order_id FROM customer_order WHERE order_reference = :reference")
                .param("reference", fixture.reference()).query(Long.class).single();
        database.sql("""
                INSERT INTO order_delivery_detail (order_id, version_no, recipient_name, phone, address_text)
                VALUES (:order, 1, 'Original recipient', '5550001', 'Original address')
                """).param("order", orderId).update();
        for (String stage : new String[] {"DELIVERY_FAILED", "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY"}) {
            database.sql("UPDATE customer_order SET order_status = :stage WHERE order_id = :order")
                    .param("stage", stage).param("order", orderId).update();
            entities.clear();
            mvc.perform(post(path).servletPath(path).session(access.session()).header(access.header(), access.token())
                    .contentType(MediaType.APPLICATION_JSON).content(body))
                    .andExpect(status().isOk()).andExpect(jsonPath("$.version").value(2));
        }
        assertEquals(2L, database.sql("SELECT COUNT(*) FROM order_delivery_detail WHERE order_id = :order")
                .param("order", orderId).query(Long.class).single());
        var other = signIn(user());
        mvc.perform(post(path).servletPath(path).session(other.session()).header(other.header(), other.token())
                .contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().isNotFound()).andExpect(jsonPath("$.code").value("CLIENT_ORDER_NOT_FOUND"));
    }

    private Fixture order() {
        long client = user();
        String reference = "TEST-" + UUID.randomUUID();
        long order = database.sql("""
                INSERT INTO customer_order (client_user_id, order_reference, payment_deadline, total_amount)
                VALUES (:client, :reference, NOW() + INTERVAL '24 hours', 20) RETURNING order_id
                """).param("client", client).param("reference", reference).query(Long.class).single();
        long product = database.sql("""
                INSERT INTO product (sku, name, current_price) VALUES (:sku, 'Fixture', 10) RETURNING product_id
                """).param("sku", reference).query(Long.class).single();
        database.sql("INSERT INTO inventory (product_id, physical_stock) VALUES (:id, 10)").param("id", product).update();
        database.sql("INSERT INTO order_item (order_id, product_id, quantity, unit_price) VALUES (:order, :product, 2, 10)")
                .param("order", order).param("product", product).update();
        return new Fixture(client, reference);
    }

    private long user() {
        return database.sql("""
                INSERT INTO app_user (username, role, password_hash) VALUES (:username, 'CLIENT', :password)
                RETURNING user_id
                """).param("username", "test-" + UUID.randomUUID()).param("password", passwords.encode(PASSWORD))
                .query(Long.class).single();
    }

    private String checkout(Fixture fixture) throws Exception {
        String json = postOrder(fixture, "/checkout").andExpect(status().isOk())
                .andExpect(jsonPath("$.providerCheckoutAvailable").value(true))
                .andExpect(jsonPath("$.checkoutProvider").value("TEST"))
                .andExpect(jsonPath("$.checkoutUrl").doesNotExist()).andReturn().getResponse().getContentAsString();
        return JsonPath.parse(json).read("$.checkoutId").toString();
    }

    private ResultActions answer(String id, long client, String outcome) throws Exception {
        String path = "/api/client/test-payments/" + id;
        var access = signIn(client);
        return mvc.perform(post(path).servletPath(path).session(access.session()).header(access.header(), access.token())
                .contentType(MediaType.APPLICATION_JSON).content("{\"outcome\":\"" + outcome + "\"}"));
    }

    private ResultActions postOrder(Fixture fixture, String suffix) throws Exception {
        String path = path(fixture) + suffix;
        var access = signIn(fixture.client());
        return mvc.perform(post(path).servletPath(path).session(access.session()).header(access.header(), access.token()));
    }

    private static String path(Fixture fixture) {
        return "/api/client/orders/" + fixture.reference();
    }

    private Access signIn(long client) throws Exception {
        String username = database.sql("SELECT username FROM app_user WHERE user_id = :id").param("id", client)
                .query(String.class).single();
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

    private record Fixture(long client, String reference) {}

    private record Access(MockHttpSession session, String header, String token) {}
}
