// TEMPORARY TEST CODE - remove before integration
// Stage 7 needs failed delivery cases with controlled attempts and a chosen stage.
package com.lms.backend.admin.temporarytest;

import java.math.BigDecimal;

import com.lms.backend.shared.value.SharedOrderStatus;

public record AdminTemporaryCreateFailedDeliveryCaseRequest(
        BigDecimal adminTemporaryCreateFailedDeliveryCaseFailureCount,
        SharedOrderStatus adminTemporaryCreateFailedDeliveryCaseStage) {
}
