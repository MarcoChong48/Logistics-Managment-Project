package com.lms.backend.admin.dashboard;

// ===== SECTION 1: SIDE MENU RESPONSE =====

public record AdminViewMenuCounterResponse(
        long adminViewMenuCounterOpenShortageCaseCount,
        long adminViewMenuCounterPickingFailedCount,
        long adminViewMenuCounterReturnDamagedCount,
        long adminViewMenuCounterWaitingForDeliveryWorkerCount,
        long adminViewMenuCounterUnresolvedRefundCount,
        long adminViewMenuCounterUnreadNotificationCount) {
}
