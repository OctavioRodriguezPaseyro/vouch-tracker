// Read-only collector for the published vouch-gate artifact and its GitHub source.
// No writes, no publishing, no repository changes.

export const REPO = "OctavioRodriguezPaseyro/vouch-gate";

export const WATCH_FIELDS = [
  "github.head_sha",
  "github.package_version",
  "github.readme_sha256",
  "npm.latest",
  "npm.package_version",
  "npm.cli_sha256",
  "npm.readme_sha256",
  "npm.integrity",
  "tag.name",
  "tag.commit",
  "tag.package_version",
  "tag.readme_sha256",
  "tag.compared_to_main.ahead_by",
  "drift.npm_readme_equals_tag_readme",
  "drift.npm_readme_equals_main_readme",
  "drift.same_version_different_commits",
];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const get = (obj, path) => path.split(".").reduce((v, k) => (v == null ? v : v[k]), obj);

function base64ToBytes(value) {
  const bin = atob(String(value).replace(/\s+/g, ""));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function bytesToBase64(bytes) {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha512Base64(bytes) {
  return bytesToBase64(new Uint8Array(await crypto.subtle.digest("SHA-512", bytes)));
}

async function gunzip(bytes) {
  const stream = new Response(bytes).body.pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export function parseTar(buf) {
  const files = new Map();
  let offset = 0;
  while (offset + 512 <= buf.length) {
    const name = decoder
      .decode(buf.subarray(offset, offset + 100))
      .replace(/\0.*$/, "")
      .trim();
    if (!name) break;
    const sizeText = decoder
      .decode(buf.subarray(offset + 124, offset + 136))
      .replace(/\0.*$/, "")
      .trim();
    const size = Number.parseInt(sizeText, 8) || 0;
    const type = String.fromCharCode(buf[offset + 156]);
    const dataStart = offset + 512;
    if (type === "0" || type === "\0" || type === "") {
      files.set(name, buf.subarray(dataStart, dataStart + size));
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return files;
}

function githubHeaders(env) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "vouch-track-worker",
  };
  if (env.GITHUB_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  return headers;
}

async function gh(path, env) {
  const res = await fetch(`https://api.github.com${path}`, {
    headers: githubHeaders(env),
  });
  if (!res.ok) {
    const body = await res.text();
    const rate = {
      limit: res.headers.get("x-ratelimit-limit"),
      remaining: res.headers.get("x-ratelimit-remaining"),
      reset: res.headers.get("x-ratelimit-reset"),
      used: res.headers.get("x-ratelimit-used"),
      resource: res.headers.get("x-ratelimit-resource"),
      retry_after: res.headers.get("retry-after"),
    };
    const suffix = rate.remaining
      ? ` · rate ${rate.remaining}/${rate.limit} reset ${rate.reset}`
      : "";
    const error = new Error(
      `GitHub ${res.status} ${res.statusText}: ${path}${suffix}` +
        (body ? ` · ${body.slice(0, 300).replace(/\s+/g, " ")}` : ""),
    );
    error.details = { status: res.status, path, rate_limit: rate, body: body.slice(0, 2000) };
    throw error;
  }
  return res.json();
}

async function ghContent(path, ref, env) {
  const data = await gh(
    `/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(ref)}`,
    env,
  );
  return base64ToBytes(data.content);
}

async function fetchNpm() {
  const tagsRes = await fetch("https://registry.npmjs.org/-/package/vouch-gate/dist-tags");
  if (!tagsRes.ok) throw new Error(`npm dist-tags ${tagsRes.status} ${tagsRes.statusText}`);
  const distTags = await tagsRes.json();

  const versionRes = await fetch(
    `https://registry.npmjs.org/vouch-gate/${encodeURIComponent(distTags.latest)}`,
  );
  if (!versionRes.ok) {
    throw new Error(`npm version ${versionRes.status} ${versionRes.statusText}`);
  }
  return { distTags, versionMeta: await versionRes.json() };
}

async function fetchBytes(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`fetch ${res.status} ${res.statusText}: ${url}`);
  return new Uint8Array(await res.arrayBuffer());
}

export async function collect(env = {}, options = {}) {
  const { knownVersion = null } = options;
  const repo = await gh(`/repos/${REPO}`, env);
  const branch = repo.default_branch;
  const head = await gh(`/repos/${REPO}/commits/${branch}`, env);
  const mainPkg = JSON.parse(decoder.decode(await ghContent("package.json", branch, env)));
  const mainReadme = await ghContent("README.md", branch, env);
  const mainReadmeHash = await sha256Hex(mainReadme);

  const tags = (await gh(`/repos/${REPO}/tags?per_page=100`, env)).map((t) => t.name);

  const { distTags, versionMeta } = await fetchNpm();
  const latest = distTags.latest;
  if (!versionMeta?.dist?.tarball) throw new Error(`npm metadata missing tarball for ${latest}`);

  const tag = `v${latest}`;
  let tagInfo = null;
  if (tags.includes(tag)) {
    const tagPkg = JSON.parse(decoder.decode(await ghContent("package.json", tag, env)));
    const tagReadmeHash = await sha256Hex(await ghContent("README.md", tag, env));
    const tagCommit = (await gh(`/repos/${REPO}/commits/${tag}`, env)).sha;
    const compare = await gh(`/repos/${REPO}/compare/${tag}...${branch}`, env);
    tagInfo = {
      name: tag,
      commit: tagCommit,
      package_version: tagPkg.version,
      readme_sha256: tagReadmeHash,
      compared_to_main: {
        ahead_by: compare.ahead_by,
        behind_by: compare.behind_by,
        status: compare.status,
      },
    };
  }

  const tarball = await fetchBytes(versionMeta.dist.tarball);
  const tarballSha512 = await sha512Base64(tarball);
  const integrityVerified = `sha512-${tarballSha512}` === versionMeta.dist.integrity;

  const exact = options.forceExact === true || knownVersion === null || knownVersion !== latest;
  let pubReadme;
  let pubCli;
  let artifactSource;

  if (exact) {
    const files = parseTar(await gunzip(tarball));
    pubReadme = files.get("package/README.md");
    pubCli = files.get("package/dist/cli.js");
    if (!pubReadme || !pubCli) {
      throw new Error("npm tarball layout unexpected: package/{README.md,dist/cli.js}");
    }
    artifactSource = "tarball";
  } else {
    const base = `https://cdn.jsdelivr.net/npm/vouch-gate@${encodeURIComponent(latest)}`;
    try {
      [pubCli, pubReadme] = await Promise.all([
        fetchBytes(`${base}/dist/cli.js`),
        fetchBytes(`${base}/README.md`),
      ]);
      artifactSource = "jsdelivr";
    } catch {
      const fallback = `https://unpkg.com/vouch-gate@${encodeURIComponent(latest)}`;
      [pubCli, pubReadme] = await Promise.all([
        fetchBytes(`${fallback}/dist/cli.js`),
        fetchBytes(`${fallback}/README.md`),
      ]);
      artifactSource = "unpkg";
    }
  }

  const pubReadmeHash = await sha256Hex(pubReadme);

  return {
    checked_at: new Date().toISOString(),
    github: {
      url: repo.html_url,
      default_branch: branch,
      head_sha: head.sha,
      head_date: head.commit.committer.date,
      head_message: head.commit.message.split("\n")[0],
      package_version: mainPkg.version,
      readme_sha256: mainReadmeHash,
    },
    npm: {
      latest,
      all_dist_tags: distTags,
      package_version: versionMeta.version,
      cli_sha256: await sha256Hex(pubCli),
      readme_sha256: pubReadmeHash,
      integrity: versionMeta.dist.integrity,
      integrity_verified: integrityVerified,
      artifact_source: artifactSource,
      exact_verification: exact,
    },
    tag: tagInfo,
    drift: {
      npm_readme_equals_tag_readme: tagInfo ? pubReadmeHash === tagInfo.readme_sha256 : null,
      npm_readme_equals_main_readme: pubReadmeHash === mainReadmeHash,
      main_version_equals_npm_version: mainPkg.version === versionMeta.version,
      main_ahead_of_tag: tagInfo ? tagInfo.compared_to_main.ahead_by : null,
      same_version_different_commits:
        Boolean(tagInfo && tagInfo.compared_to_main.ahead_by > 0) &&
        mainPkg.version === versionMeta.version,
    },
  };
}

export function diff(baseline, current) {
  const alerts = [];
  for (const field of WATCH_FIELDS) {
    const before = get(baseline, field);
    const after = get(current, field);
    if (JSON.stringify(before) !== JSON.stringify(after)) {
      alerts.push({ field, baseline: before, current: after });
    }
  }
  if (current.npm && current.npm.integrity_verified === false) {
    alerts.push({ field: "npm.integrity_verified", baseline: true, current: false });
  }
  return alerts;
}
