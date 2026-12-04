package com.lms.backend;

import static com.lms.backend.admin.delivery.AdminDeliveryCaseRule.adminCheckRepeatedFailure;
import static org.junit.jupiter.api.Assertions.assertEquals;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

class AdminDeliveryCaseRuleCheckTest {
    @ParameterizedTest
    @CsvSource({"1, false", "2, true", "3, true"})
    void adminCheckReviewThreshold(long failureCount, boolean expected) {
        assertEquals(expected, adminCheckRepeatedFailure(failureCount, 2));
    }
}
