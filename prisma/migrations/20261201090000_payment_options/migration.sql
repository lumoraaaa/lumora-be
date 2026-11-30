-- Two ways to pay a booking (docs/payment-options.md):
--   PAY_NOW   pay the whole price by QR right after booking (slot held 30 minutes)
--   PAY_LATER pay the whole price after the shoot
-- The old deposit flow is removed together with every booking that used it.

-- 1. Delete deposit-era bookings and everything that hangs off them.
CREATE TEMP TABLE "_old_booking" AS
SELECT b.id
FROM "ShootBooking" b
WHERE b.status IN ('PENDING_DEPOSIT', 'DEPOSIT_PAID')
   OR COALESCE(b."depositSnapshotVnd", 0) > 0
   OR EXISTS (SELECT 1 FROM "Payment" p WHERE p."bookingId" = b.id AND p.kind = 'DEPOSIT')
   OR EXISTS (
     SELECT 1 FROM "ShootStatusHistory" h
     WHERE h."bookingId" = b.id
       AND (h."fromStatus" IN ('PENDING_DEPOSIT', 'DEPOSIT_PAID') OR h."toStatus" IN ('PENDING_DEPOSIT', 'DEPOSIT_PAID'))
   )
   OR EXISTS (
     SELECT 1 FROM "BookingRescheduleRequest" r
     WHERE r."bookingId" = b.id AND r."previousStatus" IN ('PENDING_DEPOSIT', 'DEPOSIT_PAID')
   );

CREATE TEMP TABLE "_old_payment" AS
SELECT id FROM "Payment" WHERE "bookingId" IN (SELECT id FROM "_old_booking");

DELETE FROM "BankTransaction"
WHERE "paymentId" IN (SELECT id FROM "_old_payment")
   OR "refundId" IN (SELECT id FROM "Refund" WHERE "paymentId" IN (SELECT id FROM "_old_payment"));
DELETE FROM "Refund" WHERE "paymentId" IN (SELECT id FROM "_old_payment");
DELETE FROM "PaymentTransaction" WHERE "paymentId" IN (SELECT id FROM "_old_payment");
DELETE FROM "Payment" WHERE id IN (SELECT id FROM "_old_payment");
DELETE FROM "Invoice" WHERE "bookingId" IN (SELECT id FROM "_old_booking");
DELETE FROM "ShootBooking" WHERE id IN (SELECT id FROM "_old_booking");
DROP TABLE "_old_payment";
DROP TABLE "_old_booking";

-- 2. ShootStatus: PENDING_DEPOSIT becomes PENDING_PAYMENT, DEPOSIT_PAID is removed.
ALTER TYPE "ShootStatus" RENAME TO "ShootStatus_old";
CREATE TYPE "ShootStatus" AS ENUM ('PENDING_PAYMENT', 'CONFIRMED', 'ASSIGNED', 'IN_PROGRESS', 'SHOT', 'PHOTO_SELECTION', 'EDITING', 'DELIVERED', 'COMPLETED', 'EXPIRED', 'RESCHEDULE_REQUESTED', 'CANCELLED');
ALTER TABLE "ShootBooking" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "ShootBooking" ALTER COLUMN "status" TYPE "ShootStatus" USING ("status"::text::"ShootStatus");
ALTER TABLE "ShootBooking" ALTER COLUMN "status" SET DEFAULT 'ASSIGNED';
ALTER TABLE "ShootStatusHistory" ALTER COLUMN "fromStatus" TYPE "ShootStatus" USING ("fromStatus"::text::"ShootStatus");
ALTER TABLE "ShootStatusHistory" ALTER COLUMN "toStatus" TYPE "ShootStatus" USING ("toStatus"::text::"ShootStatus");
ALTER TABLE "BookingRescheduleRequest" ALTER COLUMN "previousStatus" TYPE "ShootStatus" USING ("previousStatus"::text::"ShootStatus");
DROP TYPE "ShootStatus_old";

-- 3. PaymentKind: DEPOSIT becomes PREPAY (full payment at booking time).
ALTER TYPE "PaymentKind" RENAME VALUE 'DEPOSIT' TO 'PREPAY';

-- 4. Payment option per booking.
CREATE TYPE "BookingPaymentOption" AS ENUM ('PAY_NOW', 'PAY_LATER');
ALTER TABLE "ShootBooking" ADD COLUMN "paymentOption" "BookingPaymentOption" NOT NULL DEFAULT 'PAY_LATER';

-- 5. Deposit settings and snapshots are no longer used.
ALTER TABLE "ServicePackage" DROP CONSTRAINT "ServicePackage_values_check";
ALTER TABLE "ServicePackage" DROP COLUMN "depositPercent";
ALTER TABLE "ServicePackage" ADD CONSTRAINT "ServicePackage_values_check"
  CHECK (
    "priceVnd" > 0 AND "durationMinutes" > 0 AND
    "deliveredPhotoCount" > 0 AND "editedPhotoCount" >= 0 AND
    "editedPhotoCount" <= "deliveredPhotoCount"
  );
-- The studio's free-text payment policy keeps its content under a neutral name.
ALTER TABLE "StudioSettings" RENAME COLUMN "depositPolicy" TO "paymentPolicy";
ALTER TABLE "ShootBooking" DROP COLUMN "depositSnapshotVnd",
DROP COLUMN "depositPercentSnapshot",
DROP COLUMN "depositPolicySnapshot";
