-- Logging someone out looks for their rows by this value
CREATE INDEX "verifications_value_idx" ON "verifications"("value");

-- The same guard that "smsPrice" has
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_brand_price_not_negative" CHECK ("brandPrice" >= 0);
ALTER TABLE "businesses" ADD CONSTRAINT "businesses_call_price_not_negative" CHECK ("callPrice" >= 0);
