"""Run the workflow's inline Python with fake connections and credentials."""
import contextlib
import http.client
import io
import json
import os
from pathlib import Path
import textwrap
import unittest
from unittest.mock import patch

SOURCE = (Path(__file__).resolve().parents[1] / '.github/workflows/meta-check.yml').read_text()
SCRIPT = textwrap.dedent(SOURCE.split("<<'PY'\n", 1)[1].split('\n          PY', 1)[0])
ACCOUNT = {'username': 'kkoma.fit', 'id': '12345'}
IG = {'data': [ACCOUNT]}
GRANT = {'permission': 'instagram_content_publish', 'status': 'granted'}
THREADS = {'data': {'is_valid': True, 'scopes': ['threads_basic', 'threads_content_publish']}}
ENV = {'INSTAGRAM_ACCESS_TOKEN': 'fake-i', 'THREADS_ACCESS_TOKEN': 'fake-t'}


class WorkflowTest(unittest.TestCase):
    def simulate(self, replies, expected, enabled=True, env=ENV):
        responses = []
        for status, body in replies:
            response = io.BytesIO(body if isinstance(body, bytes) else json.dumps(body).encode())
            response.status = status
            responses.append(response)
        output = io.StringIO()
        with patch.dict(os.environ, dict(env, INSPECT_PERMISSIONS=str(enabled).lower()), clear=True), \
                patch.object(http.client, 'HTTPSConnection') as connect, \
                contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            connection = connect.return_value
            connection.getresponse.side_effect = responses
            with self.assertRaises(SystemExit) as result:
                exec(SCRIPT, {})
        self.assertEqual(result.exception.code, expected)
        self.assertEqual(connection.request.call_count, len(replies))
        for host, request in zip(connect.call_args_list, connection.request.call_args_list):
            domain = host.args[0]
            self.assertIn(domain, ('graph.facebook.com', 'graph.threads.net', 'graph.threads.com'))
            key = 'fake-i' if domain == 'graph.facebook.com' else 'fake-t'
            self.assertEqual(request.args[0], 'GET')
            self.assertEqual(request.kwargs['headers'], {'Authorization': 'Bearer ' + key})
            if domain == 'graph.threads.com':
                self.assertTrue(enabled)
                self.assertEqual(request.args[1], '/v1.0/debug_token?input_token=fake-t')
            else:
                self.assertNotIn(key, request.args[1])
        for private in ('fake-', '12345', 'private', 'https:', 'kkoma.fit'):
            self.assertNotIn(private, output.getvalue())
        return output.getvalue()

    def test_default_account_only(self):
        self.simulate([(200, IG), (200, ACCOUNT)], 0, enabled=False)

    def test_both_granted(self):
        log = self.simulate([(200, IG), (200, {'data': [GRANT]}),
                             (200, ACCOUNT), (200, THREADS)], 0)
        self.assertEqual(log.count('scope: granted'), 2)

    def test_unknown_permission_still_checks_threads(self):
        for body in [b'{', {}, THREADS, {'data': []}, {'data': [GRANT, GRANT]},
                     {'data': [GRANT, None]}, {'data': [dict(GRANT, status='declined')]},
                     {'data': [dict(GRANT, status='expired')]},
                     {'data': [GRANT], 'paging': {'next': 'https://private'}}]:
            with self.subTest(case=body):
                log = self.simulate([(200, IG), (200, body), (200, ACCOUNT), (200, THREADS)], 1)
                self.assertIn('THREADS publishing scope: granted', log)
                self.assertIn('INSTAGRAM publishing scope: unverified', log)

    def test_error_redaction(self):
        error = {'error': {'code': 190, 'error_subcode': 'private', 'message': 'private'}}
        log = self.simulate([(200, IG), (200, {'data': [GRANT]}),
                             (200, ACCOUNT), (400, error)], 1)
        self.assertIn('THREADS publishing scope: unverified HTTP 400 error.code=190', log)
        self.assertNotIn('error_subcode', log)

    def test_wrong_account_skips_scope(self):
        self.simulate([(200, IG), (200, {'data': [GRANT]}), (200, {'username': 'other'})], 1)

    def test_missing_token(self):
        self.simulate([(200, ACCOUNT), (200, THREADS)], 1, env={'THREADS_ACCESS_TOKEN': 'fake-t'})

    def test_threads_invalid_or_missing_grant(self):
        for data in [None, [], {}, {'is_valid': True, 'scopes': ['threads_basic']},
                     {'is_valid': True, 'scopes': 'threads_content_publish'},
                     {'is_valid': True, 'scopes': [None, 'threads_content_publish']},
                     dict(THREADS['data'], is_valid=False), dict(THREADS['data'], is_valid=1)]:
            with self.subTest(data=data):
                log = self.simulate([(200, IG), (200, {'data': [GRANT]}),
                                     (200, ACCOUNT), (200, {'data': data})], 1)
                self.assertIn('THREADS publishing scope: unverified', log)
