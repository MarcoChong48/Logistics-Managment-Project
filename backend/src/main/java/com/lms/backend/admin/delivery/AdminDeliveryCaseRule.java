package com.lms.backend.admin.delivery;

public final class AdminDeliveryCaseRule {
    private AdminDeliveryCaseRule() {
    }

    public static boolean adminCheckRepeatedFailure(long failureCount, int reviewThreshold) {
        return failureCount >= reviewThreshold;
    }
}
