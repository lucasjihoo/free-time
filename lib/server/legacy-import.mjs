// Exact allowlist. JSON never supplies SQL identifiers. Does not import sessions.
export const legacyColumns = {
  profiles:['uid','handle','nickname','color','avatar_key'],
  credentials:['uid','password_hash','created_at'],
  rooms:['id','name','description','owner','join_mode','created_at'],
  room_members:['room_id','uid','status','joined_at'],
  events:['id','owner','title','date','time','note','room_id'],
  letters:['id','sender','recipient','title','body','status','created','event_title','event_date','event_time','room_id'],
  chat_messages:['seq','sender','recipient','body','created_at','read_at','client_id'],
};

export async function importLegacy(client, source) {
  if (!source || source.format !== 'free-time-export-v1' || !source.tables) throw new Error('Invalid export format');
  for (const [table,columns] of Object.entries(legacyColumns)) {
    if (!Array.isArray(source.tables[table])) throw new Error('Missing table: '+table);
    for (const row of source.tables[table]) {
      if (!row || columns.some(column=>!Object.hasOwn(row,column))) throw new Error('Missing columns in '+table);
    }
  }
  /** @type {Record<string, number>} */
  const counts={};
  await client.query('BEGIN');
  try {
    // Stop competing writes while checking emptiness and inserting the snapshot.
    await client.query('LOCK TABLE '+Object.keys(legacyColumns).map(t=>'free_time.'+t).join(',')+' IN ACCESS EXCLUSIVE MODE');
    for (const table of Object.keys(legacyColumns)) {
      const existing=await client.query('SELECT 1 FROM free_time.'+table+' LIMIT 1');
      if (existing.rows.length) throw new Error('Target must be empty: '+table);
    }
    for (const [table,columns] of Object.entries(legacyColumns)) {
      const sql='INSERT INTO free_time.'+table+' ('+columns.join(',')+') VALUES ('+columns.map((_,i)=>'$'+(i+1)).join(',')+')';
      for (const row of source.tables[table]) {
        const values=columns.map(column=>column==='handle'?String(row[column]).toLowerCase():row[column]);
        await client.query(sql,values);
      }
      counts[table]=source.tables[table].length;
    }
    // Explicit historical sequence IDs must not collide with the next new chat.
    await client.query("SELECT setval(pg_get_serial_sequence('free_time.chat_messages','seq'),COALESCE(MAX(seq),1),MAX(seq) IS NOT NULL) FROM free_time.chat_messages");
    await client.query('COMMIT');
    return counts;
  } catch(error) {
    await client.query('ROLLBACK');
    throw error;
  }
}
