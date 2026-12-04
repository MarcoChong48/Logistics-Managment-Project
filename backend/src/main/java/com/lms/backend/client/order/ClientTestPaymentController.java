package com.lms.backend.client.order;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import com.lms.backend.shared.error.SharedRuleException;

@RestController
@ConditionalOnProperty(name = "lms.client.test-payments.enabled", havingValue = "true")
class ClientTestPaymentController {

    private final ClientTestPaymentService provider;

    ClientTestPaymentController(ClientTestPaymentService provider) {
        this.provider = provider;
    }

    @PostMapping("/api/client/test-payments/{checkoutId}")
    TestPaymentAnswer answer(@PathVariable long checkoutId, @RequestBody(required = false) TestPaymentInput input) {
        String outcome = input == null ? null : input.outcome();
        if (!"PAY".equals(outcome) && !"DECLINE".equals(outcome)) {
            throw new SharedRuleException(HttpStatus.BAD_REQUEST, "CLIENT_TEST_PAYMENT_INVALID", "Choose Pay or Decline.");
        }
        var answer = provider.answer(checkoutId, "PAY".equals(outcome));
        if (answer == null) {
            throw new SharedRuleException(HttpStatus.PAYMENT_REQUIRED, "CLIENT_TEST_PAYMENT_DECLINED",
                    "The test card was declined. Your items stay held. Try another card.");
        }
        return answer;
    }

    record TestPaymentInput(String outcome) {}

    record TestPaymentAnswer(String orderReference, boolean accepted) {}
}
