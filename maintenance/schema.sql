-- Run only against a dedicated maintenance metadata database after explicit approval.
-- No existing Hasani application database is used or modified.
BEGIN;
CREATE TABLE IF NOT EXISTS hasani_maintenance_state (
 singleton integer PRIMARY KEY CHECK (singleton = 1),
 state jsonb NOT NULL
);
INSERT INTO hasani_maintenance_state(singleton,state)
VALUES (1,'{"revision":0,"global":null,"apps":{},"audit":[]}'::jsonb)
ON CONFLICT (singleton) DO NOTHING;
COMMIT;
