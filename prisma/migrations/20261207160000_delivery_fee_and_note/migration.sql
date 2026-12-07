-- AlterTable
ALTER TABLE "DeliveryOrder" ADD COLUMN "note" TEXT;
ALTER TABLE "DeliveryOrder" ADD COLUMN "deliveryFee" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "DeliveryOrder" ADD COLUMN "cashReceived" INTEGER;
