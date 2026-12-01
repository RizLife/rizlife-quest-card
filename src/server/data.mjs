// PostgREST defaults to a bounded response. Never aggregate a silently truncated page.
export async function allRows(queryFactory, pageSize = 500) {
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await queryFactory().range(offset, offset + pageSize - 1);
    if (error) throw error;
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}

export function latestAttempts(rows) {
  const latest = new Map();
  for (const row of rows) {
    const key = `${row.student_id}:${row.quest_id}`;
    if (!latest.has(key) || Number(row.id) > Number(latest.get(key).id)) latest.set(key, row);
  }
  return [...latest.values()];
}

export async function rowsByIds(queryFactory, ids, chunkSize = 100) {
  const rows = [];
  for (let offset = 0; offset < ids.length; offset += chunkSize) {
    rows.push(...await allRows(() => queryFactory(ids.slice(offset, offset + chunkSize))));
  }
  return rows;
}
