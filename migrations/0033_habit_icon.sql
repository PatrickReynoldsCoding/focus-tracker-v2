-- Habits: an icon for the Today widget's tiles and the habit pages ("e:<emoji>", "s:<symbol>" or "l:<language>"; NULL = none).
-- Additive.
ALTER TABLE habits ADD COLUMN icon TEXT;
