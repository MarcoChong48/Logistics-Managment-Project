package com.lms.backend.client.order;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import org.junit.jupiter.api.Test;
import org.springframework.boot.test.context.runner.ApplicationContextRunner;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.support.TransactionTemplate;

import com.lms.backend.shared.database.CheckoutPaymentRepository;
import com.lms.backend.shared.database.CustomerOrderReleaseRepository;
import com.lms.backend.shared.database.CustomerOrderRepository;
import com.lms.backend.shared.login.SharedCurrentUserReader;

class ClientTestPaymentSettingsTest {

    private final ApplicationContextRunner application = new ApplicationContextRunner()
            .withUserConfiguration(ClientTestPaymentController.class, ClientTestPaymentService.class)
            .withBean(ClientCheckoutService.class, () -> mock(ClientCheckoutService.class))
            .withBean(CustomerOrderRepository.class, () -> mock(CustomerOrderRepository.class))
            .withBean(CustomerOrderReleaseRepository.class, () -> mock(CustomerOrderReleaseRepository.class))
            .withBean(CheckoutPaymentRepository.class, () -> mock(CheckoutPaymentRepository.class))
            .withBean(SharedCurrentUserReader.class, () -> mock(SharedCurrentUserReader.class))
            .withBean(JdbcClient.class, () -> mock(JdbcClient.class))
            .withBean(TransactionTemplate.class, () -> mock(TransactionTemplate.class));

    @Test
    void testPaymentEndpointIsAbsentByDefault() {
        application.run(context -> assertThat(context).doesNotHaveBean(ClientTestPaymentController.class));
    }

    @Test
    void enablingBothPaymentProvidersRefusesStartup() {
        application.withPropertyValues("lms.client.test-payments.enabled=true", "lms.client.stripe.enabled=true")
                .run(context -> assertThat(context.getStartupFailure()).hasRootCauseMessage(
                        "Stripe and test payments cannot both be on."));
    }
}
