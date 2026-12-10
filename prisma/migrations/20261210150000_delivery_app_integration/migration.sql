-- AlterTable
ALTER TABLE "DeliveryOrder" ADD COLUMN "externalOrderId" TEXT;
ALTER TABLE "DeliveryOrder" ADD COLUMN "pixPrepaid" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryOrder_externalOrderId_key" ON "DeliveryOrder"("externalOrderId");

-- CreateTable
CREATE TABLE "DeliveryPixCharge" (
    "id" TEXT NOT NULL,
    "externalOrderId" TEXT NOT NULL,
    "providerRef" TEXT NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "copyPaste" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryPixCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryPixCharge_externalOrderId_key" ON "DeliveryPixCharge"("externalOrderId");

-- CreateIndex
CREATE INDEX "DeliveryPixCharge_status_createdAt_idx" ON "DeliveryPixCharge"("status", "createdAt");
