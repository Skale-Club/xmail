"""The transactional settings reach the container from their own checked host file, never the owned base profile."""
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
DEPLOY = (ROOT/'.github/scripts/deploy-xmail.sh').read_text(encoding='utf-8')
CHECK = re.search(r"<<'XMAIL_TRANSACTIONAL_ENV_PY'[^\n]*\n(.*?)\nXMAIL_TRANSACTIONAL_ENV_PY\n", DEPLOY, re.S).group(1)
GOOD = {'XMAIL_TRANSACTIONAL_API_KEY': 'k'*43, 'XMAIL_TRANSACTIONAL_ORG_ID': '00000000-0000-4000-8000-000000000001',
        'XMAIL_TRANSACTIONAL_FROM_EMAIL': 'notices@example.com', 'XMAIL_TRANSACTIONAL_FROM_NAME': 'Two Words'}


class TransactionalEnvTests(unittest.TestCase):
    def check(self, text, mode=0o600):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory)/'settings.env'
            path.write_bytes(text.encode()); path.chmod(mode)
            # The fixture is not owned by root, and Windows has no POSIX mode.
            code = CHECK.replace("'/etc/xmail-transactional.env'", repr(str(path))).replace('s.st_uid==0', 'True')
            if os.name == 'nt': code = code.replace('stat.S_IMODE(s.st_mode)==0o600', 'True')
            self.assertIn(repr(str(path)), code)
            run = subprocess.run([sys.executable, '-I', '-'], input=code.encode(), capture_output=True, timeout=15)
            self.assertNotIn(b'k'*43, run.stdout+run.stderr)
            return run.returncode == 0

    def text(self, **changes):
        values = {**GOOD, **{'XMAIL_TRANSACTIONAL_'+k: v for k, v in changes.items()}}
        return ''.join(f'{k}={v}\n' for k, v in values.items() if v is not None)

    def test_complete_file_is_accepted(self):
        self.assertTrue(self.check(self.text()))
        self.assertTrue(self.check(self.text(DAILY_LIMIT='30', FROM_NAME=None)))

    def test_incomplete_or_unknown_settings_are_refused(self):
        for text in [self.text(API_KEY=None), self.text(API_KEY='short'), self.text(ORG_ID='x'), self.text(FROM_EMAIL='x'),
                     self.text(DAILY_LIMIT='0'), self.text(DAILY_LIMIT=''), self.text()+'DATABASE_URL=x\n', self.text()+self.text(), '']:
            self.assertFalse(self.check(text))

    @unittest.skipIf(os.name == 'nt', 'POSIX modes')
    def test_readable_by_others_is_refused(self):
        self.assertFalse(self.check(self.text(), 0o644))

    def test_one_source_outside_the_owned_profile(self):
        base = re.search(r"^BASE_KEYS = set\('([^']+)'", DEPLOY, re.M).group(1).split()
        self.assertFalse([key for key in base if key.startswith('XMAIL_TRANSACTIONAL_')])
        self.assertNotIn('-e XMAIL_TRANSACTIONAL_', DEPLOY)
        self.assertNotIn('XMAIL_TRANSACTIONAL_', (ROOT/'.github/workflows/build-deploy.yml').read_text(encoding='utf-8'))


if __name__ == '__main__':
    unittest.main()
