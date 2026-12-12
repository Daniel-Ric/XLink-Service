import fs from "node:fs";

import {
  analyzeCommit,
  buildChangelogEntry,
  buildReleaseBody,
  bumpVersion,
  formatVersion,
  getCommitsToRelease,
  getLatestVersionTag,
  runGit,
  updateChangelog,
} from "./generate-changelog.js";

function commitAndPushChangelog(branchName, entries) {
  if (!branchName) {
    console.log("No branch name provided. Skipping changelog commit.");
    return;
  }

  runGit(["config", "user.name", "github-actions[bot]"]);
  runGit(["config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com"]);
  for (let attempt = 1; attempt <= 3; attempt++) {
    runGit(["fetch", "origin", `refs/heads/${branchName}`]);
    runGit(["switch", "--detach", "FETCH_HEAD"]);
    if (!updateChangelog(entries)) {
      console.log("CHANGELOG.md already up to date.");
      return;
    }

    runGit(["add", "CHANGELOG.md"]);
    runGit(["commit", "-m", "chore(release): update changelog [skip release]", "--", "CHANGELOG.md"]);
    try {
      runGit(["push", "origin", `HEAD:refs/heads/${branchName}`]);
      return;
    } catch (error) {
      if (attempt === 3 || !/non-fast-forward|fetch first|cannot lock ref/i.test(String(error.stderr))) {
        throw error;
      }
      console.log(`Remote ${branchName} advanced. Regenerating the changelog on the latest commit.`);
    }
  }
}

async function githubRequest(apiPath, method, body) {
  const response = await fetch(`https://api.github.com${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "xlink-service-release-workflow",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  if (response.status === 422) {
    const payload = await response.json().catch(() => ({}));
    return { ok: false, status: 422, payload };
  }

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub API ${method} ${apiPath} failed with ${response.status}: ${text}`);
  }

  const payload = await response.json().catch(() => ({}));
  return { ok: true, status: response.status, payload };
}

async function createRelease(repo, tagName, targetCommitish, body, subject) {
  const result = await githubRequest(`/repos/${repo}/releases`, "POST", {
    tag_name: tagName,
    target_commitish: targetCommitish,
    name: tagName,
    body,
    draft: false,
    prerelease: false,
    generate_release_notes: false,
  });

  if (!result.ok && result.status === 422) {
    console.log(`Release for ${tagName} already exists or could not be created. Skipping.`);
    return;
  }

  console.log(`Created ${tagName} for ${targetCommitish.slice(0, 7)}: ${subject}`);
}

async function main() {
  const eventPath = process.env.GITHUB_EVENT_PATH;
  const repository = process.env.GITHUB_REPOSITORY;
  const branchName = process.env.GITHUB_REF_NAME || "";

  if (!process.env.GITHUB_TOKEN) {
    throw new Error("GITHUB_TOKEN is required.");
  }

  if (!repository) {
    throw new Error("GITHUB_REPOSITORY is required.");
  }

  if (!eventPath || !fs.existsSync(eventPath)) {
    throw new Error("GITHUB_EVENT_PATH is missing or invalid.");
  }

  const event = JSON.parse(fs.readFileSync(eventPath, "utf8"));
  const before = event.before || "";
  const after = process.env.GITHUB_SHA || event.after || "";

  runGit(["fetch", "--tags", "--force"]);

  let { version: currentVersion } = getLatestVersionTag();
  const commits = getCommitsToRelease(before, after);
  const changelogEntries = [];

  if (commits.length === 0) {
    console.log("No new untagged commits found.");
    return;
  }

  for (const sha of commits) {
    const analysis = analyzeCommit(sha);
    currentVersion = bumpVersion(currentVersion, analysis.bump);

    const tagName = formatVersion(currentVersion);
    const body = buildReleaseBody({ tagName, ...analysis });
    changelogEntries.push(buildChangelogEntry({ tagName, ...analysis }));

    await createRelease(repository, tagName, sha, body, analysis.subject);
  }

  commitAndPushChangelog(branchName, changelogEntries.reverse());
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
