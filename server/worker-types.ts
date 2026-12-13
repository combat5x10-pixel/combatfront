// Minimal structural types for the Cloudflare D1 binding used by typed server
// modules. Type-only: nothing here is emitted into the Worker.
export interface D1Result<Row = Record<string, unknown>> {
  results: Row[]
  meta?: { changes?: number }
}
export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  run(): Promise<D1Result>
  first<Row = Record<string, unknown>>(): Promise<Row | null>
  all<Row = Record<string, unknown>>(): Promise<D1Result<Row>>
}
export interface D1Database {
  prepare(sql: string): D1PreparedStatement
  batch(statements: D1PreparedStatement[]): Promise<D1Result[]>
}
export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>
/** An error carrying the HTTP status that the handler returns to the client. */
export type StatusError = Error & { status?: number; code?: string }
