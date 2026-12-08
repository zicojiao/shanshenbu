// Preset opponents are score targets. Verified runs always win nickname collisions and score ties.
const entries = `WITH targets(name, score) AS (VALUES
  ('下班先闪', 100), ('HalfBeat', 350), ('借过一下', 650), ('BlueSneaker', 1000),
  ('贴边小林', 1500), ('MissOneBeat', 2200)
), entries AS (
  SELECT name, score, 0 AS target FROM scores
  UNION ALL
  SELECT name, score, 1 FROM targets
  WHERE NOT EXISTS (SELECT 1 FROM scores WHERE scores.name = targets.name)
)`;

const order = 'score DESC, target, name COLLATE NOCASE';

export function personalStanding(sql, name) {
  return sql.exec(`${entries}, ranked AS (
    SELECT *, ROW_NUMBER() OVER (ORDER BY ${order}) AS rank FROM entries
  ) SELECT name, score, rank FROM ranked WHERE target = 0 AND name = ? COLLATE NOCASE`,
  name.normalize('NFC')).toArray()[0] || null;
}

export function leaderboard(sql, name) {
  const rows = sql.exec(`${entries} SELECT * FROM entries ORDER BY ${order} LIMIT 50`).toArray();
  return name ? { rows, personal: personalStanding(sql, name) } : rows;
}
