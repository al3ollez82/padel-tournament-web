#!/usr/bin/env python3
"""Sets up and runs JVT Padel in Azure (26de). Run it in Azure Cloud Shell, from the app's main folder. Guide: docs/AZURE_MIGRATION.md.

  python3 azure/setup.py start            makes the settings file ~/jvt-azure/settings.env for you to fill in
  python3 azure/setup.py check            looks at your settings and at what your subscription allows. Makes nothing, costs nothing
  python3 azure/setup.py create           makes the private network, the database and the rest. Costs start here. Safe to run again
  python3 azure/setup.py inventory        what the Supabase database holds (reads only)
  python3 azure/setup.py copy             Supabase -> Azure, then compares both. Can be repeated until "live"
  python3 azure/setup.py compare          compares both sides again (reads only)
  python3 azure/setup.py rehearse         starts the server for trying out: no e-mail, WhatsApp or Instagram, no changes to logins or files
  python3 azure/setup.py live             marks the Azure database as the real one and starts the server with every setting
  python3 azure/setup.py deploy           after an app update: builds and starts the new server
  python3 azure/setup.py sql <file.sql>   runs a new SQL file (what the Supabase SQL editor did before)
  python3 azure/setup.py back             Azure -> Supabase, only to go back after "live". Replaces the data in Supabase
  python3 azure/setup.py status           address and health of the server
  python3 azure/setup.py logs             the last lines the server wrote
"""
import datetime
import hashlib
import json
import os
import re
import secrets
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.environ.get('JVT_AZURE_HOME') or os.path.expanduser('~/jvt-azure')
SETTINGS, STATE = os.path.join(HOME, 'settings.env'), os.path.join(HOME, 'state.json')
GROUP, REGION = 'jvt-padel', 'uaenorth'
PG_VERSION, DB_SKU = '17', 'Standard_B1ms'
POSTGREST = 'postgrest/postgrest:v14.1'
APP_API, JOB_API = '2024-03-01', '2024-03-01'
ARM = 'https://management.azure.com'
TOOLS_ONLY = {'ALERT_EMAIL', 'MONTHLY_LIMIT', 'SUPABASE_DB_URL', 'SUPABASE_DB_PASSWORD'}      # never given to the server
SENDS = re.compile(r'^(RESEND_|ULTRAMSG_|META_WA_|WHATSAPP_CRON|SMM_)')                          # left out in a rehearsal
WAIT = float(os.environ.get('JVT_AZURE_WAIT', '10'))


def say(text=''):
    print(text, flush=True)


def stop(text):
    sys.exit('STOP: ' + text)


