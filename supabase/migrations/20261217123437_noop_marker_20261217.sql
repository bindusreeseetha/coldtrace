/*
# No-op marker migration

1. Purpose
- Marker only: no tables, columns, policies, or grants are created or changed.
- Exists to confirm migration tooling connectivity while the edge-function
  deploy pipeline reports "nothing changed" despite no deployed functions.
2. Security changes
- None.
*/
SELECT 1;