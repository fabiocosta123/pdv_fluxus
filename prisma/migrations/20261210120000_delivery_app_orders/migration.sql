-- AlterTable
ALTER TABLE "DeliveryOrder" ADD COLUMN "externalOrderId" TEXT;
ALTER TABLE "DeliveryOrder" ADD COLUMN "pixPrepaid" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryOrder_externalOrderId_key" ON "DeliveryOrder"("externalOrderId");

-- CreateTable
CREATE TABLE "DeliveryPixCharge" (
    "externalOrderId" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "copyPaste" TEXT NOT NULL,
    "qrPayload" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeliveryPixCharge_pkey" PRIMARY KEY ("externalOrderId")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeliveryPixCharge_chargeId_key" ON "DeliveryPixCharge"("chargeId");
