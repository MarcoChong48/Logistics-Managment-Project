package com.lms.backend.admin.delivery;

import static com.lms.backend.admin.common.AdminCommonRule.ADMIN_CSV_MAXIMUM_ROW_COUNT;
import static com.lms.backend.admin.common.AdminCommonRule.ADMIN_TABLE_PAGE_SIZE;
import static com.lms.backend.admin.common.AdminCommonRule.adminCountPage;
import static com.lms.backend.admin.common.AdminPrivateValueRule.adminHidePrivateValue;
import static com.lms.backend.admin.delivery.AdminDeliveryCaseRule.adminCheckRepeatedFailure;
import static com.lms.backend.shared.csv.SharedCSVWriter.sharedWriteCSVDownload;
import static com.lms.backend.shared.log.SharedAuditAction.SHARED_AUDIT_ACTION_CSV_DOWNLOADED;

import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import com.lms.backend.shared.error.SharedRuleException;
import com.lms.backend.shared.log.SharedAuditLogWriter;
import com.lms.backend.shared.login.SharedCurrentUserReader;

@Service
public class AdminDeliveryCaseService {
    private static final Set<String> FILTERS = Set.of("ALL", "FLAGGED", "DELIVERY_FAILED",
            "AWAITING_WAREHOUSE", "READY_FOR_REDELIVERY", "RETURN_DAMAGED");

    private static final List<String> CSV_COLUMNS = List.of("orderID", "orderReference", "orderStatus", "packageID",
            "adminSearchFailedDeliveryCaseStageTime", "adminSearchFailedDeliveryCaseDeliveryWorkerUsername",
            "adminSearchFailedDeliveryCaseFailureCount", "adminSearchFailedDeliveryCaseLatestFailureReason",
            "adminSearchFailedDeliveryCaseLatestFailureTime", "adminSearchFailedDeliveryCaseLatestInternalNote",
            "adminSearchFailedDeliveryCaseLatestWorkerUsername", "adminSearchFailedDeliveryCaseIsRepeatedFailure",
            "adminSearchFailedDeliveryCaseHasOpenShortageCase", "adminSearchFailedDeliveryCaseOrderIsPaid");

    private static final String CASES = """
            FROM customer_order orders
            LEFT JOIN delivery_package package ON package.order_id = orders.order_id AND package.emptied_at IS NULL
            LEFT JOIN app_user worker ON worker.user_id = CASE WHEN package.custody_status = 'DELIVERY'
                            THEN package.current_handler_user_id ELSE package.assigned_delivery_user_id END
            LEFT JOIN LATERAL (
                SELECT COUNT(*) AS failures FROM delivery_attempt
                WHERE package_id = package.package_id AND outcome = 'FAILED'
            ) failure_count ON TRUE
            LEFT JOIN LATERAL (
                SELECT attempt.failure_reason, attempt.end_time, attempt.internal_note, person.username AS last_worker
                FROM delivery_attempt attempt JOIN app_user person ON person.user_id = attempt.delivery_worker_user_id
                WHERE attempt.package_id = package.package_id AND attempt.outcome = 'FAILED'
                ORDER BY attempt.end_time DESC NULLS LAST, attempt.delivery_attempt_id DESC LIMIT 1
            ) failure ON TRUE
            LEFT JOIN LATERAL (
                SELECT return_id, reported_at, received_at FROM delivery_return_receipt
                WHERE package_id = package.package_id AND
                    ((orders.order_status = 'AWAITING_WAREHOUSE' AND status = 'AWAITING_WAREHOUSE')
                    OR (orders.order_status = 'RETURN_DAMAGED' AND status = 'RECEIVED' AND check_result = 'RETURN_DAMAGED'))
                ORDER BY return_id DESC LIMIT 1
            ) receipt ON TRUE
            LEFT JOIN LATERAL (
                SELECT event_time, new_value->>'returnCheckReceiptId' AS return_check_receipt_id FROM audit_log
                WHERE target_type = 'ORDER' AND target_id = CAST(orders.order_id AS TEXT)
                  AND action = 'ORDER_STATUS_CHANGED' AND new_value->>'newStatus' = orders.order_status
                ORDER BY audit_id DESC LIMIT 1
            ) admin_change ON TRUE
            WHERE orders.order_status IN ('DELIVERY_FAILED', 'AWAITING_WAREHOUSE', 'READY_FOR_REDELIVERY', 'RETURN_DAMAGED')
                AND (:filter = 'ALL' OR orders.order_status = :filter
                  OR (:filter = 'FLAGGED' AND failure_count.failures >= :threshold))
            """;

    private final JdbcClient db;
    private final SharedCurrentUserReader currentUser;
    private final SharedAuditLogWriter audit;
    private final int reviewFailureCount;

    public AdminDeliveryCaseService(JdbcClient db, SharedCurrentUserReader currentUser, SharedAuditLogWriter audit,
            @Value("${lms.admin.review-failure-count}") int reviewFailureCount) {
        this.db = db;
        this.currentUser = currentUser;
        this.audit = audit;
        this.reviewFailureCount = reviewFailureCount;
    }

    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public AdminSearchFailedDeliveryCaseResponse adminSearchFailedDeliveryCase(String filter, int page) {
        long count = count(filter);
        int pages = adminCountPage(count);
        int currentPage = Math.clamp(page, 1, pages);
        var rows = rows(filter, ADMIN_TABLE_PAGE_SIZE, (currentPage - 1L) * ADMIN_TABLE_PAGE_SIZE);
        return new AdminSearchFailedDeliveryCaseResponse(rows, currentPage, pages, count, reviewFailureCount);
    }

