-- CreateIndex
CREATE INDEX "Installation_customerId_createdAt_idx" ON "Installation"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Installation_invoiceId_idx" ON "Installation"("invoiceId");

-- CreateIndex
CREATE INDEX "Installation_status_createdAt_idx" ON "Installation"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Installation_createdAt_idx" ON "Installation"("createdAt");

-- CreateIndex
CREATE INDEX "InstallationItem_productId_idx" ON "InstallationItem"("productId");

-- CreateIndex
CREATE INDEX "InventoryMovement_type_createdAt_idx" ON "InventoryMovement"("type", "createdAt");

-- CreateIndex
CREATE INDEX "InventoryMovement_createdAt_idx" ON "InventoryMovement"("createdAt");

-- CreateIndex
CREATE INDEX "Invoice_customerId_createdAt_idx" ON "Invoice"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Invoice_quotationId_idx" ON "Invoice"("quotationId");

-- CreateIndex
CREATE INDEX "Invoice_status_createdAt_idx" ON "Invoice"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Invoice_createdAt_idx" ON "Invoice"("createdAt");

-- CreateIndex
CREATE INDEX "InvoiceItem_productId_idx" ON "InvoiceItem"("productId");

-- CreateIndex
CREATE INDEX "Product_name_idx" ON "Product"("name");

-- CreateIndex
CREATE INDEX "Product_lowStockThreshold_name_idx" ON "Product"("lowStockThreshold", "name");

-- CreateIndex
CREATE INDEX "Quotation_customerId_createdAt_idx" ON "Quotation"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Quotation_status_createdAt_idx" ON "Quotation"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Quotation_createdAt_idx" ON "Quotation"("createdAt");

-- CreateIndex
CREATE INDEX "QuotationItem_productId_idx" ON "QuotationItem"("productId");

-- CreateIndex
CREATE INDEX "Warranty_installationId_idx" ON "Warranty"("installationId");

-- CreateIndex
CREATE INDEX "Warranty_installationItemId_idx" ON "Warranty"("installationItemId");

-- CreateIndex
CREATE INDEX "Warranty_productId_expiresAt_idx" ON "Warranty"("productId", "expiresAt");
