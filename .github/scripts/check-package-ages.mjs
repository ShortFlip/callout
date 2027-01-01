// Says whether every npm package an update would bring in has been public long
// enough. Run by merge-safe-updates.sh before it merges anything.
//
//   node .github/scripts/check-package-ages.mjs <current lockfile> <update's lockfile>
//
// Exit 0: every new package is old enough, or there are none.
// Exit 10: one is too new; the same update passes once it has aged.
// Anything else, a crash included: an age could not be worked out. Never a pass.
//
// Why: a hijacked package is usually caught and pulled within days. Dependabot's
// own wait covers neither security updates nor the packages that come in with a
// package (decision 0008).
//
// Env: MIN_AGE_DAYS (7). NOW (an ISO date) stands in for the clock in tests.

import { readFileSync } from 'node:fs';

const MIN_AGE_DAYS = Number(process.env.MIN_AGE_DAYS ?? 7);
const NOW = process.env.NOW ? Date.parse(process.env.NOW) : Date.now();
const REGISTRY = 'https://registry.npmjs.org/';
const DAY_MS = 86_400_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Every installed package in a lockfile, keyed so that a changed file or hash counts as a new package. */
function packagesIn(file) {
  const { packages } = JSON.parse(readFileSync(file, 'utf8'));
  if (!packages) throw new Error(`${file} has no packages list`);
  const found = new Map();
  for (const [where, entry] of Object.entries(packages)) {
    if (where === '') continue; // the app itself
    // Ships inside its parent's file, so the parent's hash and age cover it.
    if (entry.inBundle) continue;
    // `name` is there only when the folder is an alias (npm:other-package).
    const name = entry.name ?? where.split('node_modules/').pop();
    const { version, resolved, integrity } = entry;
    found.set(JSON.stringify([name, version, resolved, integrity]), { name, version, resolved, integrity });
  }
  return found;
}

/** Publish times by version. The registry is asked once per package, three tries. */
const asked = new Map();
function publishTimes(name) {
  if (!asked.has(name)) asked.set(name, fetchTimes(name));
  return asked.get(name);
}
async function fetchTimes(name) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(REGISTRY + name.replace('/', '%2f'), { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).time ?? {};
    } catch (err) {
      if (attempt === 3) throw err;
      await sleep(attempt * 2000);
    }
  }
}

/** Null when the package is old enough, else why not. */
async function problemWith({ name, version, resolved, integrity }) {
  const label = `${name}@${version}`;
  // The age asked about must be the age of the file npm will really download,
  // and the hash is what stops that file from being swapped afterwards.
  const file = `${REGISTRY}${name}/-/${name.split('/').pop()}-${version}.tgz`;
  if (resolved !== file || !integrity) return { unknown: `${label} does not come from the npm registry` };
  let times;
  try {
    times = await publishTimes(name);
  } catch (err) {
    return { unknown: `${label}: the npm registry did not answer (${err.message})` };
  }
  const age = (NOW - Date.parse(times[version])) / DAY_MS;
  if (Number.isNaN(age)) return { unknown: `${label} has no publish date` };
  return age >= MIN_AGE_DAYS ? null : { tooNew: `${label} is ${age.toFixed(1)} days old` };
}

const [currentFile, updateFile] = process.argv.slice(2);
const current = packagesIn(currentFile);
const fresh = [...packagesIn(updateFile)].filter(([key]) => !current.has(key)).map(([, pkg]) => pkg);

// A few at a time: some packages' histories are tens of megabytes.
const problems = [];
const queue = [...fresh];
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let pkg = queue.shift(); pkg; pkg = queue.shift()) {
    const problem = await problemWith(pkg);
    if (problem) problems.push(problem);
  }
}));

const unknown = problems.flatMap((p) => p.unknown ?? []);
const tooNew = problems.flatMap((p) => p.tooNew ?? []);
for (const line of [...unknown, ...tooNew]) console.log(`  ${line}`);
console.log(`${fresh.length} new package(s): ${tooNew.length} under ${MIN_AGE_DAYS} days old, ${unknown.length} unknown.`);
process.exitCode = unknown.length ? 2 : tooNew.length ? 10 : 0;
