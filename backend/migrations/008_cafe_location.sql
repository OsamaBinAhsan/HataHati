-- Optional cafe coordinates so the app can show how many minutes away each offer is.
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE merchants ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
