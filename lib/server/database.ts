import 'server-only';
import type {PoolClient, QueryResultRow} from 'pg';
import {getPool} from './connection.mjs';

const tables = new Set(['memberships','blocked_emails','member_audit','user_presence','profiles','credentials','sessions','auth_limits','rooms','room_members','events','letters','chat_messages']);

// Only developer-authored SQL is accepted here. Values always use parameters.
// Qualify application tables into the non-public schema and translate the old
// positional placeholders without modifying quoted SQL strings.
export function compileQuery(sql: string) {
  let index = 0;
  return sql.replace(/'(?:''|[^'])*'|\?|\b[a-z_][a-z_0-9]*\b/gi, (token, offset: number) => {
    if (token === '?') return '$' + (++index);
    if (tables.has(token) && sql[offset - 1] !== '.') return 'free_time.' + token;
    return token;
  });
}

type Row = Record<string, unknown>;
type Value = string | number | boolean | null;
class Statement {
  readonly sql: string;
  constructor(sql: string, readonly values: Value[] = []) { this.sql = sql; }
  bind(...values: Value[]) { return new Statement(this.sql, values); }
  async execute(client?: PoolClient) {
    return (client || getPool()).query<QueryResultRow>(compileQuery(this.sql), this.values);
  }
  async first<T = Row>(): Promise<T | null> {
    const result = await this.execute();
    return (result.rows[0] as T | undefined) ?? null;
  }
  async all<T = Row>() {
    return {results: (await this.execute()).rows as T[]};
  }
  async run() {
    return {meta: {changes: (await this.execute()).rowCount || 0}};
  }
}

const db = {
  prepare(sql: string) { return new Statement(sql); },
  async batch(statements: Statement[]) {
    const client = await getPool().connect();
    try {
      await client.query('BEGIN');
      const results = [];
      for (const statement of statements) {
        const result = await statement.execute(client);
        results.push({meta: {changes: result.rowCount || 0}, results: result.rows});
      }
      await client.query('COMMIT');
      return results;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally { client.release(); }
  },
};
export const database = () => db;
export const isUniqueViolation = (error: unknown) =>
  !!error && typeof error === 'object' && 'code' in error && error.code === '23505';
