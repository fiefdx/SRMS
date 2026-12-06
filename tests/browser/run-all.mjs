#!/usr/bin/env node
/*
 * Runs the browser check suites one after another and prints a single tally.
 * They run sequentially on purpose: each suite books tables and places orders in the
 * live demo database, and two of them fighting over the last free table is a failure
 * that says nothing about the application.
 */
import { spawn } from 'node:child_process';

const SUITES = ['e2e.mjs', 'guest.mjs', 'reservations.mjs', 'admin.mjs', 'ai.mjs', 'venue.mjs'];

const run = (file) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [file], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; process.stdout.write(d); });
    child.stderr.on('data', (d) => { out += d; });
    child.on('close', (code) => {
      const m = out.match(/(\d+)\/(\d+) checks passed/);
      resolve({ file, code, passed: m ? Number(m[1]) : 0, total: m ? Number(m[2]) : 0 });
    });
  });

const results = [];
for (const file of SUITES) {
  console.log(`\n===== ${file} =====`);
  results.push(await run(file));
}

console.log('\n========== browser checks ==========');
let passed = 0;
let total = 0;
for (const r of results) {
  passed += r.passed;
  total += r.total;
  console.log(`${r.passed === r.total && r.code === 0 ? 'PASS' : 'FAIL'}  ${r.file.padEnd(22)} ${r.passed}/${r.total}`);
}
console.log(`\n${passed}/${total} browser checks passed across ${results.length} suites`);
process.exit(passed === total ? 0 : 1);
