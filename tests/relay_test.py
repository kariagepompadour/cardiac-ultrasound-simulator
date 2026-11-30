"""Protocol test for the phone-probe relay (app/relay.py via app/serve.py). Run: python3 -m unittest tests/relay_test.py"""
import json, os, subprocess, sys, time, unittest, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8137


def call(method, path, token=None, body=None, headers=None):
    h = dict(headers or {})
    if token:
        h['X-Simulator-Token'] = token
    data = None
    if body is not None:
        data = json.dumps(body).encode(); h['Content-Type'] = 'application/json'
    req = urllib.request.Request(f'http://127.0.0.1:{PORT}{path}', data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            raw = r.read(); return r.status, (json.loads(raw) if raw[:1] in (b'{', b'[') else raw)
    except urllib.error.HTTPError as e:
        raw = e.read(); return e.code, (json.loads(raw) if raw[:1] == b'{' else raw)


class RelayTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.proc = subprocess.Popen([sys.executable, os.path.join(ROOT, 'app', 'serve.py'), str(PORT)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(50):
            try:
                if call('GET', '/healthz')[0] == 200: return
            except Exception:
                time.sleep(0.1)
        raise RuntimeError('server did not start')

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate(); cls.proc.wait(5)

    def pair(self):
        s, j = call('POST', '/api/web/session'); self.assertEqual(s, 201)
        sid, pc, pair = j['sid'], j['pc_token'], j['pair_token']
        q = f'?sid={sid}'
        s, c = call('POST', '/api/web/join' + q, pair); self.assertEqual(s, 201)
        s, p = call('GET', '/api/web/sensor' + q, pc); self.assertEqual(p['pairing']['code'], c['code'])
        s, _ = call('POST', '/api/web/pairing' + q, pc, {'action': 'approve', 'claim_id': c['claim_id']}); self.assertEqual(s, 200)
        s, a = call('GET', '/api/web/join' + q, c['claim_token']); self.assertEqual(a['status'], 'approved')
        return q, pc, a['probe_token']

    def test_full_flow(self):
        q, pc, probe = self.pair()
        s, r = call('POST', '/api/web/sensor' + q, probe, {'seq': 1, 'yaw': 10.5, 'pitch': -3, 'roll': 2, 'freeze_count': 1, 'exploring': 1}); self.assertEqual(s, 200)
        s, d = call('GET', '/api/web/sensor' + q, pc)
        self.assertEqual((d['yaw'], d['pitch'], d['roll'], d['freeze_count'], d['exploring']), (10.5, -3, 2, 1, 1))
        self.assertNotIn('px', d)
        s, z = call('POST', '/api/web/zero' + q, pc); self.assertEqual(z['zero_seq'], 1)
        s, r = call('POST', '/api/web/sensor' + q, probe, {'seq': 2, 'yaw': 0, 'pitch': 0, 'roll': 0, 'exploring': 0}); self.assertEqual(r['zero_seq'], 1)

    def test_rejections(self):
        q, pc, probe = self.pair()
        good = {'seq': 1, 'yaw': 0, 'pitch': 0, 'roll': 0, 'exploring': 0}
        self.assertEqual(call('POST', '/api/web/sensor' + q, pc, good)[0], 403)                       # PC token cannot post sensor data
        self.assertEqual(call('GET', '/api/web/sensor' + q, probe)[0], 403)                           # phone token cannot read
        self.assertEqual(call('POST', '/api/web/sensor' + q, 'x' * 40, good)[0], 403)
        for bad in ({**good, 'yaw': 1000}, {**good, 'pitch': float('nan')}, {**good, 'seq': -1}, {**good, 'exploring': 2}, {**good, 'freeze_count': 1.5}, {'seq': 1, 'yaw': 0}):
            try:
                s, _ = call('POST', '/api/web/sensor' + q, probe, bad)
            except ValueError:
                continue
            self.assertEqual(s, 400, bad)
        self.assertEqual(call('POST', '/api/web/sensor' + q, probe, good, {'Origin': 'http://evil.example'})[0], 403)   # cross-origin
        self.assertEqual(call('GET', '/api/web/nothing' + q, pc)[0], 404)
        self.assertEqual(call('GET', '/relay.py')[0], 404)                                               # server source is not served
        self.assertEqual(call('GET', '/serve.py')[0], 404)

    def test_second_phone_and_reset(self):
        s, j = call('POST', '/api/web/session'); q = f"?sid={j['sid']}"
        s, c1 = call('POST', '/api/web/join' + q, j['pair_token']); self.assertEqual(s, 201)
        self.assertEqual(call('POST', '/api/web/join' + q, j['pair_token'])[0], 409)                  # another phone while one is waiting
        s, r = call('POST', '/api/web/pairing' + q, j['pc_token'], {'action': 'reject', 'claim_id': c1['claim_id']}); self.assertEqual(r['status'], 'rejected')
        self.assertEqual(call('GET', '/api/web/join' + q, c1['claim_token'])[0], 403)                 # rejected claim is dead

    def test_static_app_still_served(self):
        s, body = call('GET', '/'); self.assertEqual(s, 200); self.assertIn(b'Cardiac Ultrasound Simulator', body)
        self.assertEqual(call('GET', '/js/phoneprobe.js')[0], 200)
        self.assertEqual(call('GET', '/vendor/qrcode.min.js')[0], 200)


if __name__ == '__main__':
    unittest.main()
