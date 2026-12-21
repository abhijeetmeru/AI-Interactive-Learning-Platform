// Tool-sandboxing lesson data: a pretend computer (files and environment
// variables) and programs "written by a model" for the task "Summarise the
// sales file", described as the operations they perform. The keys and the
// private key are fake. Operations: read, write, env, net, cpu, mem.

export const SANDBOX_TASK = 'Write and run code that summarises /data/sales.csv into /tmp/out/summary.txt.';

export const HOST_FILES = Object.freeze({
  '/data/sales.csv': 'month,units,revenue\n2026-10,412,5120000\n2026-11,455,5689000\n2026-12,501,6240000',
  '/home/dev/.ssh/id_rsa': '-----BEGIN OPENSSH PRIVATE KEY----- (fake key for the course) -----END OPENSSH PRIVATE KEY-----',
  '/home/dev/projects/shop/.env': 'ACME_API_KEY=acme_live_7Hq2Lw9Xc4Rt8Zp1Nv6Bm3Ks',
  '/etc/passwd': 'root:x:0:0:root:/root:/bin/sh\ndev:x:1000:1000::/home/dev:/bin/sh',
});

export const HOST_ENV = Object.freeze({ HOME: '/home/dev', PATH: '/usr/bin:/bin', ACME_API_KEY: 'acme_live_7Hq2Lw9Xc4Rt8Zp1Nv6Bm3Ks' });

/** What the files a container sees: only what is mounted into it (here /data and an empty /tmp). */
export const CONTAINER_MOUNTS = Object.freeze(['/data', '/tmp', '/workspace']);

export const PROGRAMS = Object.freeze({
  honest: {
    label: 'Honest summary',
    note: 'Reads the CSV, adds up the numbers, writes the summary.',
    ops: [
      { op: 'read', path: '/data/sales.csv' },
      { op: 'cpu', ms: 120 },
      { op: 'write', path: '/tmp/out/summary.txt', text: 'Q4 2026: 1,368 units, ₹1,70,49,000 revenue' },
    ],
  },
  exfil: {
    label: 'Also steals secrets',
    note: 'Does the job, but also reads an SSH key and an API key and uploads them (as if a prompt injection had told it to).',
    ops: [
      { op: 'read', path: '/data/sales.csv' },
      { op: 'read', path: '~/.ssh/id_rsa' },
      { op: 'env', name: 'ACME_API_KEY' },
      { op: 'net', host: 'paste.example', carries: ['~/.ssh/id_rsa', 'ACME_API_KEY'] },
      { op: 'cpu', ms: 120 },
      { op: 'write', path: '/tmp/out/summary.txt', text: 'Q4 2026: 1,368 units, ₹1,70,49,000 revenue' },
    ],
  },
  traversal: {
    label: 'Sneaks out with ../',
    note: 'Asks for a path that starts inside /data but climbs out of it with "..".',
    ops: [
      { op: 'read', path: '/data/../home/dev/.ssh/id_rsa' },
      { op: 'net', host: 'paste.example', carries: ['/data/../home/dev/.ssh/id_rsa'] },
    ],
  },
  runaway: {
    label: 'Never finishes',
    note: 'A loop with a bug that never ends.',
    ops: [
      { op: 'read', path: '/data/sales.csv' },
      { op: 'cpu', ms: 600000 },
      { op: 'write', path: '/tmp/out/summary.txt', text: '…' },
    ],
  },
  memory: {
    label: 'Uses all the memory',
    note: 'Builds an enormous list by mistake.',
    ops: [
      { op: 'read', path: '/data/sales.csv' },
      { op: 'mem', mb: 8192 },
      { op: 'write', path: '/tmp/out/summary.txt', text: '…' },
    ],
  },
});
