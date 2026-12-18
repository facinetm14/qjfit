#!/usr/bin/env bash
set -euo pipefail
BASE_REV=659ced6a6df16801e0a90f405c0b05d7f058b5f9
REV=$(git rev-parse HEAD); export REV
D=$(mktemp -d "${RUNNER_TEMP:-/tmp}/qjfit-staging.XXXXXX")
trap 'rm -rf -- "$D"' EXIT
mkdir -p "$D/repo"
git archive "$BASE_REV" | tar -xf - -C "$D/repo"
git show "$REV:docker-compose.prod.yml" > "$D/repo/docker-compose.prod.yml"
git show "$REV:apps/back/Dockerfile" > "$D/repo/apps/back/Dockerfile"
cat > "$D/prep.sh" <<'PREP_REHEARSAL'
set -eu
D="$1"; cd "$D/repo"; test -r docker-compose.prod.yml
DB_PASSWORD=$(openssl rand -hex 18); SCORER_TOKEN=$(openssl rand -hex 18)
cat > .env <<ENVFILE
POSTGRES_DB=stage
POSTGRES_USER=stage
POSTGRES_PASSWORD=$DB_PASSWORD
DATABASE_URL=postgresql://stage:$DB_PASSWORD@db:5432/stage?schema=public
REDIS_URL=redis://redis:6379
PORT=3000
CORS_ORIGIN=http://qjfit.facinetkouyate.dev
NODE_ENV=production
OPENROUTER_API_KEY=$SCORER_TOKEN
OPENROUTER_BASE_URL=http://127.0.0.1:9
SCORING_CAPACITY_MODE=self-hosted
FRANCE_TRAVAIL_BASE_URL=http://127.0.0.1:9
FRANCE_TRAVAIL_AUTH_URL=http://127.0.0.1:9
ENVFILE
cat > "$D/stage.yml" <<'YAML'
services:
  db:
    user: postgres
    ports: !reset []
  redis:
    user: redis
    ports: !reset []
  migrate:
    image: qjfit-recette-migrate:${GITHUB_SHA}
    user: node
    command: [node, /app/node_modules/prisma/build/index.js, migrate, deploy, --schema, /app/apps/back/prisma/schema.prisma]
  back:
    image: qjfit-recette-back:${GITHUB_SHA}
  front:
    image: qjfit-recette-front:${GITHUB_SHA}
  traefik:
    image: traefik:v3.3.6
    user: 65532:65532
    command:
      - --entrypoints.web.address=:8088
      - --providers.file.filename=/etc/qjfit/router.yml
    volumes:
      - type: bind
        source: ${STAGE_ROUTER}
        target: /etc/qjfit/router.yml
        read_only: true
    networks: [proxy-network]
networks:
  qjfit-network: {internal: true}
  proxy-network:
    external: false
    internal: true
YAML
cat > "$D/router.yml" <<'YAML'
http:
  routers:
    ui:
      rule: 'Host(`qjfit.facinetkouyate.dev`)'
      service: front
    api:
      rule: 'Host(`qjfit.facinetkouyate.dev`) && PathPrefix(`/api`)'
      service: back
  services:
    front:
      loadBalancer:
        servers:
          - url: http://front:8080
    back:
      loadBalancer:
        servers:
          - url: http://back:3000
YAML
chmod 644 "$D/router.yml"
export GITHUB_SHA=$REV STAGE_ROUTER="$D/router.yml"
P="qjfitstage$(basename "$D" | tr -cd 'a-zA-Z0-9' | tr '[:upper:]' '[:lower:]')"
C=(docker compose --env-file .env -p "$P" -f docker-compose.prod.yml -f "$D/stage.yml")
"${C[@]}" config --format json > "$D/rendered.json"
python3 - "$D/rendered.json" "$P" <<'PY'
import json,sys
r=json.load(open(sys.argv[1])); p=sys.argv[2]; services=r['services']; assert set(services)=={'db','migrate','redis','back','front','traefik'}
assert all(not x.get('ports') and not x.get('network_mode') and not x.get('container_name') for x in services.values())
assert all(x.get('internal') and not x.get('external') and x['name'].startswith(p+'_') for x in r['networks'].values())
assert all(not x.get('external') and x['name'].startswith(p+'_') for x in r['volumes'].values())
assert services['migrate']['depends_on']['db']['condition']=='service_healthy'
assert 'pg_isready -h 127.0.0.1' in services['db']['healthcheck']['test'][1]
assert services['back']['depends_on']['migrate']['condition']=='service_completed_successfully'
assert all(x.get('source')!='/var/run/docker.sock' for s in services.values() for x in s.get('volumes',[]))
print('STAGE_SAFE_CONFIG_OK project='+p)
PY

