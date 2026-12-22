-- Categories: their place among the habit groups (docs/DECISIONS.md D98), apart from their own order.
-- Empty = after the ones that have a place, in the categories' own order. Additive.
ALTER TABLE categories ADD COLUMN habit_ord REAL;
