package com.lms.backend.admin.delivery;

import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/admin/failed-delivery-cases")
public class AdminDeliveryCaseController {
    private final AdminDeliveryCaseService adminDeliveryCaseService;

    public AdminDeliveryCaseController(AdminDeliveryCaseService adminDeliveryCaseService) {
        this.adminDeliveryCaseService = adminDeliveryCaseService;
    }

    @GetMapping
    public AdminSearchFailedDeliveryCaseResponse adminSearchFailedDeliveryCase(
            @RequestParam(defaultValue = "ALL") String adminSearchFailedDeliveryCaseFilter,
            @RequestParam(defaultValue = "1") int adminSearchFailedDeliveryCasePageNumber) {
        return adminDeliveryCaseService.adminSearchFailedDeliveryCase(
                adminSearchFailedDeliveryCaseFilter, adminSearchFailedDeliveryCasePageNumber);
    }

    @GetMapping("/csv")
    public ResponseEntity<byte[]> adminDownloadFailedDeliveryCaseCSV(
            @RequestParam(defaultValue = "ALL") String adminSearchFailedDeliveryCaseFilter) {
        return adminDeliveryCaseService.adminDownloadFailedDeliveryCaseCSV(adminSearchFailedDeliveryCaseFilter);
    }
}
