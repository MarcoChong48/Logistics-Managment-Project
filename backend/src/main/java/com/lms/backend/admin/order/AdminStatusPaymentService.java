package com.lms.backend.admin.order;

import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

import com.lms.backend.admin.placeholder.AdminRefundTemporary;
import com.lms.backend.shared.database.CheckoutPaymentRepository;

@Service
@Transactional(propagation = Propagation.MANDATORY)
public class AdminStatusPaymentService {

    private final JdbcClient database;
    private final CheckoutPaymentRepository payments;
    private final AdminRefundTemporary refunds;

    public AdminStatusPaymentService(JdbcClient database, CheckoutPaymentRepository payments,
            AdminRefundTemporary refunds) {
        this.database = database;
        this.payments = payments;
        this.refunds = refunds;
    }

    public Result reconcile(long orderId, long adminId, String reason, boolean mustBePaid) {
        var effects = new ArrayList<String>();
        if (payments.closePendingEntry(orderId) > 0) {
            effects.add("The open payment attempt ends. Money that still arrives is refunded.");
        }
        var earlierRefund = database.sql("""
                SELECT r.refund_id, r.refund_status FROM refund r JOIN payment p USING (payment_id)
                WHERE p.order_id = :order ORDER BY r.created_at DESC, r.refund_id DESC
                """).param("order", orderId).query((row, index) -> new EarlierRefund(row.getLong(1), row.getString(2)))
                .list();
        Long paymentId = null;
        List<Long> newRefunds = List.of();
        boolean endedRecordedPayment = false;
        if (mustBePaid) {
            paymentId = countingPayment(orderId);
            if (paymentId == null) {
                paymentId = database.sql("""
                        INSERT INTO payment (order_id, amount, payment_status, created_at, accepted_at, ended_at,
                            recorded_by_user_id)
                        SELECT order_id, total_amount, 'ACCEPTED', moment, moment, moment, :admin
                        FROM customer_order CROSS JOIN clock_timestamp() AS moment WHERE order_id = :order
                        RETURNING payment_id
                        """).param("order", orderId).param("admin", adminId).query(Long.class).single();
                effects.add("The order goes on as paid, recorded by an Admin. No money moves.");
            }
        } else {
            var result = refunds.refundForUnpaidStatus(orderId);
            newRefunds = result.ids();
            endedRecordedPayment = result.endedRecordedPayment();
            if (!newRefunds.isEmpty()) {
                var money = new DecimalFormat("#,##0.00", DecimalFormatSymbols.getInstance(Locale.ROOT));
                effects.add("The client is refunded HKD " + money.format(result.total()) + " in full.");
            }
            if (endedRecordedPayment) {
                effects.add(newRefunds.isEmpty()
                        ? "An Admin had recorded the payment, so there is nothing to refund online."
                        : "A payment that an Admin had recorded is not refunded online.");
            } else if (newRefunds.isEmpty() && earlierRefund.isEmpty()) {
                effects.add("Nothing was paid, so there is nothing to refund.");
            }
        }
        if (earlierRefund.stream().anyMatch(refund -> "REQUESTED".equals(refund.status())
                || "PENDING".equals(refund.status()))) {
            effects.add("The refund that was requested earlier goes on.");
        }
        Long refundId = !newRefunds.isEmpty() ? newRefunds.getFirst()
                : earlierRefund.isEmpty() ? null : earlierRefund.getFirst().id();
        return new Result(paymentId, refundId, !newRefunds.isEmpty(), !earlierRefund.isEmpty(), endedRecordedPayment,
                List.copyOf(effects), newRefunds);
    }

    private Long countingPayment(long orderId) {
        return database.sql("""
                SELECT p.payment_id FROM payment p WHERE p.order_id = :order AND p.payment_status = 'ACCEPTED'
                    AND p.accepted_at IS NOT NULL AND p.amount > 0
                    AND NOT EXISTS (SELECT 1 FROM refund r WHERE r.payment_id = p.payment_id)
                ORDER BY p.accepted_at DESC, p.payment_id DESC LIMIT 1
                """).param("order", orderId).query(Long.class).optional().orElse(null);
    }

    private record EarlierRefund(long id, String status) {}

    public record Result(Long countingPaymentId, Long refundId, boolean refundIsNew, boolean priorRefund,
            boolean endedRecordedPayment, List<String> effects, List<Long> newRefundIds) {}
}
