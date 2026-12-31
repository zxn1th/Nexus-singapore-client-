ALTER TABLE "User" ADD COLUMN "stripeSubscriptionUpdatedAt" DATETIME;
ALTER TABLE "Invoice" ADD COLUMN "payeeJson" TEXT;

-- Legacy invoices have no historic payee record. Freeze the settings available at upgrade.
UPDATE "Invoice" SET "payeeJson" = (
    SELECT json_object(
        'businessName', "businessName", 'proxyType', "proxyType", 'proxyValue', "proxyValue",
        'address', "address", 'prefix', "prefix"
    )
    FROM "InvoiceSettings" WHERE "InvoiceSettings"."workspaceId" = "Invoice"."workspaceId"
);