# ---------------------------------------------------------------- settings
def write_private(path, text):
    with os.fdopen(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
        f.write(text)


def read_settings():
    if not os.path.exists(SETTINGS):
        stop('there is no settings file yet. Run: python3 azure/setup.py start')
    out = {}
    for line in open(SETTINGS, encoding='utf-8'):
        line = line.strip()
        if line and not line.startswith('#') and '=' in line:
            k, v = line.split('=', 1)
            out[k.strip()] = v.strip()
    config = open(os.path.join(ROOT, 'js/config.js'), encoding='utf-8').read()
    for name, key in (('SUPABASE_URL', 'supabaseUrl'), ('SUPABASE_ANON_KEY', 'supabaseAnonKey')):      # public values the website already has
        m = re.search(key + r":\s*'([^']+)'", config)
        out.setdefault(name, m.group(1) if m else '')
    return out


def problems(s):
    out = ['%s is empty.' % k for k in ('ALERT_EMAIL', 'SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_DB_URL', 'SUPABASE_DB_PASSWORD', 'APP_URL', 'SUPABASE_URL', 'SUPABASE_ANON_KEY') if not s.get(k)]
    if s.get('SUPABASE_DB_URL') and not re.match(r'^postgres(ql)?://[^@]+@[^/:]+:5432/\w+', s['SUPABASE_DB_URL']):
        out.append('SUPABASE_DB_URL must be the "Session pooler" address (it ends with :5432/postgres).')
    if s.get('SUPABASE_DB_URL', '').startswith(('postgresql://postgres:', 'postgres://postgres:')):
        out.append('SUPABASE_DB_URL is the "Direct connection". Azure cannot reach that one; copy the "Session pooler" address.')
    if not re.match(r'^\d+$', s.get('MONTHLY_LIMIT', '')):
        out.append('MONTHLY_LIMIT must be a whole number.')
    return out


def supabase_db(s):
    url = re.sub(r'^(postgres(?:ql)?://[^:/@]+):.*@', lambda m: m.group(1) + ':' + urllib.parse.quote(s['SUPABASE_DB_PASSWORD'], safe='') + '@', s['SUPABASE_DB_URL'].split('?')[0])
    return url + '?sslmode=require'


def load_state():
    return json.load(open(STATE)) if os.path.exists(STATE) else {}


def save_state(st):
    write_private(STATE, json.dumps(st, indent=1))


# ---------------------------------------------------------------- az
def az(*args, ok_to_fail=False, show=False):
    r = subprocess.run(['az', *args, '--only-show-errors', *([] if show else ['-o', 'json'])], text=True, stdout=None if show else subprocess.PIPE, stderr=None if show else subprocess.PIPE)
    if r.returncode:
        if ok_to_fail:
            return None
        stop('Azure answered with an error for "az %s":\n%s' % (' '.join(args[:3]), (r.stderr or '(see above)').strip()))
    if show:
        return True
    return json.loads(r.stdout) if r.stdout.strip() else {}


def rest(method, url, body=None, ok_to_fail=False, resource=None):
    args = ['rest', '--method', method, '--url', url if url.startswith('https://') else ARM + url]
    if resource:
        args += ['--resource', resource]
    if body is None:
        return az(*args, ok_to_fail=ok_to_fail)
    fd, path = tempfile.mkstemp(suffix='.json')      # mkstemp files can only be read by you; bodies hold secrets
    try:
        with os.fdopen(fd, 'w') as f:
            json.dump(body, f)
        return az(*args, '--headers', 'Content-Type=application/json', '--body', '@' + path, ok_to_fail=ok_to_fail)
    finally:
        os.unlink(path)


def put_and_wait(what, url, body, minutes=20):
    rest('put', url, body)
    end = time.time() + minutes * 60
    while time.time() < end:
        state = ((rest('get', url).get('properties') or {}).get('provisioningState') or '').lower()
        if state == 'succeeded':
            return
        if state in ('failed', 'canceled'):
            stop('Azure could not finish: %s. Look in the Azure portal under resource group %s > Activity log.' % (what, GROUP))
        time.sleep(WAIT)
    stop('%s took longer than %d minutes. Run the same command again.' % (what, minutes))


class Place:
    """Names and addresses of everything in Azure. The short code makes the public names unique in the world."""

    def __init__(self):
        account = az('account', 'show', ok_to_fail=True) or stop('you are not signed in to Azure. Open Cloud Shell in the Azure portal, or run: az login')
        self.sub, self.sub_name = account['id'], account.get('name', '')
        code = hashlib.sha256(self.sub.encode()).hexdigest()[:6]
        self.group = '/subscriptions/%s/resourceGroups/%s' % (self.sub, GROUP)
        self.db, self.acr, self.zone = 'jvt-padel-db-' + code, 'jvtpadel' + code, 'jvt-padel-%s.private.postgres.database.azure.com' % code
        self.identity = self.group + '/providers/Microsoft.ManagedIdentity/userAssignedIdentities/jvt-padel-pull'
        self.env = self.group + '/providers/Microsoft.App/managedEnvironments/jvt-padel-env'
        self.app = self.group + '/providers/Microsoft.App/containerApps/jvt-padel'
        self.job = self.group + '/providers/Microsoft.App/jobs/jvt-padel-db-tools'
        self.acr_host, self.db_host = self.acr + '.azurecr.io', self.db + '.postgres.database.azure.com'

    def admin_url(self, st):
        return 'postgresql://jvtadmin:%s@%s:5432/postgres?sslmode=require' % (st['admin_password'], self.db_host)


def ready(p, st):
    if not st.get('created'):
        stop('run "python3 azure/setup.py create" first.')


# ---------------------------------------------------------------- start, check, create
def start():
    os.makedirs(HOME, mode=0o700, exist_ok=True)
    if os.path.exists(SETTINGS):
        say('The settings file is already there: ' + SETTINGS)
    else:
        write_private(SETTINGS, open(os.path.join(ROOT, 'azure/server/app.env.example'), encoding='utf-8').read())
        say('Made ' + SETTINGS)
    say('Fill it in with:  code ' + SETTINGS + '   (or: nano ' + SETTINGS + ')\nThen run:  python3 azure/setup.py check')


def check():
    s, bad = read_settings(), 0
    for t in problems(s):
        bad += 1
        say('  NOT OK  ' + t)
    p = Place()
    say('  ok      signed in to the subscription "%s"' % p.sub_name)
    skus = json.dumps(az('postgres', 'flexible-server', 'list-skus', '--location', REGION, ok_to_fail=True) or '').lower()
    if DB_SKU.lower() in skus:
        say('  ok      the small database size (%s) is offered in UAE North' % DB_SKU)
    else:
        bad += 1
        say('  NOT OK  Azure does not offer %s in UAE North to this subscription. Ask for it in the portal (Help + support > quota), or send this line to Claude.' % DB_SKU)
    empty = [k for k in ('RESEND_API_KEY', 'MAIL_FROM', 'ANTHROPIC_API_KEY', 'ULTRAMSG_TOKEN', 'WHATSAPP_CRON_SECRET', 'SMM_TOKEN_KEY', 'SMM_CRON_SECRET', 'SMM_WORKER_SECRET') if not s.get(k)]
    if empty:
        say('  look    empty, fine if you do not use them: ' + ', '.join(empty))
    if bad:
        stop('%d thing(s) to put right first. Nothing was made.' % bad)
    say('All good. Nothing was made yet. Next:  python3 azure/setup.py create')


def recover(p, st):
    """The passwords live in state.json. If that file is gone (a Cloud Shell without storage), they are read back from Azure."""
    if st.get('admin_password'):
        return st
    got = rest('post', p.job + '/listSecrets?api-version=' + JOB_API, ok_to_fail=True) or {}
    old = {x['name']: x.get('value', '') for x in got.get('value', [])}
    if old.get('state'):
        say('Passwords read back from Azure.')
        return json.loads(old['state'])
    return {**st, 'admin_password': 'Aa1' + secrets.token_hex(20), 'rest_password': secrets.token_hex(24), 'jwt_secret': secrets.token_hex(32)}


def network(p):
    say('2/7 Private network...')
    if not az('network', 'vnet', 'show', '-g', GROUP, '-n', 'jvt-padel-net', ok_to_fail=True):
        az('network', 'vnet', 'create', '-g', GROUP, '-n', 'jvt-padel-net', '-l', REGION, '--address-prefixes', '10.40.0.0/16')
    for name, prefix, service in (('database', '10.40.0.0/27', 'Microsoft.DBforPostgreSQL/flexibleServers'), ('server', '10.40.2.0/23', 'Microsoft.App/environments')):
        if not az('network', 'vnet', 'subnet', 'show', '-g', GROUP, '--vnet-name', 'jvt-padel-net', '-n', name, ok_to_fail=True):
            az('network', 'vnet', 'subnet', 'create', '-g', GROUP, '--vnet-name', 'jvt-padel-net', '-n', name, '--address-prefixes', prefix, '--delegations', service)
    if not az('network', 'private-dns', 'zone', 'show', '-g', GROUP, '-n', p.zone, ok_to_fail=True):
        az('network', 'private-dns', 'zone', 'create', '-g', GROUP, '-n', p.zone)
    if not az('network', 'private-dns', 'link', 'vnet', 'show', '-g', GROUP, '-z', p.zone, '-n', 'jvt-padel-net', ok_to_fail=True):
        az('network', 'private-dns', 'link', 'vnet', 'create', '-g', GROUP, '-z', p.zone, '-n', 'jvt-padel-net', '-v', 'jvt-padel-net', '-e', 'false')


def create():
    s = read_settings()
    if problems(s):
        stop('the settings are not complete. Run: python3 azure/setup.py check')
    p, st = Place(), load_state()
    st = recover(p, st)
    save_state(st)
    say('1/7 Getting the subscription ready (a few minutes the first time)...')
    for ns in ('Microsoft.App', 'Microsoft.DBforPostgreSQL', 'Microsoft.ContainerRegistry', 'Microsoft.OperationalInsights', 'Microsoft.Network', 'Microsoft.ManagedIdentity', 'Microsoft.Consumption'):
        az('provider', 'register', '-n', ns, '--wait')
    az('group', 'create', '-n', GROUP, '-l', REGION)
    budget(s, p)
    network(p)

    say('3/7 Database (about 10 minutes)...')
    net = p.group + '/providers/Microsoft.Network/'
    if az('postgres', 'flexible-server', 'show', '-g', GROUP, '-n', p.db, ok_to_fail=True):
        if not st.get('created'):      # an earlier run stopped half way, or the passwords were lost
            az('postgres', 'flexible-server', 'update', '-g', GROUP, '-n', p.db, '--admin-password', st['admin_password'], '--yes')
    else:
        az('postgres', 'flexible-server', 'create', '-g', GROUP, '-n', p.db, '-l', REGION, '--version', PG_VERSION, '--tier', 'Burstable', '--sku-name', DB_SKU,
           '--storage-size', '32', '--backup-retention', '14', '--geo-redundant-backup', 'Disabled', '--admin-user', 'jvtadmin', '--admin-password', st['admin_password'],
           '--subnet', net + 'virtualNetworks/jvt-padel-net/subnets/database', '--private-dns-zone', net + 'privateDnsZones/' + p.zone, '--yes')

    say('4/7 Store for the server\'s programs...')
    if not az('acr', 'show', '-g', GROUP, '-n', p.acr, ok_to_fail=True):
        az('acr', 'create', '-g', GROUP, '-n', p.acr, '-l', REGION, '--sku', 'Basic')
    who = az('identity', 'create', '-g', GROUP, '-n', 'jvt-padel-pull', '-l', REGION)
    scope = p.group + '/providers/Microsoft.ContainerRegistry/registries/' + p.acr
    for i in range(12):      # a new identity needs a moment before Azure knows it everywhere
        if az('role', 'assignment', 'create', '--assignee-object-id', who['principalId'], '--assignee-principal-type', 'ServicePrincipal', '--role', 'AcrPull', '--scope', scope, ok_to_fail=i < 11):
            break
        time.sleep(WAIT)
    if not az('acr', 'repository', 'show', '-n', p.acr, '--image', POSTGREST.split('/')[1], ok_to_fail=True):
        twice(lambda last: az('acr', 'import', '-n', p.acr, '--source', 'docker.io/' + POSTGREST, '--image', POSTGREST.split('/')[1], ok_to_fail=not last))

    say('5/7 Place where the server runs (about 5 minutes)...')
    log = az('monitor', 'log-analytics', 'workspace', 'create', '-g', GROUP, '-n', 'jvt-padel-logs', '-l', REGION, '--retention-time', '30')
    key = az('monitor', 'log-analytics', 'workspace', 'get-shared-keys', '-g', GROUP, '-n', 'jvt-padel-logs')['primarySharedKey']
    st['logs'] = log['customerId']
    if not (rest('get', p.env + '?api-version=' + APP_API, ok_to_fail=True) or {}).get('properties', {}).get('provisioningState') == 'Succeeded':
        put_and_wait('the place where the server runs', p.env + '?api-version=' + APP_API, {'location': REGION, 'properties': {
            'vnetConfiguration': {'infrastructureSubnetId': net + 'virtualNetworks/jvt-padel-net/subnets/server', 'internal': False},
            'appLogsConfiguration': {'destination': 'log-analytics', 'logAnalyticsConfiguration': {'customerId': log['customerId'], 'sharedKey': key}},
            'workloadProfiles': [{'name': 'Consumption', 'workloadProfileType': 'Consumption'}]}}, 40)

    say('6/7 Building the database tools...')
    st['db_image'] = build(p, 'jvt-db', 'azure/tools/Dockerfile', '--build-arg', 'PG=' + PG_VERSION)
    st['created'] = True
    save_state(st)
    say('7/7 Database tools job...')
    put_job(s, p, st, ['inventory'])
    say('\nDone. The website and Supabase were not touched. Next:  python3 azure/setup.py inventory')


def budget(s, p):
    url = p.group + '/providers/Microsoft.Consumption/budgets/jvt-padel?api-version=2023-11-01'
    if rest('get', url, ok_to_fail=True):
        return
    first = datetime.date.today().replace(day=1).isoformat() + 'T00:00:00Z'
    note = lambda pct, kind: {'enabled': True, 'operator': 'GreaterThan', 'threshold': pct, 'thresholdType': kind, 'contactEmails': [s['ALERT_EMAIL']]}
    done = rest('put', url, {'properties': {'category': 'Cost', 'amount': int(s['MONTHLY_LIMIT']), 'timeGrain': 'Monthly', 'timePeriod': {'startDate': first},
                                          'notifications': {'spent80': note(80, 'Actual'), 'forecast100': note(100, 'Forecasted')}}}, ok_to_fail=True)
    say('    Spending alert: %s' % ('an e-mail at 80%% of %s and when the month looks like going over it. It warns, it does not switch anything off.' % s['MONTHLY_LIMIT'] if done
                                  else 'NOT made (some subscriptions do not allow it here). Make it by hand: portal > Cost Management > Budgets.'))


def twice(f, tries=3):
    for i in range(tries):
        r = f(i == tries - 1)
        if r:
            return r
        say('    Azure or the download was busy, trying again...')
        time.sleep(WAIT * 3)


def build(p, name, dockerfile, *extra):
    tag = '%s:%s' % (name, datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d%H%M%S'))
    here = os.getcwd()
    os.chdir(ROOT)
    try:
        if not twice(lambda last: az('acr', 'build', '-r', p.acr, '-t', tag, '-f', dockerfile, *extra, '.', ok_to_fail=True, show=True), 2):
            stop('the build did not work. If the text above says "TasksOperationsNotAllowed", your subscription is a free trial: upgrade it to pay-as-you-go in the portal (Subscriptions > Upgrade), then run this again.')
    finally:
        os.chdir(here)
    return tag


# ---------------------------------------------------------------- database tools (a job inside the private network)
def shared(p):
    return {'location': REGION, 'identity': {'type': 'UserAssigned', 'userAssignedIdentities': {p.identity: {}}}}


def put_job(s, p, st, args):
    values = {'supabase-db-url': supabase_db(s), 'azure-db-url': p.admin_url(st), 'rest-password': st['rest_password'],
              'state': json.dumps({k: v for k, v in st.items() if k != 'last_run'})}      # so "recover" works from a new Cloud Shell
    env = {'SUPABASE_DB_URL': 'supabase-db-url', 'AZURE_DB_URL': 'azure-db-url', 'REST_PASSWORD': 'rest-password'}
    put_and_wait('the database tools', p.job + '?api-version=' + JOB_API, {**shared(p), 'properties': {
        'environmentId': p.env, 'workloadProfileName': 'Consumption',
        'configuration': {'triggerType': 'Manual', 'replicaTimeout': 3600, 'replicaRetryLimit': 0, 'manualTriggerConfig': {'parallelism': 1, 'replicaCompletionCount': 1},
                          'registries': [{'server': p.acr_host, 'identity': p.identity}], 'secrets': [{'name': k, 'value': v} for k, v in values.items()]},
        'template': {'containers': [{'name': 'db', 'image': p.acr_host + '/' + st['db_image'], 'args': args, 'resources': {'cpu': 0.5, 'memory': '1Gi'},
                                     'env': [{'name': k, 'secretRef': v} for k, v in env.items()]}]}}})


def log_lines(st, query):
    r = rest('post', 'https://api.loganalytics.io/v1/workspaces/%s/query' % st['logs'], {'query': query, 'timespan': 'P2D'}, ok_to_fail=True, resource='https://api.loganalytics.io')
    return [row[0] for row in r['tables'][0]['rows']] if r and r.get('tables') else []


def tool(*args):
    """Runs azure/tools/db.sh in Azure, shows what it said, and stops here if it failed."""
    s, p = read_settings(), Place()
    st = recover(p, load_state())
    ready(p, st)
    save_state(st)
    put_job(s, p, st, list(args))
    run = rest('post', p.job + '/start?api-version=' + JOB_API)['name']
    say('Working in Azure: %s ...' % ' '.join(args))
    state = ''
    while state not in ('Succeeded', 'Failed', 'Stopped', 'Degraded'):
        time.sleep(WAIT)
        got = rest('get', '%s/executions/%s?api-version=%s' % (p.job, run, JOB_API), ok_to_fail=True) or {}
        state = (got.get('properties') or {}).get('status') or got.get('status') or ''
    say('Finished (%s). Getting the report; Azure can take a few minutes to hand it over...' % state)
    lines, end = [], time.time() + WAIT * 90
    while time.time() < end:
        lines = log_lines(st, "ContainerAppConsoleLogs_CL | where ContainerGroupName_s startswith '%s' | order by _timestamp_d asc | project Log_s" % run)
        if any(l.startswith('END OF REPORT') for l in lines):
            break
        time.sleep(WAIT)
    say('\n'.join(l for l in lines if not l.startswith('END OF REPORT')) or '(no report came. Portal > jvt-padel-db-tools > Execution history > %s > Logs)' % run)
    if state != 'Succeeded':
        stop('this step did not succeed. Nothing further was done.')


# ---------------------------------------------------------------- the server
def server_values(s, p, st, rehearsal):
    v = {k: x for k, x in s.items() if x and k not in TOOLS_ONLY and not (rehearsal and SENDS.match(k))}
    v.update(DB_REST_URL='http://127.0.0.1:3000', DB_JWT_SECRET=st['jwt_secret'])
    if rehearsal:
        v.update(REHEARSAL='1', WHATSAPP_PROVIDER='mock')
    return v


def app_body(s, p, st, rehearsal):
    values = server_values(s, p, st, rehearsal)
    secret = {k.lower().replace('_', '-'): v for k, v in values.items()}
    secret['rest-db-uri'] = 'postgresql://authenticator:%s@%s:5432/jvt?sslmode=require' % (st['rest_password'], p.db_host)
    plain = {'PGRST_DB_SCHEMAS': 'public', 'PGRST_DB_MAX_ROWS': '1000', 'PGRST_DB_POOL': '10', 'PGRST_SERVER_HOST': '127.0.0.1', 'PGRST_SERVER_PORT': '3000', 'PGRST_OPENAPI_MODE': 'disabled'}
    return {**shared(p), 'properties': {
        'environmentId': p.env, 'workloadProfileName': 'Consumption',
        'configuration': {'activeRevisionsMode': 'Single', 'ingress': {'external': True, 'targetPort': 8000, 'transport': 'auto', 'allowInsecure': False},
                          'registries': [{'server': p.acr_host, 'identity': p.identity}], 'secrets': [{'name': k, 'value': x} for k, x in secret.items()]},
        'template': {'scale': {'minReplicas': 1, 'maxReplicas': 1}, 'containers': [
            {'name': 'server', 'image': p.acr_host + '/' + st['server_image'], 'resources': {'cpu': 0.5, 'memory': '1Gi'},
             'env': [{'name': 'DEPLOYED_AT', 'value': str(int(time.time()))}] + [{'name': k, 'secretRef': k.lower().replace('_', '-')} for k in values],      # DEPLOYED_AT: changed secrets alone would not restart it
             'probes': [{'type': 'Startup', 'tcpSocket': {'port': 8000}, 'periodSeconds': 5, 'failureThreshold': 30},
                        {'type': 'Liveness', 'tcpSocket': {'port': 8000}, 'periodSeconds': 30},
                        {'type': 'Readiness', 'httpGet': {'path': '/health', 'port': 8000}, 'periodSeconds': 15, 'timeoutSeconds': 5}]},
            {'name': 'postgrest', 'image': p.acr_host + '/' + POSTGREST.split('/')[1], 'resources': {'cpu': 0.25, 'memory': '0.5Gi'},      # listens only inside, never on the internet
             'env': [{'name': 'PGRST_DB_URI', 'secretRef': 'rest-db-uri'}, {'name': 'PGRST_JWT_SECRET', 'secretRef': 'db-jwt-secret'}] + [{'name': k, 'value': x} for k, x in plain.items()]}]}}}


def address(p):
    app = rest('get', p.app + '?api-version=' + APP_API, ok_to_fail=True) or {}
    host = (((app.get('properties') or {}).get('configuration') or {}).get('ingress') or {}).get('fqdn')
    return 'https://' + host if host else None


def healthy(url):
    try:
        with urllib.request.urlopen(url + '/health', timeout=15) as r:
            return r.status == 200
    except Exception:
        return False


def deploy(rehearsal=None, new_image=True):
    s, p = read_settings(), Place()
    st = recover(p, load_state())
    ready(p, st)
    if rehearsal is None:
        rehearsal = not st.get('live')
    if new_image or not st.get('server_image'):
        say('Building the server...')
        st['server_image'] = build(p, 'jvt-server', 'azure/server/Dockerfile')
    save_state(st)
    say('Starting the server%s...' % (' for a rehearsal (sends nothing, changes no logins or files)' if rehearsal else ''))
    put_and_wait('the server', p.app + '?api-version=' + APP_API, app_body(s, p, st, rehearsal))
    put_job(s, p, st, ['compare'])      # keeps the names of the running programs with the job, for "recover"
    url, end = address(p), time.time() + WAIT * 30
    while not healthy(url) and time.time() < end:
        time.sleep(WAIT)
    if not healthy(url):
        stop('the server started but does not answer with the database yet. Did \"copy\" say SAME? If so, run "python3 azure/setup.py logs" and send the text to Claude.')
    say('The server answers. Its address (apiUrl):\n    ' + url)


def live():
    st = recover(Place(), load_state())
    if not st.get('server_image'):
        stop('run a rehearsal first: python3 azure/setup.py rehearse')
    say('From now on the Azure database is the real one, and "copy" is refused.\nOnly go on if Supabase is in maintenance. Both sides are compared once more first; if anything differs, nothing changes.')
    confirm('LIVE')
    tool('live')
    st = load_state()
    st['live'] = True
    save_state(st)
    deploy(rehearsal=False, new_image=False)


def confirm(word):
    if input('Type %s to go on: ' % word).strip() != word:
        stop('nothing was changed.')


def sql(path):
    full = os.path.abspath(path)
    if not os.path.isfile(full) or os.path.dirname(full) != os.path.join(ROOT, 'supabase') or not full.endswith('.sql'):
        stop('give a file from the supabase folder, for example: python3 azure/setup.py sql supabase/63_example.sql')
    p, st = Place(), load_state()
    st = recover(p, st)
    ready(p, st)
    st['db_image'] = build(p, 'jvt-db', 'azure/tools/Dockerfile', '--build-arg', 'PG=' + PG_VERSION)      # the file travels with the tools
    save_state(st)
    tool('sql', '/app/supabase/' + os.path.basename(full))


def back():
    say('This REPLACES all app data in Supabase with the data from Azure. The Azure data stays as it is.\nOnly go on if you want to leave Azure and nobody can enter anything right now.')
    confirm('BACK')
    tool('back', 'yes')


def status():
    url = address(Place())
    say('There is no server yet.' if not url else '%s\n%s' % (url, 'answers, database reachable' if healthy(url) else 'does NOT answer'))


def logs():
    st = recover(Place(), load_state())
    ready(None, st)
    lines = log_lines(st, "ContainerAppConsoleLogs_CL | where ContainerAppName_s == 'jvt-padel' | top 100 by _timestamp_d desc | order by _timestamp_d asc | project strcat(ContainerName_s, ': ', Log_s)")
    say('\n'.join(lines) or 'No lines yet (they arrive with a delay of a few minutes).')


def main(args):
    simple = {'start': start, 'check': check, 'create': create, 'rehearse': lambda: deploy(rehearsal=True), 'deploy': deploy, 'live': live, 'back': back, 'status': status, 'logs': logs,
              'inventory': lambda: tool('inventory'), 'copy': lambda: tool('copy'), 'compare': lambda: tool('compare')}
    if len(args) == 1 and args[0] in simple:
        return simple[args[0]]()
    if len(args) == 2 and args[0] == 'sql':
        return sql(args[1])
    say(__doc__)
    sys.exit(1)


if __name__ == '__main__':
    main(sys.argv[1:])
