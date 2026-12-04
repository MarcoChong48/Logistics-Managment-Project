package com.lms.backend.admin.delivery;

import java.util.List;

/** One page of matching failed delivery cases and the repeated-failure threshold. */
public record AdminSearchFailedDeliveryCaseResponse(
        List<AdminSearchFailedDeliveryCaseRow> adminSearchFailedDeliveryCaseRowList,
        int adminSearchFailedDeliveryCasePageNumber,
        int adminSearchFailedDeliveryCaseTotalPageCount,
        long adminSearchFailedDeliveryCaseTotalRowCount,
        int adminSearchFailedDeliveryCaseReviewFailureCount) {
}
