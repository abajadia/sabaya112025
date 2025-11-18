import { spawn } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { parse as parseEnv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(here, '../.env.mcp');
if (existsSync(envPath)) {
  const parsed = parseEnv(readFileSync(envPath));
  for (const [key, value] of Object.entries(parsed)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const { SUPABASE_URL, SUPABASE_KEY } = process.env;
const schema = process.env.SUPABASE_SCHEMA ?? 'public';

if (!SUPABASE_URL) {
  console.error('Missing SUPABASE_URL in environment');
  process.exit(1);
}

const apiUrl = `${SUPABASE_URL.replace(/\/$/, '')}/rest/v1`;
const args = ['-y', '@supabase/mcp-server-postgrest', '--apiUrl', apiUrl, '--schema', schema];

if (SUPABASE_KEY) {
  args.push('--apiKey', SUPABASE_KEY);
}

args.push(...process.argv.slice(2));

const child = spawn('npx', args, {
  stdio: 'inherit',
  env: process.env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }

  process.exit(code ?? 0);
});

child.on('error', (error) => {
  console.error('[mcp:supabase] Failed to launch MCP server');
  console.error(error);
  process.exit(1);
});
