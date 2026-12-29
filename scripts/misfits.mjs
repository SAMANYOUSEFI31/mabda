/**
 * What the server turned away at its door while a browser scenario ran (docs/decisions §۱۵۶): the act and the field, read from its own fault log.
 * A type cannot say what a value is when the page runs, so every ordinary walk through the app is also a proof that no right request is refused.
 */
import Database from 'better-sqlite3';

export const misfitsIn = (file) => {
  const db = new Database(file, { readonly: true });
  try { return [...new Set(db.prepare("SELECT message, path FROM client_errors WHERE name = 'Misfit'").all().map((r) => `${r.message} (${r.path})`))]; } finally { db.close(); }
};
