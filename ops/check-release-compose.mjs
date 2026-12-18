import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const { services, networks } = JSON.parse(readFileSync(0, "utf8"));
const releaseSha = process.env.GITHUB_SHA;
assert.match(releaseSha, /^[a-f0-9]{40}$/);
for (const name of ["back", "front", "migrate"]) {
  assert.equal(services[name].image, `ghcr.io/facinetm14/qjfit-${name}:${releaseSha}`);
}
assert.equal(services.migrate.depends_on.db.condition, "service_healthy");
assert.equal(services.back.depends_on.migrate.condition, "service_completed_successfully");
assert.equal(services.back.depends_on.db.condition, "service_healthy");
assert.equal(services.back.depends_on.redis.condition, "service_healthy");
assert.ok(services.redis.healthcheck.test.includes("redis-cli ping | grep -qx PONG"));
assert.ok(services.back.healthcheck.test.some(arg => arg.includes("/health")));
assert.equal(networks["proxy-network"].external, true);
for (const name of ["front", "back"]) {
  assert.ok(Object.hasOwn(services[name].networks, "proxy-network"));
  assert.equal(services[name].labels["traefik.docker.network"], "proxy-network");
  assert.equal(services[name].labels["traefik.enable"], "true");
}
for (const name of ["db", "redis", "migrate"]) {
  assert.ok(!Object.hasOwn(services[name].networks, "proxy-network"));
  assert.equal(services[name].labels["traefik.enable"], "false");
}
assert.deepEqual(services.front.environment ?? {}, {});
for (const name of ["db", "redis"]) {
  assert.ok((services[name].ports ?? []).every(port => port.host_ip === "127.0.0.1"));
}
