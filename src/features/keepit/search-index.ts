// Keeps the full-text index (`kp_search`) in step: every write that changes a bookmark's words calls this in the same
// write. A deleted bookmark leaves the index through triggers (schema.ts). Runs inside the Durable Object.

export function indexBookmark(sql: SqlStorage, id: string) {
  sql.exec('INSERT INTO kp_search_docs (bookmark_id) VALUES (?) ON CONFLICT DO NOTHING', id)
  sql.exec('DELETE FROM kp_search WHERE rowid = (SELECT id FROM kp_search_docs WHERE bookmark_id = ?)', id)
  sql.exec(`INSERT INTO kp_search (rowid, title, tags, url, body)
    SELECT d.id, concat_ws(' ', b.title, l.title),
      (SELECT group_concat(t.name, ' ') FROM kp_bookmark_tags bt JOIN kp_tags t ON t.id = bt.tag_id WHERE bt.bookmark_id = b.id),
      coalesce(l.url, x.source_url, a.source_url),
      concat_ws(' ', b.note, b.summary, x.text, l.description, l.author, l.publisher, a.file_name, r.text, f.text)
    FROM kp_search_docs d JOIN kp_bookmarks b ON b.id = d.bookmark_id
      LEFT JOIN kp_links l ON l.bookmark_id = b.id LEFT JOIN kp_texts x ON x.bookmark_id = b.id
      LEFT JOIN kp_assets a ON a.bookmark_id = b.id AND a.type = 'bookmarkAsset'
      LEFT JOIN kp_articles r ON r.bookmark_id = b.id LEFT JOIN kp_asset_texts f ON f.bookmark_id = b.id
    WHERE d.bookmark_id = ?`, id)
  // Its vector is about the old words (vectors.ts).
  sql.exec('UPDATE kp_bookmarks SET embedding_status = NULL WHERE id = ? AND embedding_status IS NOT NULL', id)
}
