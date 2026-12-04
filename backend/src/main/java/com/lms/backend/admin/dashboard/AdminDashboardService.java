package com.lms.backend.admin.dashboard;

import static com.lms.backend.admin.dashboard.AdminDashboardRule.adminCountActiveOrder;
import static com.lms.backend.admin.dashboard.AdminDashboardRule.adminCountOpenCaseTotal;

import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import com.lms.backend.admin.delivery.AdminDeliveryCaseService;
import com.lms.backend.admin.product.AdminProductService;
import com.lms.backend.admin.product.AdminSearchProductRow;
import com.lms.backend.admin.refund.AdminRefundService;
import com.lms.backend.admin.shortage.AdminShortageCaseStatus;
import com.lms.backend.admin.shortage.AdminShortageService;
import com.lms.backend.admin.user.AdminUserService;
import com.lms.backend.shared.database.CustomerOrderRepository;
import com.lms.backend.shared.login.SharedCurrentUserReader;
import com.lms.backend.shared.value.SharedOrderStatus;

@Service
public class AdminDashboardService {

    // ===== SECTION 1: OTHER CLASSES THIS CLASS USES =====

    private final CustomerOrderRepository adminDashboardOrderRepository;
    private final AdminProductService adminDashboardProductService;
    private final AdminShortageService adminDashboardShortageService;
    private final AdminDeliveryCaseService adminDashboardDeliveryCaseService;
    private final AdminRefundService adminDashboardRefundService;
    private final AdminUserService adminDashboardUserService;
    private final JdbcClient database;
    private final SharedCurrentUserReader currentUser;

    /**
     * What it does: Connects the dashboard to the same data and rules as the Admin lists.
     * Input: The order repository and the linked lists' services.
     * Output: A dashboard and menu counter service.
     */
    public AdminDashboardService(CustomerOrderRepository adminDashboardOrderRepository,
            AdminProductService adminDashboardProductService, AdminShortageService adminDashboardShortageService,
            AdminDeliveryCaseService adminDashboardDeliveryCaseService, AdminRefundService adminDashboardRefundService,
            AdminUserService adminDashboardUserService, JdbcClient database, SharedCurrentUserReader currentUser) {
        this.adminDashboardOrderRepository = adminDashboardOrderRepository;
        this.adminDashboardProductService = adminDashboardProductService;
        this.adminDashboardShortageService = adminDashboardShortageService;
        this.adminDashboardDeliveryCaseService = adminDashboardDeliveryCaseService;
        this.adminDashboardRefundService = adminDashboardRefundService;
        this.adminDashboardUserService = adminDashboardUserService;
        this.database = database;
        this.currentUser = currentUser;
    }

    // ===== SECTION 2: adminViewDashboard =====

