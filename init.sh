#!/bin/sh
set -eu
psql -v ON_ERROR_STOP=1 --username postgres --dbname pulse --set=pw="$APP_PASSWORD" <<'SQL'
CREATE ROLE pulse_writer LOGIN PASSWORD :'pw';
CREATE TABLE pulse_meta(id int PRIMARY KEY, topology jsonb NOT NULL);
CREATE TABLE pulse_events(id uuid PRIMARY KEY, device text NOT NULL,
 observed timestamptz NOT NULL, failed boolean NOT NULL, UNIQUE(device,observed));
CREATE INDEX pulse_time ON pulse_events(observed);
GRANT SELECT, INSERT ON pulse_events,pulse_meta TO pulse_writer;
SQL
