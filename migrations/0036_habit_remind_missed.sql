-- Habits: keep a habit with chosen days on Today on its other days while a session of the week was missed
-- (1 = on). Additive: existing habits keep showing only on their days.
ALTER TABLE habits ADD COLUMN remind_missed INTEGER NOT NULL DEFAULT 0;
