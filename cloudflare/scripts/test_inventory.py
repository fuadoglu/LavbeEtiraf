"""The route map is a plan. Only identified successful tests are evidence."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from inventory import ROOT, TESTS, execution, http_titles, observed


class InventoryEvidence(unittest.TestCase):
    def test_missing_failed_and_complete_outcomes_are_distinct(self):
        a, b = ('tests/one.test.ts', 'first'), ('tests/two.test.ts', 'second')
        plan = dict(scope='fixture', expected=[a, b], scenario_id='one|two')
        for outcomes, result in [({}, 'NOT RUN'), ({a: 'PASS'}, 'NOT RUN'),
                                 ({b: 'FAIL'}, 'FAIL'), ({a: 'PASS', b: 'PASS'}, 'PASS')]:
            with self.subTest(result=result):
                row = execution('GET-test', plan, outcomes)
                self.assertEqual(row['result'], result)
                self.assertEqual(row['expected'], row['passed'] + row['failed'] + row['not_run'])
                self.assertNotIn('tests/', json.dumps(row))

    def test_only_results_in_the_right_file_count_and_duplicates_fail(self):
        title = next(iter(TESTS.values()))
        with TemporaryDirectory() as directory:
            report = Path(directory) / 'sample.json'
            suite = dict(name=str(ROOT / 'cloudflare/.generated/test.ts'), status='passed',
                         assertionResults=[dict(title=title, status='passed')])
            def events():
                report.write_text(json.dumps(dict(success=True, testResults=[suite])))
                return observed(report)[0]
            self.assertFalse(events())
            suite['name'] = str(ROOT / 'cloudflare/tests/test.ts')
            self.assertEqual(list(events().values()), ['PASS'])
            suite['status'] = 'failed'
            self.assertEqual(list(events().values()), ['FAIL'])
            suite['assertionResults'] *= 2
            with self.assertRaises(ValueError):
                events()

    @patch('inventory.subprocess.check_output')
    def test_order_count_and_method_must_match_the_oracle(self, generate):
        paths = ['/az', '/other']
        generate.return_value = json.dumps(dict(requests=[
            dict(method='GET', path=path) for path in paths]))
        cases = [dict(title='GET ' + path) for path in paths]
        self.assertEqual(list(http_titles(cases)), ['GET /az', 'GET /other'])
        for invalid in [cases[::-1], cases[:1], [cases[0], dict(title='POST /other')]]:
            with self.assertRaises(ValueError):
                http_titles(invalid)


if __name__ == '__main__':
    unittest.main()
