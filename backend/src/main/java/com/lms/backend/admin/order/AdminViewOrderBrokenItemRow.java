package com.lms.backend.admin.order;

import java.time.Instant;

public record AdminViewOrderBrokenItemRow(long movementID, String adminViewOrderBrokenItemSKU,
        String adminViewOrderBrokenItemProductName, int units, String reasonCode, String note, Instant eventTime,
        String adminViewOrderBrokenItemActorUsername) {}
