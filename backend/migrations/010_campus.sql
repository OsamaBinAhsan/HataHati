-- Which campus a walker plays for in the weekly league. Free text from a short fixed list chosen in the app.
ALTER TABLE users ADD COLUMN IF NOT EXISTS campus TEXT;