    @Transactional(isolation = Isolation.REPEATABLE_READ)
    public ResponseEntity<byte[]> adminDownloadFailedDeliveryCaseCSV(String filter) {
        long count = count(filter);
        var rows = rows(filter, ADMIN_CSV_MAXIMUM_ROW_COUNT, 0).stream().map(AdminDeliveryCaseService::csvRow).toList();
        long actor = currentUser.sharedReadCurrentUser().userID();
        audit.sharedWriteAuditLog(actor, SHARED_AUDIT_ACTION_CSV_DOWNLOADED,
                "SYSTEM", "CSV_FAILED_DELIVERY_CASES", null,
                Map.of("rowCount", rows.size(), "adminSearchFailedDeliveryCaseFilter", filter));
        return sharedWriteCSVDownload(CSV_COLUMNS, rows, "admin-failed-delivery-cases", Instant.now(),
                count > ADMIN_CSV_MAXIMUM_ROW_COUNT ? "Only the first 10000 rows are included." : null);
    }

    private long count(String filter) {
        return caseQuery("SELECT COUNT(*) " + CASES, filter).query(Long.class).single();
    }

    private List<AdminSearchFailedDeliveryCaseRow> rows(String filter, int limit, long offset) {
        return caseQuery("""
                SELECT orders.order_id, orders.order_reference, orders.order_status, package.package_id,
                       COALESCE(CASE orders.order_status
                           WHEN 'DELIVERY_FAILED' THEN failure.end_time
                           WHEN 'AWAITING_WAREHOUSE' THEN receipt.reported_at
                           WHEN 'READY_FOR_REDELIVERY' THEN package.ready_since
                           WHEN 'RETURN_DAMAGED' THEN CASE WHEN admin_change.event_time IS NULL
                               OR receipt.received_at >= admin_change.event_time
                               OR CAST(receipt.return_id AS TEXT) = admin_change.return_check_receipt_id
                               THEN receipt.received_at END END,
                           admin_change.event_time, orders.created_at) AS stage_time,
                       worker.username, failure_count.failures, failure.failure_reason, failure.end_time,
                       failure.internal_note, failure.last_worker,
                       EXISTS (SELECT 1 FROM shortage_case WHERE order_id = orders.order_id
                               AND case_status IN ('OPEN', 'WAITING_RESTOCK')) AS open_shortage,
                       EXISTS (SELECT 1 FROM payment WHERE order_id = orders.order_id AND payment_status = 'ACCEPTED'
                               AND accepted_at IS NOT NULL AND amount > 0
                               AND NOT EXISTS (SELECT 1 FROM refund WHERE refund.payment_id = payment.payment_id)) AS paid
                """ + CASES + " ORDER BY stage_time, orders.order_id LIMIT :limit OFFSET :offset", filter)
                .param("limit", limit).param("offset", offset).query((row, ignored) ->
                    new AdminSearchFailedDeliveryCaseRow(row.getLong(1), row.getString(2), row.getString(3),
                            row.getObject(4, Long.class), instant(row.getObject(5, OffsetDateTime.class)), row.getString(6),
                            row.getLong(7), row.getString(8), instant(row.getObject(9, OffsetDateTime.class)),
                            adminHidePrivateValue(row.getString(10)), row.getString(11),
                            adminCheckRepeatedFailure(row.getLong(7), reviewFailureCount), row.getBoolean(12), row.getBoolean(13)))
                .list();
    }

    private JdbcClient.StatementSpec caseQuery(String query, String filter) {
        if (filter == null || !FILTERS.contains(filter)) {
            throw new SharedRuleException(HttpStatus.BAD_REQUEST, "ADMIN_INPUT_INVALID", "Choose a valid failed delivery case filter.");
        }
        return db.sql(query).param("filter", filter).param("threshold", reviewFailureCount);
    }

    private static Instant instant(OffsetDateTime value) {
        return value == null ? null : value.toInstant();
    }

    private static List<Object> csvRow(AdminSearchFailedDeliveryCaseRow row) {
        return Arrays.asList(row.orderID(), row.orderReference(), row.orderStatus(), row.packageID(),
                row.adminSearchFailedDeliveryCaseStageTime(), row.adminSearchFailedDeliveryCaseDeliveryWorkerUsername(),
                row.adminSearchFailedDeliveryCaseFailureCount(), row.adminSearchFailedDeliveryCaseLatestFailureReason(),
                row.adminSearchFailedDeliveryCaseLatestFailureTime(), row.adminSearchFailedDeliveryCaseLatestInternalNote(),
                row.adminSearchFailedDeliveryCaseLatestWorkerUsername(), row.adminSearchFailedDeliveryCaseIsRepeatedFailure(),
                row.adminSearchFailedDeliveryCaseHasOpenShortageCase(), row.adminSearchFailedDeliveryCaseOrderIsPaid());
    }
}
