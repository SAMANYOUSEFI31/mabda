/**
 * The messages of the server's own faults, by their form (src/core/scrub.ts says how a form is written, and why nothing else is kept).
 * A fault whose message is not here is still reported, with its type, its code and its place; add the form when it is met.
 */
import { PAGE_FORMS } from '../src/core/scrub.ts';

export const SERVER_FORMS: readonly string[] = [
  // ours (server/diagnostics.test.ts fails when a message we throw has no form)
  'not a Mabda database dump', 'it is not a Mabda database', 'only a .sqlite file can take the place of a .sqlite file', 'the file is damaged (*)',
  'the copy is from a newer schema (#) than this database (#); update Mabda first', 'the copy has a table this database does not know: *',
  'the write-ahead log is in use; the erased pages are still in it', 'an async route cannot be one transaction*', '* says which row of the page this is, so it is not changed in place*', 'a write is done with run()', 'the act changed «*» and did not say it*', 'schema item not translated: *',
  'INSERT OR REPLACE: no primary key known for *', 'unsupported trigger: *', 'the sample builder never calls the AI (*)', 'life sample: no * thought containing *',
  'models.json: tier * needs at least one candidate model', 'models.json: tier * is missing effort *', 'models.json: بخش intelligence نیست',
  'createIntelligence: store یا db لازم است', 'پیکربندی لایهٔ هوش نامعتبر است:*', 'ترکیب نامعتبر:*', 'پیشنهاد پیدا نشد.', 'budgetTokens باید مثبت باشد',
  '$ request of another shape: $',
  'kavenegar # #', 'kavenegar #',
  // SQLite
  'UNIQUE constraint failed: @', 'NOT NULL constraint failed: @', 'CHECK constraint failed: @', 'CHECK constraint failed: *', 'FOREIGN KEY constraint failed',
  'no such table: @', 'no such column: @', 'no such column: *', 'table @ has no column named @', 'near *: syntax error', 'database is locked', 'database table is locked*',
  'database disk image is malformed', 'disk I/O error', 'database or disk is full', 'attempt to write a readonly database', 'unable to open database file', 'file is not a database',
  'cannot start a transaction within a transaction', 'The database connection is not open', 'This database connection is busy executing a query', 'Too few parameter values were provided',
  'Too many parameter values were provided', 'Missing named parameter *', 'SQLite3 can only bind numbers, strings, bigints, buffers, and null', 'string or blob too big',
  // Postgres
  'duplicate key value violates unique constraint "@"', 'null value in column "@" of relation "@" violates not-null constraint', 'new row for relation "@" violates check constraint "@"',
  'insert or update on table "@" violates foreign key constraint "@"', 'relation "@" does not exist', 'column "@" of relation "@" does not exist', 'column "@" does not exist', 'column @ does not exist',
  'syntax error at or near *', 'invalid input syntax for type *', 'value too long for type *', 'invalid byte sequence for encoding *', 'unsupported Unicode escape sequence', 'operator does not exist: *',
  'function * does not exist', 'there is no unique or exclusion constraint matching the ON CONFLICT specification', 'could not determine data type of parameter *', 'integer out of range',
  'canceling statement due to lock timeout', 'canceling statement due to statement timeout', 'canceling statement due to user request', 'deadlock detected', 'could not serialize access*',
  'current transaction is aborted, commands ignored until end of transaction block', 'terminating connection due to *', 'Connection terminated unexpectedly', 'Connection terminated due to connection timeout',
  'Connection terminated', 'timeout exceeded when trying to connect', 'timeout expired', 'Query read timeout', 'sorry, too many clients already', 'remaining connection slots are reserved*',
  'password authentication failed for user *', 'no pg_hba.conf entry for *', 'database * does not exist', 'The server does not support SSL connections', 'the database system is *',
  'cached plan must not change result type', 'bind message supplies # parameters, but prepared statement * requires #', 'could not extend file *', 'out of memory', 'out of shared memory',
  'Client has encountered a connection error and is not queryable', 'Client was closed and is not queryable', 'cannot execute * in a read-only transaction',
  // Node and Express
  'connect ECONNREFUSED *', 'connect ETIMEDOUT *', 'connect EHOSTUNREACH *', 'getaddrinfo ENOTFOUND *', 'getaddrinfo EAI_AGAIN *', 'read ECONNRESET', 'write ECONNRESET', 'write EPIPE', 'socket hang up',
  'ENOENT: no such file or directory, *', 'ENOSPC: no space left on device, *', 'EACCES: permission denied, *', 'EROFS: read-only file system, *', 'EMFILE: too many open files, *',
  'Cannot find module *', 'Cannot find package *', 'The * argument must be *', 'Cannot set headers after they are sent to the client', 'write after end', 'premature close', 'Premature close',
  'request entity too large', 'self-signed certificate*', 'certificate has expired', 'The operation was aborted due to timeout', 'Failed to decode param *',
  ...PAGE_FORMS,
];
