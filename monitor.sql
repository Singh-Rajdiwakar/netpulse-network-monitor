CREATE TABLE IF NOT EXISTS monitors (
 name text PRIMARY KEY, config jsonb NOT NULL, revision integer DEFAULT 1 NOT NULL,
 retired boolean DEFAULT false NOT NULL, state text DEFAULT 'Unknown' NOT NULL,
 misses int DEFAULT 0 NOT NULL, checked double precision, latency double precision,
 fault text, changed double precision
);
CREATE UNIQUE INDEX IF NOT EXISTS monitor_ip ON monitors ((config->>'ip')) WHERE NOT retired;
CREATE TABLE IF NOT EXISTS transitions (
 seq bigserial PRIMARY KEY, device text REFERENCES monitors(name), site text NOT NULL,
 state text NOT NULL, stamp double precision NOT NULL, reason text);
CREATE INDEX IF NOT EXISTS transitions_lookup ON transitions(device,stamp);
GRANT SELECT, INSERT, UPDATE ON monitors TO pulse_writer;
GRANT SELECT, INSERT ON transitions TO pulse_writer;
GRANT USAGE,SELECT ON SEQUENCE transitions_seq_seq TO pulse_writer;
