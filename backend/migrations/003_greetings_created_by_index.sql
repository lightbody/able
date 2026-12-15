-- The "Mine" live view (my-greetings) filters on created_by, as any
-- owner-scoped view filters on its owner column.
CREATE INDEX greetings_created_by_idx ON greetings (created_by);
