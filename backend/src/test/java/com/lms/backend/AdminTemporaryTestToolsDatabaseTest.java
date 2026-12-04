package com.lms.backend;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import com.lms.backend.admin.temporarytest.AdminTemporaryCreateFailedDeliveryCaseRequest;
import com.lms.backend.admin.temporarytest.AdminTemporaryRemoveAllTestDataRequest;
import com.lms.backend.admin.temporarytest.AdminTemporaryTestToolService;
import com.lms.backend.shared.login.SharedCurrentUser;
import com.lms.backend.shared.value.SharedOrderStatus;
import com.lms.backend.shared.value.SharedUserRole;

@SpringBootTest(properties = {"lms.shared.bootstrap-admin-username=", "lms.client.orders.expiry.enabled=false"})
@ActiveProfiles("admintest")
@Transactional
class AdminTemporaryTestToolsDatabaseTest {

    private static final Pattern REFERENCE = Pattern.compile("TEST-[0-9]+");

    @Autowired private AdminTemporaryTestToolService tools;
    @Autowired private JdbcClient database;
    @Autowired private JdbcTemplate sql;

    @Test
    void sampleOrdersAndFailedDeliveryCasesPassTheStatusModel() throws Exception {
        sql.execute(new ClassPathResource("STATUS_CHANGE_MODEL.sql").getContentAsString(StandardCharsets.UTF_8));
        List<String> references = REFERENCE.matcher(tools.adminTemporaryCreateSampleOrderSet().message())
                .results().map(match -> match.group()).toList();
        assertEquals(SharedOrderStatus.values().length, references.size());
        assertEquals(13L, database.sql("SELECT count(DISTINCT order_status) FROM customer_order WHERE order_reference IN (:refs)")
                .param("refs", references).query(Long.class).single());
        for (String reference : references) {
            assertModelState(reference);
        }
        for (SharedOrderStatus stage : List.of(SharedOrderStatus.DELIVERY_FAILED, SharedOrderStatus.AWAITING_WAREHOUSE,
                SharedOrderStatus.READY_FOR_REDELIVERY, SharedOrderStatus.RETURN_DAMAGED)) {
            var result = tools.adminTemporaryCreateFailedDeliveryCase(
                    new AdminTemporaryCreateFailedDeliveryCaseRequest(BigDecimal.valueOf(3), stage));
            String reference = REFERENCE.matcher(result.message()).results().findFirst().orElseThrow().group();
            assertEquals(stage.name(), database.sql("SELECT order_status FROM customer_order WHERE order_reference = :ref")
                    .param("ref", reference).query(String.class).single());
            assertEquals(3L, database.sql("""
                    SELECT count(*) FROM delivery_attempt JOIN delivery_package USING (package_id)
                    JOIN customer_order USING (order_id) WHERE order_reference = :ref AND outcome = 'FAILED'
                    """).param("ref", reference).query(Long.class).single());
            assertModelState(reference);
        }
        assertFalse(database.sql("""
                SELECT EXISTS (SELECT FROM pickup_list_item i JOIN delivery_package p USING (package_id)
                    JOIN customer_order o USING (order_id) WHERE o.order_reference IN (:refs))
                """).param("refs", references).query(Boolean.class).single());
    }

    @Test
    void workerFixtureHasWaitingAndHeldPackagesAndCleanupKeepsTheCurrentAdmin() {
        String message = tools.adminTemporaryCreateWorkerWithActiveWork().message();
        assertTrue(message.contains("Waiting package order:"));
        var references = REFERENCE.matcher(message).results().map(match -> match.group()).toList();
        String waiting = references.getLast();
        assertTrue(database.sql("""
                SELECT EXISTS (SELECT FROM delivery_package p JOIN customer_order o USING (order_id)
                    WHERE o.order_reference = :ref AND p.custody_status = 'WAREHOUSE'
                      AND p.assigned_delivery_user_id IS NOT NULL AND p.ready_since IS NOT NULL)
                """).param("ref", waiting).query(Boolean.class).single());
        assertTrue(database.sql("""
                SELECT EXISTS (SELECT FROM delivery_package p JOIN customer_order o USING (order_id)
                    WHERE o.order_reference = :ref AND p.custody_status = 'DELIVERY'
                      AND p.current_handler_user_id IS NOT NULL AND p.ready_since IS NULL)
                """).param("ref", references.get(2)).query(Boolean.class).single());

        String username = "test_tool_admin_" + UUID.randomUUID();
        long adminId = database.sql("""
                INSERT INTO app_user (username, role, password_hash)
                VALUES (:username, 'ADMIN', 'unused') RETURNING user_id
                """).param("username", username).query(Long.class).single();
        var admin = new SharedCurrentUser(adminId, username, SharedUserRole.ADMIN);
        SecurityContextHolder.getContext().setAuthentication(
                UsernamePasswordAuthenticationToken.authenticated(admin, null, List.of()));
        try {
            tools.adminTemporaryRemoveAllTestData(new AdminTemporaryRemoveAllTestDataRequest("REMOVE"));
        } finally {
            SecurityContextHolder.clearContext();
        }
        assertEquals(0L, database.sql("SELECT count(*) FROM customer_order").query(Long.class).single());
        assertTrue(database.sql("SELECT EXISTS (SELECT FROM app_user WHERE user_id = :id)")
                .param("id", adminId).query(Boolean.class).single());
    }

    private void assertModelState(String reference) {
        database.sql("SELECT check_order(order_id) FROM customer_order WHERE order_reference = :ref")
                .param("ref", reference).query((row, index) -> true).single();
    }
}
