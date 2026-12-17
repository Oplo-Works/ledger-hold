let raw = '';
for await (const chunk of process.stdin) raw += chunk;
const j = JSON.parse(raw);

if (j.command === 'inspect') {
  console.log(`batch:         ${j.batchId} (${j.resumed ? 'resumed' : 'new'})`);
  console.log(`source sha256: ${j.sourceHash.slice(0, 16)}...`);
  console.log(
    `counts:        CONFIRMED ${j.counts.CONFIRMED} | HOLD ${j.counts.HOLD} | REJECTED ${j.counts.REJECTED}`
  );
  console.log(`flagged:       $${j.flaggedAmount.toLocaleString('en-US')}`);
  console.log('HOLD rows:');
  for (const r of j.holdRows) {
    console.log(`  row ${String(r.index).padStart(2)} (seq ${String(r.seq).padStart(2)}): ${r.reason}`);
  }
  console.log('REJECTED rows:');
  for (const r of j.rejectedRows) {
    console.log(`  row ${String(r.index).padStart(2)} (seq ${String(r.seq).padStart(2)}): ${r.reason}`);
  }
  console.log(`note: ${j.note}`);
} else if (j.command === 'ask') {
  console.log(
    `batch: ${j.batchId} (${j.resumed ? 'resumed' : 'new'}) | questions: ${j.questions.length} | regenerated: ${j.regenerated}`
  );
  for (const q of j.questions) {
    console.log(`  row ${q.index} [${q.source}] ${q.question}`);
    console.log(`    reason: ${q.reason}`);
  }
  console.log(`note: ${j.note}`);
} else if (j.command === 'propose') {
  console.log(`batch: ${j.batchId} | proposal reused: ${j.proposalReused}`);
  console.log(`proposal: ${j.proposalPath} (sha256 ${j.proposalHash.slice(0, 16)}...)`);
  console.log(`report:   ${j.reportPath}`);
  console.log(
    `proposed CONFIRMED: ${j.proposedConfirmed} | counts: CONFIRMED ${j.counts.CONFIRMED} | HOLD ${j.counts.HOLD} | REJECTED ${j.counts.REJECTED}`
  );
  console.log(`note: ${j.note}`);
} else {
  console.log(JSON.stringify(j, null, 2));
}
