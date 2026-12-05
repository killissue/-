-- Match only trailing duplicates on executions created by the review video editor.
WITH RECURSIVE
  suffix(value) AS (VALUES (' · 剪辑版')),
  titles(id, title) AS (
    SELECT runs.id, runs.title
    FROM runs, suffix
    WHERE substr(runs.title, -2 * length(suffix.value)) = suffix.value || suffix.value
      AND CASE WHEN json_valid(runs.task_pack_json)
        THEN json_type(runs.task_pack_json, '$.review_edit.id') = 'text'
        ELSE 0 END
    UNION ALL
    SELECT titles.id, substr(titles.title, 1, length(titles.title) - length(suffix.value))
    FROM titles, suffix
    WHERE substr(titles.title, -2 * length(suffix.value)) = suffix.value || suffix.value
  ),
  normalized(id, title) AS (
    SELECT titles.id, titles.title
    FROM titles, suffix
    WHERE substr(titles.title, -2 * length(suffix.value)) <> suffix.value || suffix.value
  )
UPDATE runs
SET title = (SELECT normalized.title FROM normalized WHERE normalized.id = runs.id)
WHERE id IN (SELECT normalized.id FROM normalized);
