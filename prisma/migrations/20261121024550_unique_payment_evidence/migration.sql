CREATE UNIQUE INDEX "Payment_method_evidenceReference_key" ON "Payment"("method", "evidenceReference");

CREATE UNIQUE INDEX "Refund_method_evidenceReference_key" ON "Refund"("method", "evidenceReference");