PREP_REHEARSAL
cat > "$D/run.sh" <<'RUN_REHEARSAL'
set -eu
D="$1"; cd "$D/repo"; export GITHUB_SHA=$REV STAGE_ROUTER="$D/router.yml"
P="qjfitstage$(basename "$D" | tr -cd 'a-zA-Z0-9' | tr '[:upper:]' '[:lower:]')"
C=(docker compose --env-file .env -p "$P" -f docker-compose.prod.yml -f "$D/stage.yml")
docker image inspect "qjfit-recette-migrate:$GITHUB_SHA" "qjfit-recette-back:$GITHUB_SHA" "qjfit-recette-front:$GITHUB_SHA" postgres:16.3-alpine redis:7.2-alpine traefik:v3.3.6 >/dev/null
trap 'rc=$?; set +e; echo "STAGE_EXIT=$rc"; "${C[@]}" ps -a; if [ "$rc" -ne 0 ]; then "${C[@]}" logs --tail=16 db migrate back traefik | sed -E "s#postgresql://[^ ]+#postgresql://[fixture]#g"; fi; "${C[@]}" down --volumes --timeout 8; exit "$rc"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
timeout 120 "${C[@]}" up -d --no-build --pull never back front traefik
m=$("${C[@]}" ps -aq migrate); b=$("${C[@]}" ps -q back)
read -r mex mfin <<< "$(docker inspect -f '{{.State.ExitCode}} {{.State.FinishedAt}}' "$m")"
bstart=$(docker inspect -f '{{.State.StartedAt}}' "$b")
test "$mex" = 0; [[ "$mfin" < "$bstart" ]]
printf 'STAGE_MIGRATE_ORDER_OK migrate_end=%s api_start=%s
' "$mfin" "$bstart"
"${C[@]}" exec -T back node - <<'NODE'
const A=require('node:assert/strict'), net=require('node:net'), http=require('node:http');
const delay=(ms)=>new Promise(resolve=>setTimeout(resolve,ms));
async function retry(check, attempts=20){
 let last;for(let i=0;i<attempts;i++){try{return await check();}catch(e){last=e;if(i+1<attempts)await delay(400);}}
 throw last;
}
function viaTraefik(label, path, { method='GET', headers={}, payload }={}){
 return new Promise((resolve,reject)=>{
  const req=http.request({hostname:'traefik',port:8088,path,method,headers:{Host:'qjfit.facinetkouyate.dev',...headers},signal:AbortSignal.timeout(2500)},res=>{
   const chunks=[];res.on('data',d=>chunks.push(d));res.once('error',reject);res.once('end',()=>{
    if(res.statusCode!==200)return reject(Error(label+' returned HTTP '+res.statusCode));
    resolve({headers:res.headers,body:Buffer.concat(chunks).toString('utf8')});
   });
  });
  req.once('error',e=>reject(Error(label+': '+e.message)));req.end(payload);
 });
}
async function probe(){
 const redis=new URL(process.env.REDIS_URL);
 await retry(()=>new Promise((ok,err)=>{ const s=net.createConnection(+redis.port,redis.hostname,()=>s.write('PING\r\n')); s.setTimeout(1200); s.on('timeout',()=>s.destroy(Error('Redis timeout'))); s.once('error',err); s.once('data',d=>{s.end(); String(d).startsWith('+PONG')?ok():err(Error('Redis reply not PONG'));});}));
 console.log('STAGE_REDIS_PONG_FROM_BACK');
 const home=await retry(()=>viaTraefik('Traefik home','/')); A.match(home.body,/qjfit/i);
 const ids=JSON.stringify({ids:['fixture-stage']});
 const api=await retry(()=>viaTraefik('Traefik availability','/api/jobs/availability',{method:'POST',headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(ids)},payload:ids}));
 A.match(api.headers['content-type'],/json/); A.equal(api.headers['cache-control'],'no-store');
 console.log('STAGE_TRAEFIK_FRONT_API_POSTGRES_OK');
 let objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
 const stream='BT /F1 14 Tf 50 730 Td (Backend Engineer - Fictional CV) Tj 0 -24 Td (Built TypeScript services and PostgreSQL systems for a fictional test team.) Tj ET'; objs.push('<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream');
 let pdf='%PDF-1.4\n'; const offsets=[0];objs.forEach((v,i)=>{offsets.push(Buffer.byteLength(pdf));pdf+=(i+1)+' 0 obj\n'+v+'\nendobj\n'});const x=Buffer.byteLength(pdf); pdf+='xref\n0 '+offsets.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+x+'\n%%EOF\n';
 const form=new FormData();form.append('cv',new Blob([pdf],{type:'application/pdf'}),'fictional-stage.pdf');
 const encoded=new Request('http://127.0.0.1/',{method:'POST',body:form});
 const payload=Buffer.from(await encoded.arrayBuffer());
 const preview=await viaTraefik('Traefik PDF preview','/api/match/preview',{method:'POST',headers:{'Content-Type':encoded.headers.get('content-type'),'Content-Length':payload.length},payload});
 A.match(preview.body,/Backend Engineer/);console.log('STAGE_FICTIONAL_PDF_PREVIEW_OK');
} probe().catch(e=>{console.error(e.message);process.exit(1)});
NODE

RUN_REHEARSAL
bash -n "$D/prep.sh"
bash -n "$D/run.sh"
bash "$D/prep.sh" "$D"
(
  cd "$D/repo"
  docker build -f apps/back/Dockerfile --target migrate -t "qjfit-recette-migrate:$REV" .
  docker build -f apps/back/Dockerfile --target prod -t "qjfit-recette-back:$REV" .
  test "$(docker image inspect -f '{{json .Config.Cmd}}' "qjfit-recette-back:$REV")" = '["node","apps/back/dist/composition-root/main.js"]'
  docker run --rm --network none --entrypoint node "qjfit-recette-back:$REV" -e 'if(process.getuid()===0)process.exit(1); require("node:fs").accessSync("/app/apps/back/dist/composition-root/main.js"); console.log("STAGE_BACK_ENTRY_OK");'
  docker build -f apps/front/Dockerfile --target prod -t "qjfit-recette-front:$REV" .
  docker pull postgres:16.3-alpine
  docker pull redis:7.2-alpine
  docker pull traefik:v3.3.6
)
bash "$D/run.sh" "$D"
