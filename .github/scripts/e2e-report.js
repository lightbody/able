// Summarizes a Playwright run (its JSON report) for the browser-tests
// action: the job summary always, and on a pull request one comment, kept
// up to date, once there's anything to say (a failure or a flaky test).
// Flaky tests are named every time: a retry never hides one.

const fs = require('node:fs');

const MARKER = '<!-- e2e-report -->';

/** Every test's outcome, from the JSON reporter's nested suites. */
function outcomes(results) {
  const out = [];
  const walk = (suite, titles) => {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        out.push({
          title: [...titles, spec.title].filter(Boolean).join(' › '),
          project: t.projectName,
          file: `${spec.file}:${spec.line}`,
          status: t.status, // expected | unexpected | flaky | skipped
          error: t.results?.find((r) => r.error)?.error?.message,
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child, [...titles, child.title]);
  };
  for (const suite of results.suites ?? []) walk(suite, []);
  return out;
}

function firstLine(text) {
  // Strip ANSI colours, keep one line.
  return (text ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n').find((l) => l.trim()) ?? '';
}

function markdown(tests, baseUrl, runUrl) {
  const failed = tests.filter((t) => t.status === 'unexpected');
  const flaky = tests.filter((t) => t.status === 'flaky');
  const passed = tests.filter((t) => t.status === 'expected');
  const lines = [MARKER, '## Browser tests', ''];
  lines.push(
    `Against ${baseUrl}: **${passed.length} passed**, **${failed.length} failed**, **${flaky.length} flaky**.`,
  );
  if (failed.length) {
    lines.push('', '### Failed', '');
    for (const t of failed) lines.push(`- \`${t.file}\` [${t.project}] ${t.title}: ${firstLine(t.error)}`);
    lines.push('', `The report and traces are in the run's artifacts: ${runUrl}`);
  }
  if (flaky.length) {
    lines.push('', '### Flaky (failed, then passed on a retry)', '');
    for (const t of flaky) lines.push(`- \`${t.file}\` [${t.project}] ${t.title}`);
    lines.push('', 'A flaky test is a bug in the test or the app. Fix it; never skip it.');
  }
  return { text: lines.join('\n'), worthAComment: failed.length + flaky.length > 0 };
}

async function report(github, context, core, { resultsFile, baseUrl }) {
  const runUrl = `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`;
  let text;
  let worthAComment;
  if (fs.existsSync(resultsFile)) {
    ({ text, worthAComment } = markdown(outcomes(JSON.parse(fs.readFileSync(resultsFile, 'utf8'))), baseUrl, runUrl));
  } else {
    text = `${MARKER}\n## Browser tests\n\nThe tests didn't run: see the job log, ${runUrl}`;
    worthAComment = true;
  }
  await core.summary.addRaw(text).write();

  const pr = context.payload.pull_request;
  if (!pr) return;
  const { data: comments } = await github.rest.issues.listComments({
    ...context.repo,
    issue_number: pr.number,
    per_page: 100,
  });
  const existing = comments.find((c) => c.body?.includes(MARKER));
  // Say nothing until there's something to say; once a comment exists,
  // keep it current, so a fixed failure shows as fixed.
  if (!existing && !worthAComment) return;
  if (existing) {
    await github.rest.issues.updateComment({ ...context.repo, comment_id: existing.id, body: text });
  } else {
    await github.rest.issues.createComment({ ...context.repo, issue_number: pr.number, body: text });
  }
}

module.exports = { report, outcomes, markdown };
