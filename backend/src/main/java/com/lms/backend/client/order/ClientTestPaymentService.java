package com.lms.backend.client.order;

import java.util.List;
import java.util.Objects;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

import com.lms.backend.client.order.CheckoutProviderVerification.Outcome;
import com.lms.backend.client.order.CheckoutProviderVerification.VerifiedCheckout;
import com.lms.backend.client.order.ClientTestPaymentController.TestPaymentAnswer;
import com.lms.backend.shared.database.CheckoutPaymentRepository;
import com.lms.backend.shared.database.CustomerOrder;
import com.lms.backend.shared.database.CustomerOrderReleaseRepository;
import com.lms.backend.shared.database.CustomerOrderRepository;
import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.login.SharedCurrentUserReader;

@Service
@ConditionalOnProperty(name = "lms.client.test-payments.enabled", havingValue = "true")
class ClientTestPaymentService {

    private static final VerifiedCheckout UNPAID = new VerifiedCheckout(Outcome.ENDED_UNPAID, null, null, null);

    private final ClientCheckoutService checkout;
    private final CustomerOrderRepository orders;
    private final CustomerOrderReleaseRepository orderRows;
    private final CheckoutPaymentRepository payments;
    private final SharedCurrentUserReader currentUser;
    private final JdbcClient database;
    private final TransactionTemplate transaction;

    ClientTestPaymentService(ClientCheckoutService checkout, CustomerOrderRepository orders,
            CustomerOrderReleaseRepository orderRows, CheckoutPaymentRepository payments,
            SharedCurrentUserReader currentUser, JdbcClient database, TransactionTemplate transaction,
            @Value("${lms.client.stripe.enabled:false}") boolean stripeEnabled) {
        if (stripeEnabled) {
            throw new IllegalStateException("Stripe and test payments cannot both be on.");
        }
        this.checkout = checkout;
        this.orders = orders;
        this.orderRows = orderRows;
        this.payments = payments;
        this.currentUser = currentUser;
        this.database = database;
        this.transaction = transaction;
    }

    @Transactional
    public ClientCheckoutResponse start(String orderReference) {
        long clientId = currentUser.sharedReadCurrentUser().userID();
        var order = orders.findByOrderReferenceAndClientUserID(orderReference, clientId)
                .orElseThrow(() -> new SharedRuleException(HttpStatus.NOT_FOUND, "CLIENT_ORDER_NOT_FOUND", "Order was not found."));
        for (long paymentId : expired(order.orderID)) {
            checkout.applyVerifiedResult(paymentId, UNPAID);
        }
        var result = checkout.startCheckout(orderReference, amount -> { });
        database.sql("""
                INSERT INTO client_test_payment (payment_id) VALUES (:id) ON CONFLICT DO NOTHING
                """).param("id", result.checkoutId()).update();
        return new ClientCheckoutResponse(result.checkoutId(), result.orderReference(), result.amountHkd(),
                result.checkoutExpiresAt(), true, null, "TEST");
    }

    @Transactional
    public TestPaymentAnswer answer(long checkoutId, boolean pay) {
        long orderId = payments.findOrderId(checkoutId).orElseThrow(this::notFound);
        CustomerOrder order = orders.findOrderForPaymentChange(orderId).orElseThrow(this::notFound);
        if (!Objects.equals(order.clientUserID, currentUser.sharedReadCurrentUser().userID())) {
            throw notFound();
        }
        boolean answered = database.sql("""
                SELECT answered_at IS NOT NULL FROM client_test_payment WHERE payment_id = :id
                """).param("id", checkoutId).query(Boolean.class).optional().orElseThrow(this::notFound);
        var attempt = payments.findAttempt(orderId, checkoutId).orElseThrow(this::notFound);
        if (pay && answered) {
            return new TestPaymentAnswer(order.orderReference, attempt.hasAcceptanceTime());
        }
        if (!attempt.isPending() || attempt.entryDeadline() == null
                || !attempt.entryDeadline().isAfter(orderRows.databaseTime())) {
            throw new SharedRuleException(HttpStatus.CONFLICT, "CLIENT_TEST_PAYMENT_CLOSED",
                    "This payment page is closed. Start the payment again.");
        }
        if (!pay) {
            database.sql("""
                    UPDATE client_test_payment SET declined_count = declined_count + 1 WHERE payment_id = :id
                    """).param("id", checkoutId).update();
            return null;
        }
        checkout.applyVerifiedResult(checkoutId,
                new VerifiedCheckout(Outcome.CAPTURED, "test-" + checkoutId, attempt.amountHkd(), "HKD"));
        boolean accepted = payments.findAttempt(orderId, checkoutId).orElseThrow().hasAcceptanceTime();
        database.sql("""
                UPDATE client_test_payment SET answered_at = clock_timestamp() WHERE payment_id = :id
                """).param("id", checkoutId).update();
        return new TestPaymentAnswer(order.orderReference, accepted);
    }

    @Scheduled(fixedDelayString = "${lms.client.test-payments.interval:PT15S}",
            initialDelayString = "${lms.client.test-payments.interval:PT15S}")
    void expireCheckouts() {
        for (long paymentId : expired(null)) {
            transaction.executeWithoutResult(status -> checkout.applyVerifiedResult(paymentId, UNPAID));
        }
    }

    private List<Long> expired(Long orderId) {
        return database.sql("""
                SELECT p.payment_id FROM client_test_payment t JOIN payment p USING (payment_id)
                WHERE p.payment_status = 'PENDING' AND p.checkout_expires_at <= statement_timestamp()
                    AND (:orderId IS NULL OR p.order_id = :orderId)
                ORDER BY p.payment_id
                """).param("orderId", orderId, java.sql.Types.BIGINT).query(Long.class).list();
    }

    private SharedRuleException notFound() {
        return new SharedRuleException(HttpStatus.NOT_FOUND, "CLIENT_TEST_PAYMENT_NOT_FOUND",
                "This payment page could not be found.");
    }
}
