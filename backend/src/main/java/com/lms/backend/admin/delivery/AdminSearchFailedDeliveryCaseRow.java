package com.lms.backend.admin.delivery;

import java.time.Instant;

/** A failed delivery stage and the facts shared by the order list and its CSV. */
public record AdminSearchFailedDeliveryCaseRow(
        Long orderID,
        String orderReference,
        String orderStatus,
        Long packageID,
        Instant adminSearchFailedDeliveryCaseStageTime,
        String adminSearchFailedDeliveryCaseDeliveryWorkerUsername,
        long adminSearchFailedDeliveryCaseFailureCount,
        String adminSearchFailedDeliveryCaseLatestFailureReason,
        Instant adminSearchFailedDeliveryCaseLatestFailureTime,
        String adminSearchFailedDeliveryCaseLatestInternalNote,
        String adminSearchFailedDeliveryCaseLatestWorkerUsername,
        boolean adminSearchFailedDeliveryCaseIsRepeatedFailure,
        boolean adminSearchFailedDeliveryCaseHasOpenShortageCase,
        boolean adminSearchFailedDeliveryCaseOrderIsPaid) {
}
