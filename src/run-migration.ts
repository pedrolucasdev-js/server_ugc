import fs from 'node:fs';
import path from 'node:path';
import { prisma } from './lib/prisma.js';

async function runMigration() {
  const migrationsDir = path.resolve(process.cwd(), 'prisma/migrations');
  const folders = fs
    .readdirSync(migrationsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const folder of folders) {
    const sqlPath = path.join(migrationsDir, folder, 'migration.sql');
    if (fs.existsSync(sqlPath)) {
      console.log(`\n⏳ Aplicando migration: ${folder}...`);
      const sql = fs.readFileSync(sqlPath, 'utf-8');
      try {
        await prisma.$executeRawUnsafe(sql);
        console.log(`✅ Migration ${folder} aplicada com sucesso!`);
      } catch (err) {
        console.error(
          `❌ Erro na migration ${folder}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  await prisma.$disconnect();
}

runMigration();
