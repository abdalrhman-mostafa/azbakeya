// Turns the harness's own results file into the sentence a morning needs: which journey broke, and
// the first thing recorded against it. Written for a run that failed at three in the morning with
// nobody watching, so it prints to stdout for the log and to the step summary for the run page.
import fs from 'node:fs';

const files = fs.readdirSync('verify').filter((f) => /^results-.*\.json$/.test(f));
if (files.length === 0) {
  console.log('No results file was written, so the harness did not get as far as a journey.');
  process.exit(0);
}

const lines = [];
for (const file of files.sort()) {
  const run = file.replace(/^results-|\.json$/g, '');
  const results = JSON.parse(fs.readFileSync(`verify/${file}`, 'utf8'));
  const bad = results.filter(
    (r) => !r.ok || r.issues.length || r.console.length || r.pageerrors.length || r.failed.length || r.http.length,
  );
  lines.push(`### ${run}: ${results.length} journeys, ${bad.length} with something recorded`);
  for (const r of bad) {
    const first =
      r.notes.find((n) => n.startsWith('FAILED')) ??
      r.issues[0] ??
      r.pageerrors[0] ??
      r.failed[0] ??
      r.http[0] ??
      r.console[0] ??
      'something was recorded with no detail';
    lines.push(`- **${r.flow}** — ${String(first).split('\n')[0].slice(0, 300)}`);
  }
}

const report = lines.join('\n');
console.log(report);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, report + '\n');
