import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
// Runs the shared world (race channels, betting, social) inside the dev/prod server at ws://host:port/world.
// The world is TypeScript (src/server/world.ts, sharing the race simulation with the client), so it is bundled with esbuild at startup.
import { build } from 'esbuild';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachWs } from './relay.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

export async function attachWorld(server, path = '/world') {
  const out = await build({
    entryPoints: [join(root, 'src/server/index.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    write: false,
    logLevel: 'silent',
  });
  const mod = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const file = process.env.WORLD_DATA ?? join(root, 'world-data.json');
  let send = () => {};
  const world = new mod.World((id, msg) => send(id, msg), { auth: passwordHasher(), storage: { load: () => (existsSync(file) ? readFileSync(file, 'utf8') : null), save: (t) => writeFileSync(file, t) } });
  const ws = attachWs(server, path, {
    onOpen: (id) => world.connect(id),
    onMessage: (id, msg) => world.message(id, msg),
    onClose: (id) => world.disconnect(id),
  });
  send = ws.send;
  let last = Date.now();
  const timer = setInterval(() => {
    const now = Date.now();
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    try {
      world.tick(dt);
    } catch (e) {
      console.error('world tick failed:', e);
    }
  }, 33);
  timer.unref?.();
  return { world, close: () => (clearInterval(timer), ws.close(), world.save?.()) };
}

/** Salted scrypt password hashes ("salt:hash", both hex). */
function passwordHasher() {
  return {
    hash(password) {
      const salt = randomBytes(16);
      return `${salt.toString('hex')}:${scryptSync(password, salt, 32).toString('hex')}`;
    },
    verify(password, stored) {
      const [s, h] = String(stored).split(':');
      if (!s || !h) return false;
      const a = scryptSync(password, Buffer.from(s, 'hex'), 32);
      const b = Buffer.from(h, 'hex');
      return a.length === b.length && timingSafeEqual(a, b);
    },
  };
}