    /**
     * What it does: Summarizes the Admin lists as one database snapshot.
     * Input: None.
     * Output: The order, stock, case and account counts and up to five low-stock products.
     * Placeholder: PI-06 reads unavailable stock and PI-08 reads the shared workflow rows.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public AdminViewDashboardResponse adminViewDashboard() {
        // PLACEHOLDER INPUT PI-08
        // From: Client, Warehouse, Delivery and Payment.
        // What: The shared workflow rows counted here and on the linked lists.
        // How to use: The other roles write these rows. The test tools supply local examples.
        Map<String, Long> adminViewDashboardOrderStatusCountMap = statusCounts();
        List<AdminViewDashboardOrderStatusCount> adminViewDashboardOrderStatusCountList =
                Arrays.stream(SharedOrderStatus.values()).map(orderStatus -> new AdminViewDashboardOrderStatusCount(
                        orderStatus.name(), adminViewDashboardOrderStatusCountMap.getOrDefault(orderStatus.name(), 0L)))
                        .toList();

        // PLACEHOLDER INPUT PI-06
        // From: Warehouse.
        // What: Product units not available for sale.
        // How to use: Replace the catalogue's unavailable-stock stand-in, which returns zero until integration.
        List<AdminSearchProductRow> adminViewDashboardLowStockRowList =
                adminDashboardProductService.adminReadLowStockProducts("", null);
        List<AdminViewDashboardLowStockProduct> adminViewDashboardLowStockProductList =
                adminViewDashboardLowStockRowList.stream()
                        .sorted(Comparator.comparingInt(AdminSearchProductRow::adminSearchProductAvailableStock)
                                .thenComparing(AdminSearchProductRow::SKU))
                        .limit(5)
                        .map(adminViewDashboardLowStockRow -> new AdminViewDashboardLowStockProduct(
                                adminViewDashboardLowStockRow.productID(), adminViewDashboardLowStockRow.SKU(),
                                adminViewDashboardLowStockRow.name(), adminViewDashboardLowStockRow.lowStockThreshold(),
                                adminViewDashboardLowStockRow.adminSearchProductAvailableStock()))
                        .toList();

        var menu = adminReadMenuCounter(adminViewDashboardOrderStatusCountMap);
        long adminViewDashboardWaitingShortageCaseCount = adminDashboardShortageService.adminSearchShortageCase(
                AdminShortageCaseStatus.WAITING_RESTOCK.name(), 1).adminSearchShortageCaseTotalRowCount();
        long adminViewDashboardLockedUserCount = adminDashboardUserService.adminSearchUser(null, null, "LOCKED_NOW", 1)
                .adminSearchUserTotalRowCount();
        long adminViewDashboardOpenCaseTotalCount = adminCountOpenCaseTotal(
                menu.adminViewMenuCounterOpenShortageCaseCount(), menu.adminViewMenuCounterPickingFailedCount(),
                menu.adminViewMenuCounterReturnDamagedCount(), menu.adminViewMenuCounterWaitingForDeliveryWorkerCount(),
                menu.adminViewMenuCounterUnresolvedRefundCount());
        return new AdminViewDashboardResponse(adminViewDashboardOrderStatusCountList,
                adminCountActiveOrder(adminViewDashboardOrderStatusCountMap), adminViewDashboardLowStockRowList.size(),
                adminViewDashboardLowStockProductList,
                menu.adminViewMenuCounterOpenShortageCaseCount(),
                adminViewDashboardWaitingShortageCaseCount,
                menu.adminViewMenuCounterPickingFailedCount(), menu.adminViewMenuCounterReturnDamagedCount(),
                menu.adminViewMenuCounterWaitingForDeliveryWorkerCount(),
                adminViewDashboardOrderStatusCountMap.getOrDefault(SharedOrderStatus.AWAITING_WAREHOUSE.name(), 0L),
                adminDashboardDeliveryCaseService.adminSearchFailedDeliveryCase("FLAGGED", 1)
                        .adminSearchFailedDeliveryCaseTotalRowCount(),
                menu.adminViewMenuCounterUnresolvedRefundCount(),
                adminViewDashboardLockedUserCount, adminViewDashboardOpenCaseTotalCount);
    }

    // ===== SECTION 3: adminViewMenuCounter =====

    /**
     * What it does: Reads the work queues summarized in the side menu.
     * Input: None.
     * Output: The work counts, without any data change or audit log.
     * Placeholder: PI-08 reads the shared workflow rows.
     */
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public AdminViewMenuCounterResponse adminViewMenuCounter() {
        return adminReadMenuCounter(statusCounts());
    }

    // ===== SECTION 4: HELPER FUNCTIONS =====

    private Map<String, Long> statusCounts() {
        return adminDashboardOrderRepository.adminViewDashboardOrderStatusCount().stream()
                .collect(Collectors.toMap(AdminViewDashboardOrderStatusCount::orderStatus,
                        AdminViewDashboardOrderStatusCount::adminViewDashboardOrderCount));
    }

    /**
     * What it does: Reads work counts using the same filters as their lists.
     * Input: The order counts from the current database snapshot.
     * Output: The work counts for the dashboard and the side menu.
     */
    private AdminViewMenuCounterResponse adminReadMenuCounter(Map<String, Long> statusCounts) {
        long adminReadMenuCounterOpenShortageCaseCount = adminDashboardShortageService.adminSearchShortageCase(
                AdminShortageCaseStatus.OPEN.name(), 1).adminSearchShortageCaseTotalRowCount();
        long adminReadMenuCounterUnresolvedRefundCount = adminDashboardRefundService.adminSearchRefund(true, 1)
                .adminSearchRefundTotalRowCount();
        long waiting = database.sql("""
                SELECT COUNT(*) FROM delivery_package p JOIN customer_order o USING (order_id)
                LEFT JOIN app_user u ON u.user_id = p.assigned_delivery_user_id
                WHERE p.custody_status = 'WAREHOUSE' AND p.emptied_at IS NULL
                    AND o.order_status IN ('READY_FOR_PICKUP', 'READY_FOR_REDELIVERY')
                    AND (u.user_id IS NULL OR u.role <> 'DELIVERY_WORKER' OR u.account_status <> 'ACTIVE')
                """).query(Long.class).single();
        long unread = database.sql("""
                SELECT COUNT(*) FROM notification WHERE recipient_user_id = :admin AND NOT is_read
                """).param("admin", currentUser.sharedReadCurrentUser().userID()).query(Long.class).single();
        return new AdminViewMenuCounterResponse(adminReadMenuCounterOpenShortageCaseCount,
                statusCounts.getOrDefault(SharedOrderStatus.PICKING_FAILED.name(), 0L),
                statusCounts.getOrDefault(SharedOrderStatus.RETURN_DAMAGED.name(), 0L),
                waiting, adminReadMenuCounterUnresolvedRefundCount, unread);
    }
}
