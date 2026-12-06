# LMS integration handoff

Use the [changes preview](../previews/CHANGES_PREVIEW.md) for the updated workflows once the page adapters are merged. This handoff describes starting the shared backend and database directly.

Use the local integration checkout with Docker Desktop in Linux-container mode. Java 21 runs the Maven checks. Node.js 22 with Chrome or Edge runs the browser checks.

## Start the local stack

Create `.env` from `.env.example` if needed. Set `LMS_BOOTSTRAP_ADMIN_TEMPORARY_PASSWORD` to a strong local temporary password and keep `LMS_BOOTSTRAP_ADMIN_RESET_ON_START=false`.

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Run the commands from the repository root on a fresh volume. For an existing local volume, define $stack, run docker @stack up -d db, then complete the database steps before starting the backend.

```powershell
$stack = @('compose','-p','lms-integration-local','-f','compose.yaml','-f','deploy/compose/compose.delivery-integration.yaml')
docker @stack up --build -d
docker @stack ps -a
Invoke-RestMethod http://127.0.0.1:8081/api/shared/health
```

Open `http://127.0.0.1:8081/`. The overlay enables `delivery-full`, waits for migrations 07, 08 and 09, and mounts the private `delivery_proofs` volume at `/app/delivery-proofs`. Both payment providers are disabled by default. `docker @stack stop` retains the database and proofs.

## Databases

For a clean PostgreSQL 17 database, the manual sequence is **01, 03, 04, 06, 07, 08, 09**. Clean Compose volumes apply that sequence during initialization. The Delivery overlay reapplies 07, 08 and 09 before backend startup. The integrated schema has 35 public tables. Optional 05 adds two tables for isolated Stripe sandbox testing. [Database reference](../../database/README.md)

First rehearse pending migrations on a backup restored to a disposable database. If this local `lms` volume already has 01, 03, 04 and 06, the following commands apply 07, 08 and 09 and check the resulting schema. With plain Compose on a populated volume, apply the pending files manually before starting the upgraded backend.

```powershell
docker @stack up -d db
docker @stack run --rm delivery-migrate
docker @stack exec -T db psql -X -U lms -d lms -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE';"
```

## Local test accounts and demonstration

Sign in as `admin_local` with the configured temporary password and change it on first sign-in. In Admin **Users**, create the three test accounts below and complete each account’s first-login password change. Use separate browser profiles for simultaneous role sessions.

| Suggested account | Role | Entry point |
| --- | --- | --- |
| `admin_local` | Admin | Admin dashboard and Orders |
| `demo-client` | Client | Shared Welcome → Open Client Portal |
| `demo-picker` | Warehouse Worker | Available orders |
| `demo-driver` | Delivery Worker | Delivery workspace |

1. Create an order with a delivery address. Use an eligible paid fixture on the integration stack or the test payment provider on the changes preview. The order needs a positive, timestamped accepted payment and exact payment-linked held reservations.
2. Scan each product SKU in Warehouse and confirm packing. Note the package ID and the assigned Delivery Worker.
3. As the assigned worker, collect by package ID or exact package QR text. Start the attempt, upload a synthetic photo or signature, and mark the order **Delivered**.
4. Compare Client tracking and Admin order details. Packing leaves the reservations held. Collection records a pickup stock movement for each product.

For a reproducible demonstration from checkout through Delivered, run `FullFulfillmentFlowCheckTest` against a disposable PostgreSQL 17 database with the full migration sequence and optional 05. The suite signs a synthetic webhook and uses a mocked payment transport.

## Remaining limits

- Active legacy payment reconciliation uses a [manual runbook](STEP_2_PAYMENT_RECONCILIATION.md). There is no Admin reconciliation API. A status-only acceptance cannot authorize fulfillment or refund.
- A `REQUESTED` refund records an obligation. The provider refund placeholder does not transfer money.
- Before rollout, confirm the intended environment’s migration history, proof storage, and provider configuration. [Final handoff checklist](INTEGRATION_CHECKLIST.md#final-validation-and-handoff)
