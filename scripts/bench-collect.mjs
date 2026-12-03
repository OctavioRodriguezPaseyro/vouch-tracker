import { collect } from "../src/tracker.js";

const cpu0 = process.cpuUsage();
const wall0 = performance.now();

const report = await collect(
  { GITHUB_TOKEN: process.env.GITHUB_TOKEN },
  { knownVersion: process.env.KNOWN_VERSION ?? null },
);

const wallMs = performance.now() - wall0;
const cpu = process.cpuUsage(cpu0);

console.log(
  JSON.stringify(
    {
      cpu_ms: Number(((cpu.user + cpu.system) / 1000).toFixed(2)),
      wall_ms: Number(wallMs.toFixed(2)),
      github: {
        head_sha: report.github.head_sha,
        package_version: report.github.package_version,
      },
      npm: {
        latest: report.npm.latest,
        cli_sha256: report.npm.cli_sha256,
        readme_sha256: report.npm.readme_sha256,
        integrity_verified: report.npm.integrity_verified,
        artifact_source: report.npm.artifact_source,
        exact_verification: report.npm.exact_verification,
      },
      tag: report.tag
        ? {
            name: report.tag.name,
            commit: report.tag.commit,
            ahead_by: report.tag.compared_to_main.ahead_by,
          }
        : null,
      drift: report.drift,
    },
    null,
    2,
  ),
);
