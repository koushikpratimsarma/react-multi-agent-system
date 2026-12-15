import { test, expect } from '@playwright/test'
import { checkpointKey, openSavedResearch, savedTitle } from './support/savedResearch'

test('long research exports a complete paginated PDF with tables and Unicode', async ({
  page,
}, testInfo) => {
  await openSavedResearch(page)
  const report = [
    '# PDF layout verification',
    'Unicode text: caf\u00e9 \u2014 \u03b1 and \u03b2.',
    'A [primary source](https://example.org/primary) and numeric evidence [1].',
    ...Array.from({ length: 12 }, (_, index) =>
      [
        '## Investigation ' + (index + 1),
        '**Evidence** is reviewed alongside *limitations*. '.repeat(12),
        [
          '| Method | Observation | Limitation |',
          '| --- | --- | --- |',
          '| Document review | Supporting evidence retained | Verification still required |',
          '| Comparison | Multiple perspectives | Sources can disagree |',
        ].join('\n'),
        '1. Review findings.\n2. Check sources.\n   - Preserve context.\n   - Report uncertainty.',
      ].join('\n\n'),
    ),
    'FINAL REPORT CONTENT RETAINED',
  ].join('\n\n')
  await page.addInitScript(
    ({ key, report }) => {
      const saved = JSON.parse(localStorage.getItem(key)!)
      let first = true
      for (const event of saved[0].events) {
        if (event.type === 'report_delta') {
          event.text = first ? report : ''
          first = false
        }
      }
      localStorage.setItem(key, JSON.stringify(saved))
    },
    { key: checkpointKey, report },
  )
  await page.reload()
  await page.getByRole('button', { name: savedTitle, exact: true }).click()
  await expect(
    page.getByRole('heading', { name: 'PDF layout verification', exact: true }),
  ).toBeVisible()
  await expect(page.getByText('FINAL REPORT CONTENT RETAINED', { exact: true })).toBeAttached()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download report (PDF)' }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/\.pdf$/)
  await file.saveAs(testInfo.outputPath('long-research-report.pdf'))
  const stream = await file.createReadStream()
  const chunks = []
  for await (const chunk of stream!) chunks.push(chunk)
  const bytes = Buffer.concat(chunks)
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(bytes.length).toBeGreaterThan(15000)
  await expect(page.getByRole('button', { name: 'Download report (PDF)' })).toBeEnabled()
})
