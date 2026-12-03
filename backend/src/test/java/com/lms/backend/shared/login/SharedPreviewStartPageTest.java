package com.lms.backend.shared.login;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.lms.backend.shared.value.SharedUserRole;
import org.junit.jupiter.api.Test;

class SharedPreviewStartPageTest {

    @Test
    void warehouseUsesOnlyItsOwnPreviewFlag() {
        assertEquals("/warehouse/warehouse-available-orders.html", SharedStartPageRule.sharedFindStartPage(
                SharedUserRole.WAREHOUSE_WORKER, true, true, false));
        assertEquals("/warehouse/redesign/index.html#/warehouse/overview", SharedStartPageRule.sharedFindStartPage(
                SharedUserRole.WAREHOUSE_WORKER, false, false, true));
    }

    @Test
    void clientAndDeliveryPreviewsStayAvailableAlongsideWarehouse() {
        assertEquals("/client/redesign/index.html#/client/overview", SharedStartPageRule.sharedFindStartPage(
                SharedUserRole.CLIENT, true, true, true));
        assertEquals("/delivery/redesign/index.html#/delivery/overview", SharedStartPageRule.sharedFindStartPage(
                SharedUserRole.DELIVERY_WORKER, true, true, true));
        assertEquals("/admin/admin-dashboard.html", SharedStartPageRule.sharedFindStartPage(
                SharedUserRole.ADMIN, true, true, true));
    }
}
