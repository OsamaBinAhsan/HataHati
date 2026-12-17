-- The phone cannot see Google's transaction_id, so it sends its own random nonce as AdMob "custom_data".
ALTER TABLE ad_receipts ADD COLUMN nonce TEXT;
CREATE UNIQUE INDEX ad_receipts_nonce_key ON ad_receipts(nonce) WHERE nonce IS NOT NULL;
