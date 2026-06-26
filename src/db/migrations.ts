import { readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import type { Pool, PoolClient } from "pg";

const MIGRATIONS_TABLE = "schema_migrations";

export interface MigrationRunnerOptions {
  migrationsDir?: string;
}

interface MigrationFile {
  id: string;
  upPath: string;
  downPath: string;
}

interface MigrationRow {
  id: string;
}

export async function runMigrations(pool: Pool, options: MigrationRunnerOptions = {}): Promise<string[]> {
  const client = await pool.connect();

  try {
    await ensureMigrationsTable(client);

    const migrations = await listMigrationFiles(options.migrationsDir);
    const applied = await getAppliedMigrationIds(client);
    const pending = migrations.filter((migration) => !applied.has(migration.id));
    const appliedNow: string[] = [];

    for (const migration of pending) {
      const sql = await readFile(migration.upPath, "utf8");

      await client.query("begin");
      try {
        await client.query(sql);
        await client.query(`insert into ${MIGRATIONS_TABLE} (id) values ($1)`, [migration.id]);
        await client.query("commit");
        appliedNow.push(migration.id);
      } catch (error) {
        await client.query("rollback");
        throw error;
      }
    }

    return appliedNow;
  } finally {
    client.release();
  }
}

export async function rollbackLatestMigration(pool: Pool, options: MigrationRunnerOptions = {}): Promise<string[]> {
  const client = await pool.connect();

  try {
    await ensureMigrationsTable(client);

    const latest = await client.query<MigrationRow>(
      `select id from ${MIGRATIONS_TABLE} order by id desc limit 1`
    );
    const latestMigration = latest.rows[0];

    if (!latestMigration) {
      return [];
    }

    const migrations = await listMigrationFiles(options.migrationsDir);
    const migration = migrations.find((candidate) => candidate.id === latestMigration.id);

    if (!migration) {
      throw new Error(`Missing migration file for applied migration ${latestMigration.id}.`);
    }

    const sql = await readFile(migration.downPath, "utf8");

    await client.query("begin");
    try {
      await client.query(sql);
      await client.query(`delete from ${MIGRATIONS_TABLE} where id = $1`, [migration.id]);
      await client.query("commit");
      return [migration.id];
    } catch (error) {
      await client.query("rollback");
      throw error;
    }
  } finally {
    client.release();
  }
}

async function ensureMigrationsTable(client: PoolClient): Promise<void> {
  await client.query(`
    create table if not exists ${MIGRATIONS_TABLE} (
      id text primary key,
      applied_at timestamptz not null default now()
    )
  `);
}

async function getAppliedMigrationIds(client: PoolClient): Promise<Set<string>> {
  const result = await client.query<MigrationRow>(`select id from ${MIGRATIONS_TABLE}`);
  return new Set(result.rows.map((row) => row.id));
}

async function listMigrationFiles(migrationsDir = defaultMigrationsDir()): Promise<MigrationFile[]> {
  const fileNames = await readdir(migrationsDir);
  const upFileNames = fileNames
    .filter((fileName) => fileName.endsWith(".sql") && !fileName.endsWith(".down.sql"))
    .sort();

  return upFileNames.map((fileName) => {
    const id = fileName.replace(/\.sql$/u, "");
    return {
      id,
      upPath: join(migrationsDir, fileName),
      downPath: join(migrationsDir, `${id}.down.sql`)
    };
  });
}

function defaultMigrationsDir(): string {
  return resolve(process.cwd(), "src/db/migrations");
}
