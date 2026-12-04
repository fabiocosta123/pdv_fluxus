ALTER TABLE "Expense" ADD COLUMN "paidAmount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Expense" ADD COLUMN "recurrence" TEXT;
ALTER TABLE "Expense" ADD COLUMN "recurrenceGroup" TEXT;
ALTER TABLE "Expense" ADD COLUMN "recurrenceIndex" INTEGER;
ALTER TABLE "Expense" ADD COLUMN "recurrenceTotal" INTEGER;
UPDATE "Expense" SET "paidAmount" = "amount" WHERE "status" = 'PAID';

CREATE TABLE "ExpensePayment" (
    "id" TEXT NOT NULL,
    "expenseId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExpensePayment_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ExpensePayment_expenseId_idx" ON "ExpensePayment"("expenseId");
CREATE INDEX "ExpensePayment_paidAt_idx" ON "ExpensePayment"("paidAt");
CREATE INDEX "Expense_recurrenceGroup_idx" ON "Expense"("recurrenceGroup");

ALTER TABLE "ExpensePayment" ADD CONSTRAINT "ExpensePayment_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "ExpensePayment" ("id", "expenseId", "amount", "method", "paidAt")
SELECT gen_random_uuid()::text, "id", "amount", COALESCE("method", 'OTHER'::"PaymentMethod"), COALESCE("paidAt", "updatedAt")
FROM "Expense"
WHERE "status" = 'PAID';

ALTER TABLE "PurchaseOrderItem" ADD COLUMN "salePrice" INTEGER NOT NULL DEFAULT 0;
